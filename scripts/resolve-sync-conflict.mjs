import { execFileSync, spawnSync } from "node:child_process";

const PACK_SRC = "packs/_source/";
const UNMERGED_CODES = new Set(["AA", "UU", "DD", "AU", "UA", "DU", "UD"]);

function parseBaseArg(argv) {
    const idx = argv.indexOf("--base");
    if (idx === -1) return "origin/content-sync";
    const value = argv[idx + 1];
    if (!value || value.startsWith("-")) {
        console.error("Missing value for --base");
        process.exit(1);
    }
    return value;
}

function runGit(args) {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function abortAndExit(reason) {
    spawnSync("git", ["merge", "--abort"], { stdio: "ignore" });
    console.error(reason);
    process.exit(1);
}

function getLastCommitInfo(ref, filePath) {
    const output = runGit(["log", "-1", "--format=%ae%n%ct", ref, "--", filePath]).trim();
    if (!output) return null;
    const [email, timestampStr] = output.split(/\r?\n/);
    const timestamp = Number(timestampStr);
    if (!email || !Number.isFinite(timestamp)) return null;
    return { email: email.toLowerCase(), timestamp };
}

function main() {
    const baseRef = parseBaseArg(process.argv.slice(2));
    const merge = spawnSync("git", ["merge", "--no-commit", "--no-ff", baseRef], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
    });

    if (merge.status === 0) {
        console.log(`  - Cleanly merged '${baseRef}' with no conflicts`);
        return;
    }

    const statusOutput = runGit(["status", "--porcelain=v1", "-z"]);
    const conflicted = [];
    const entries = statusOutput.split("\0");
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (entry.length < 4) continue;
        const code = entry.slice(0, 2);
        const filePath = entry.slice(3);
        if (code.includes("R") || code.includes("C")) i++;
        if (!UNMERGED_CODES.has(code)) continue;
        conflicted.push({ code, filePath });
    }

    if (conflicted.length === 0) {
        abortAndExit(`git merge failed without unmerged paths: ${merge.stderr.trim()}`);
    }

    const actions = [];

    for (const { code, filePath } of conflicted) {
        if ((code !== "AA" && code !== "UU") || !filePath.startsWith(PACK_SRC) || !filePath.endsWith(".json")) {
            abortAndExit(`Cannot auto-resolve ${code} conflict on '${filePath}'`);
        }

        const ours = runGit(["show", `:2:${filePath}`]);
        const theirs = runGit(["show", `:3:${filePath}`]);

        if (ours === theirs) {
            runGit(["checkout", "--theirs", "--", filePath]);
            runGit(["add", "--", filePath]);
            actions.push(`Resolved identical ${code} conflict on '${filePath}'`);
            continue;
        }

        // Foundry sync exports full item snapshots, so a later commit by the same author supersedes the earlier one.
        const headCommit = getLastCommitInfo("HEAD", filePath);
        const baseCommit = getLastCommitInfo(baseRef, filePath);

        if (!headCommit || !baseCommit || headCommit.email !== baseCommit.email || headCommit.timestamp === baseCommit.timestamp) {
            abortAndExit(
                `Cannot auto-resolve content conflict on '${filePath}' (authors: ${headCommit?.email ?? "unknown"} vs ${baseCommit?.email ?? "unknown"})`,
            );
        }

        if (baseCommit.timestamp > headCommit.timestamp) {
            runGit(["checkout", "--theirs", "--", filePath]);
            runGit(["add", "--", filePath]);
            actions.push(`Resolved '${filePath}' by keeping newer commit from '${baseRef}' (same author: ${baseCommit.email})`);
        } else {
            runGit(["checkout", "--ours", "--", filePath]);
            runGit(["add", "--", filePath]);
            actions.push(`Resolved '${filePath}' by keeping newer PR commit (same author: ${headCommit.email})`);
        }
    }

    for (const action of actions) {
        console.log(`  - ${action}`);
    }
}

main();
