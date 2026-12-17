import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PACK_SRC = "packs/_source";
const FORGE_URL_RE = /https?:\/\/assets\.forge-vtt\.com\//;

function collectJsonFiles(dir, files = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            collectJsonFiles(fullPath, files);
        } else if (entry.isFile() && entry.name.endsWith(".json")) {
            files.push(fullPath);
        }
    }
    return files;
}

function parseBaseArg(argv) {
    const idx = argv.indexOf("--base");
    if (idx === -1) return null;
    const value = argv[idx + 1];
    if (!value || value.startsWith("-")) {
        console.error("Missing value for --base");
        process.exit(1);
    }
    return value;
}

function runGit(args) {
    try {
        return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
        return null;
    }
}

function resolveBaseCommit(explicitBase) {
    if (explicitBase) {
        return runGit(["merge-base", explicitBase, "HEAD"]) ?? runGit(["rev-parse", "--verify", explicitBase]);
    }
    const upstream = runGit(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]);
    if (upstream) {
        return runGit(["merge-base", upstream, "HEAD"]);
    }
    return runGit(["rev-parse", "--verify", "HEAD"]);
}

function checkIdChanges(baseCommit, parsedByPath) {
    if (!baseCommit) return [];

    const diffOutput = runGit(["diff", "--name-only", baseCommit, "--", PACK_SRC]);
    if (!diffOutput) return [];

    const errors = [];
    for (const relPath of diffOutput.split(/\r?\n/)) {
        if (!relPath.endsWith(".json")) continue;

        const current = parsedByPath.get(relPath);
        const currentId = current?._id;
        if (!currentId) continue;

        const baseContent = runGit(["show", `${baseCommit}:${relPath}`]);
        if (!baseContent) continue;

        let baseId;
        try {
            baseId = JSON.parse(baseContent)._id;
        } catch {
            continue;
        }

        if (baseId && baseId !== currentId) {
            errors.push(`${relPath}: _id changed: '${baseId}' -> '${currentId}'`);
        }
    }
    return errors;
}

function checkForgeUrls(baseCommit) {
    if (!baseCommit) return [];

    const diffOutput = runGit(["diff", "--name-only", baseCommit, "--", PACK_SRC]);
    if (!diffOutput) return [];

    const errors = [];
    for (const relPath of diffOutput.split(/\r?\n/)) {
        if (!relPath.endsWith(".json") || !fs.existsSync(relPath)) continue;
        if (FORGE_URL_RE.test(fs.readFileSync(relPath, "utf8"))) {
            errors.push(`${relPath}: contains hardcoded assets.forge-vtt.com URL`);
        }
    }
    return errors;
}

function main() {
    if (!fs.existsSync(PACK_SRC)) {
        console.error(`Directory '${PACK_SRC}' not found.`);
        process.exit(1);
    }

    const explicitBase = parseBaseArg(process.argv.slice(2));
    const files = collectJsonFiles(PACK_SRC).sort();

    const errors = [];
    const seenIds = new Map();
    const folderIdsByDir = new Map();
    const parsedByPath = new Map();

    for (const filePath of files) {
        const relPath = filePath.split(path.sep).join("/");
        let data;
        try {
            data = JSON.parse(fs.readFileSync(filePath, "utf8"));
        } catch (err) {
            errors.push(`${relPath}: invalid JSON (${err.message})`);
            continue;
        }

        parsedByPath.set(relPath, data);

        const id = data._id;
        if (!id) {
            errors.push(`${relPath}: missing top-level _id field`);
        } else if (seenIds.has(id)) {
            errors.push(`${relPath}: duplicate _id '${id}' (first seen in ${seenIds.get(id)})`);
        } else {
            seenIds.set(id, relPath);
        }

        if (path.basename(filePath) === "_folder.json") {
            folderIdsByDir.set(path.dirname(relPath), id ?? null);
        }
    }

    for (const [relPath, data] of parsedByPath) {
        if (path.posix.basename(relPath) === "_folder.json") continue;

        const folder = data.folder;
        if (!folder) continue;

        const dir = path.posix.dirname(relPath);
        if (!folderIdsByDir.has(dir)) {
            errors.push(`${relPath}: expected folder file '${dir}/_folder.json' not found (folder is '${folder}')`);
            continue;
        }
        const expectedFolderId = folderIdsByDir.get(dir);
        if (expectedFolderId && folder !== expectedFolderId) {
            errors.push(`${relPath}: folder mismatch: top-level folder is '${folder}', expected '${expectedFolderId}'`);
        }
    }

    const baseCommit = resolveBaseCommit(explicitBase);
    if (explicitBase && !baseCommit) {
        errors.push(`Could not resolve git base ref '${explicitBase}'`);
    } else {
        errors.push(...checkIdChanges(baseCommit, parsedByPath));
        errors.push(...checkForgeUrls(baseCommit));
    }

    if (errors.length > 0) {
        for (const err of errors) {
            console.error(err);
        }
        console.error(`\n${errors.length} error(s) found in ${PACK_SRC}.`);
        process.exit(1);
    }

    console.log(`Validated ${files.length} pack source files.`);
}

main();
