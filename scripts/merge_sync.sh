#!/usr/bin/env bash
set -euo pipefail

REPO="righthandofvecna/fvtt-ptr"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DRY_RUN=false
[[ "${1:-}" == "--dry-run" ]] && DRY_RUN=true

gh pr list --repo "$REPO" --base content-sync --state open --limit 100 \
  --json number,title,mergeable,statusCheckRollup \
  | jq -r '.[]
      | select(.mergeable == "MERGEABLE"
               and (.statusCheckRollup | length > 0)
               and all(.statusCheckRollup[]; .conclusion == "SUCCESS"))
      | .number' \
  | while read -r pr; do
      if $DRY_RUN; then
        echo "[dry-run] Would merge PR #$pr"
      else
        gh pr merge "$pr" --repo "$REPO" --merge
      fi
    done

failing_prs=$(gh pr list --repo "$REPO" --base content-sync --state open --limit 100 \
  --json number,title,headRefName,mergeable,statusCheckRollup \
  | jq -r '.[]
      | select(.mergeable == "MERGEABLE"
               and any(.statusCheckRollup[]?; .conclusion == "FAILURE"))
      | "\(.number)\t\(.headRefName)\t\(.title)"')

if [[ -n "$failing_prs" ]]; then
  git -C "$REPO_ROOT" fetch origin content-sync --quiet
  WORKDIR="$(mktemp -d)"
  cleanup() {
    git -C "$REPO_ROOT" worktree remove --force "$WORKDIR" 2>/dev/null || true
    rm -rf "$WORKDIR"
  }
  trap cleanup EXIT

  while IFS=$'\t' read -r pr branch title; do
    [[ -z "$pr" ]] && continue
    echo "Checking failing PR #$pr ($title)..."
    git -C "$REPO_ROOT" fetch origin "$branch" --quiet
    git -C "$REPO_ROOT" worktree remove --force "$WORKDIR" 2>/dev/null || true
    git -C "$REPO_ROOT" worktree add --detach "$WORKDIR" "origin/$branch" >/dev/null

    if (cd "$WORKDIR" && node "$REPO_ROOT/scripts/autofix-sync-pr.mjs" --base origin/content-sync); then
      if [[ -n "$(git -C "$WORKDIR" status --porcelain)" ]]; then
        echo "Proposed fixes for PR #$pr:"
        git -C "$WORKDIR" status --short
        if (cd "$WORKDIR" && node "$REPO_ROOT/utils/lint-packs.mjs" --base origin/content-sync); then
          if $DRY_RUN; then
            echo "[dry-run] Lint passed; would commit and push fix to $branch"
          else
            git -C "$WORKDIR" add -A
            git -C "$WORKDIR" commit -m "Auto-fix pack sync issues"
            git -C "$WORKDIR" push origin "HEAD:refs/heads/$branch"
            echo "Pushed auto-fix to PR #$pr."
          fi
        else
          echo "Auto-fix did not resolve all lint errors on PR #$pr; skipping push."
        fi
      else
        echo "No auto-fixable issues found on PR #$pr."
      fi
    fi
  done <<< "$failing_prs"
fi

echo "Pull requests that could not be merged or did not pass CI:"
gh pr list --repo "$REPO" --base content-sync --state open --limit 100 \
  --json number,title,mergeable,statusCheckRollup \
  | jq -r '.[]
      | select(.mergeable != "MERGEABLE"
               or (.statusCheckRollup | length == 0)
               or (all(.statusCheckRollup[]; .conclusion == "SUCCESS") | not))
      | "#\(.number) [\(.mergeable)] \(.title)"'
