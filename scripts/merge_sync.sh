#!/usr/bin/env bash
set -euo pipefail

REPO="righthandofvecna/fvtt-ptr"
BASE_BRANCH="content-sync"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DRY_RUN=false
[[ "${1:-}" == "--dry-run" ]] && DRY_RUN=true

MERGEABLE_POLL_INTERVAL=5
MERGEABLE_MAX_RETRIES=12
CI_POLL_INTERVAL=10
CI_WAIT_TIMEOUT=300

WORKDIR=""
cleanup() {
  if [[ -n "$WORKDIR" ]]; then
    git -C "$REPO_ROOT" worktree remove --force "$WORKDIR" 2>/dev/null || true
    rm -rf "$WORKDIR"
  fi
}
trap cleanup EXIT

prepare_worktree() {
  local branch="$1"
  if [[ -z "$WORKDIR" ]]; then
    WORKDIR="$(mktemp -d)"
  fi
  git -C "$REPO_ROOT" fetch origin "$BASE_BRANCH" "$branch" --quiet
  git -C "$REPO_ROOT" worktree remove --force "$WORKDIR" 2>/dev/null || true
  git -C "$REPO_ROOT" worktree add --detach "$WORKDIR" "origin/$branch" >/dev/null
}

fetch_prs() {
  local attempt=0
  local prs unknown_count

  while true; do
    prs=$(gh pr list --repo "$REPO" --base "$BASE_BRANCH" --state open --limit 100 \
      --json number,title,headRefName,isDraft,mergeable,statusCheckRollup \
      | jq '[.[] | select(.isDraft | not)] | sort_by(.number)')

    unknown_count=$(jq '[.[] | select(.mergeable == "UNKNOWN")] | length' <<< "$prs")
    if [[ "$unknown_count" -eq 0 || "$attempt" -ge "$MERGEABLE_MAX_RETRIES" ]]; then
      printf '%s\n' "$prs"
      return 0
    fi

    attempt=$((attempt + 1))
    echo "Waiting for GitHub to compute mergeability for $unknown_count PR(s) ($attempt/$MERGEABLE_MAX_RETRIES)..." >&2
    sleep "$MERGEABLE_POLL_INTERVAL"
  done
}

declare -A attempted_fix=()
declare -A attempted_conflict=()
declare -A attempted_update=()
declare -A pushed_prs=()
ci_wait_started=0

while true; do
  prs_json="$(fetch_prs)"
  did_work=false
  merged_any=false

  ready_prs=$(jq -r '.[]
      | select(.mergeable == "MERGEABLE"
               and (.statusCheckRollup | length > 0)
               and all(.statusCheckRollup[]; .status == "COMPLETED" and .conclusion == "SUCCESS"))
      | "\(.number)\t\(.title)"' <<< "$prs_json")

  while IFS=$'\t' read -r pr title; do
    [[ -z "$pr" ]] && continue
    if $DRY_RUN; then
      echo "[dry-run] Would merge PR #$pr ($title)"
    else
      echo "Merging PR #$pr ($title)..."
      if gh pr merge "$pr" --repo "$REPO" --merge; then
        merged_any=true
        unset "pushed_prs[$pr]"
      else
        echo "Could not merge PR #$pr right now; will re-evaluate on next pass."
      fi
    fi
  done <<< "$ready_prs"

  if $merged_any; then
    ci_wait_started=0
    continue
  fi

  conflicting_prs=$(jq -r '.[]
      | select(.mergeable == "CONFLICTING")
      | "\(.number)\t\(.headRefName)\t\(.title)"' <<< "$prs_json")

  while IFS=$'\t' read -r pr branch title; do
    [[ -z "$pr" ]] && continue
    [[ -n "${attempted_conflict[$pr]:-}" ]] && continue
    attempted_conflict["$pr"]=1

    echo "Checking conflicting PR #$pr ($title)..."
    prepare_worktree "$branch"

    if (cd "$WORKDIR" && node "$REPO_ROOT/scripts/resolve-sync-conflict.mjs" --base "origin/$BASE_BRANCH"); then
      if ! git -C "$WORKDIR" commit -m "Merge $BASE_BRANCH and resolve pack conflicts" >/dev/null; then
        echo "Failed to commit conflict resolution on PR #$pr; skipping."
        continue
      fi
      if (cd "$WORKDIR" && node "$REPO_ROOT/scripts/autofix-sync-pr.mjs" --base "origin/$BASE_BRANCH"); then
        if [[ -n "$(git -C "$WORKDIR" status --porcelain)" ]]; then
          git -C "$WORKDIR" add -A
          if ! git -C "$WORKDIR" commit --amend --no-edit >/dev/null; then
            echo "Failed to amend auto-fix on PR #$pr; skipping."
            continue
          fi
        fi
      fi
      if (cd "$WORKDIR" && node "$REPO_ROOT/utils/lint-packs.mjs" --base "origin/$BASE_BRANCH"); then
        if $DRY_RUN; then
          echo "[dry-run] Conflicts resolved and lint passed; would push merge commit to $branch"
        else
          if git -C "$WORKDIR" push origin "HEAD:refs/heads/$branch"; then
            echo "Pushed conflict resolution to PR #$pr."
            pushed_prs["$pr"]=1
            did_work=true
          else
            echo "Failed to push conflict resolution to PR #$pr; skipping."
          fi
        fi
      else
        echo "Conflicts resolved on PR #$pr, but pack lint still failed; skipping push."
      fi
    else
      echo "Conflicts on PR #$pr require manual resolution."
    fi
  done <<< "$conflicting_prs"

  failing_prs=$(jq -r '.[]
      | select(.mergeable == "MERGEABLE"
               and any(.statusCheckRollup[]?; .conclusion == "FAILURE" or .conclusion == "ERROR" or .conclusion == "CANCELLED"))
      | "\(.number)\t\(.headRefName)\t\(.title)"' <<< "$prs_json")

  while IFS=$'\t' read -r pr branch title; do
    [[ -z "$pr" ]] && continue
    if [[ -n "${attempted_fix[$pr]:-}" && -n "${attempted_update[$pr]:-}" ]]; then
      continue
    fi

    echo "Checking failing PR #$pr ($title)..."
    prepare_worktree "$branch"

    if [[ -z "${attempted_fix[$pr]:-}" ]]; then
      attempted_fix["$pr"]=1
      if (cd "$WORKDIR" && node "$REPO_ROOT/scripts/autofix-sync-pr.mjs" --base "origin/$BASE_BRANCH"); then
        if [[ -n "$(git -C "$WORKDIR" status --porcelain)" ]]; then
          echo "Proposed fixes for PR #$pr:"
          git -C "$WORKDIR" status --short
          if (cd "$WORKDIR" && node "$REPO_ROOT/utils/lint-packs.mjs" --base "origin/$BASE_BRANCH"); then
            if $DRY_RUN; then
              echo "[dry-run] Lint passed; would commit and push fix to $branch"
            else
              git -C "$WORKDIR" add -A
              if git -C "$WORKDIR" commit -m "Auto-fix pack sync issues" && git -C "$WORKDIR" push origin "HEAD:refs/heads/$branch"; then
                echo "Pushed auto-fix to PR #$pr."
                pushed_prs["$pr"]=1
                did_work=true
              else
                echo "Failed to commit or push auto-fix to PR #$pr; skipping."
              fi
            fi
          else
            echo "Auto-fix did not resolve all lint errors on PR #$pr; skipping push."
          fi
          continue
        fi
      fi
    fi

    if [[ -z "${attempted_update[$pr]:-}" ]]; then
      attempted_update["$pr"]=1
      if (cd "$WORKDIR" && node "$REPO_ROOT/utils/lint-packs.mjs" --base "origin/$BASE_BRANCH" >/dev/null 2>&1); then
        if git -C "$WORKDIR" merge --no-edit "origin/$BASE_BRANCH" >/dev/null 2>&1; then
          if $DRY_RUN; then
            echo "[dry-run] Pack lint passes locally on PR #$pr; would merge $BASE_BRANCH into $branch to re-trigger CI"
          else
            if git -C "$WORKDIR" push origin "HEAD:refs/heads/$branch"; then
              echo "Merged $BASE_BRANCH into PR #$pr to re-trigger CI."
              pushed_prs["$pr"]=1
              did_work=true
            else
              echo "Failed to push merge update to PR #$pr; skipping."
            fi
          fi
        else
          git -C "$WORKDIR" merge --abort 2>/dev/null || true
          echo "Pack lint passes locally on PR #$pr, but merging $BASE_BRANCH conflicted."
        fi
      else
        echo "No auto-fixable issues found on PR #$pr."
      fi
    fi
  done <<< "$failing_prs"

  if $DRY_RUN; then
    break
  fi

  if $did_work; then
    ci_wait_started=0
    sleep 5
    continue
  fi

  pending_prs=()
  while IFS=$'\t' read -r pr check_count has_incomplete; do
    [[ -z "$pr" ]] && continue
    if [[ "$has_incomplete" == "true" ]]; then
      pending_prs+=("#$pr")
    elif [[ "$check_count" -eq 0 && -n "${pushed_prs[$pr]:-}" ]]; then
      pending_prs+=("#$pr")
    fi
  done < <(jq -r '.[]
      | select(.mergeable == "MERGEABLE")
      | "\(.number)\t\(.statusCheckRollup | length)\t\(any(.statusCheckRollup[]?; .status != "COMPLETED"))"' <<< "$prs_json")

  if [[ "${#pending_prs[@]}" -gt 0 ]]; then
    now=$(date +%s)
    if [[ "$ci_wait_started" -eq 0 ]]; then
      ci_wait_started="$now"
    fi
    elapsed=$((now - ci_wait_started))
    if [[ "$elapsed" -ge "$CI_WAIT_TIMEOUT" ]]; then
      echo "Timed out waiting for CI on ${pending_prs[*]} after ${CI_WAIT_TIMEOUT}s."
      break
    fi
    echo "Waiting for CI checks on ${pending_prs[*]} (${elapsed}s/${CI_WAIT_TIMEOUT}s)..."
    sleep "$CI_POLL_INTERVAL"
    continue
  fi

  break
done

remaining=$(jq -r '.[]
    | select(.mergeable != "MERGEABLE"
             or (.statusCheckRollup | length == 0)
             or (all(.statusCheckRollup[]; .status == "COMPLETED" and .conclusion == "SUCCESS") | not))
    | "#\(.number) [\(.mergeable)] [\([.statusCheckRollup[]?.conclusion // .statusCheckRollup[]?.status] | join(",") | if . == "" then "NO_CHECKS" else . end)] \(.title)"' <<< "$prs_json")

if [[ -n "$remaining" ]]; then
  echo "Pull requests that could not be merged or did not pass CI:"
  printf '%s\n' "$remaining"
else
  echo "All open $BASE_BRANCH pull requests have been merged."
fi
