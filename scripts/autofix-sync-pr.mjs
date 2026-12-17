import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const PACK_SRC = "packs/_source";
const ID_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const FORGE_SYSTEM_URL_RE = /https:\/\/assets\.forge-vtt\.com\/[a-f0-9]+(\/systems\/ptu\/[^"\\]+)/g;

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
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function collectJsonFiles(dir, files = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            collectJsonFiles(fullPath, files);
        } else if (entry.isFile() && entry.name.endsWith(".json")) {
            files.push(fullPath.split(path.sep).join("/"));
        }
    }
    return files;
}

function packName(relPath) {
    return relPath.slice(PACK_SRC.length + 1).split("/")[0];
}

function generateId(usedIds) {
    while (true) {
        const bytes = crypto.randomBytes(16);
        let id = "";
        for (let i = 0; i < 16; i++) {
            id += ID_CHARS[bytes[i] % ID_CHARS.length];
        }
        if (!usedIds.has(id)) {
            usedIds.add(id);
            return id;
        }
    }
}

function getChangedFiles(baseRef) {
    const baseCommit = runGit(["merge-base", baseRef, "HEAD"]);
    const output = runGit(["diff", "--name-status", baseCommit, "HEAD", "--", PACK_SRC]);
    const touched = new Set();
    const added = new Set();

    if (!output) return { touched, added };

    for (const line of output.split(/\r?\n/)) {
        if (!line) continue;
        const parts = line.split("\t");
        const status = parts[0];
        const filePath = status.startsWith("R") ? parts[2] : parts[1];
        if (!filePath?.endsWith(".json") || status === "D") continue;

        touched.add(filePath);
        if (status === "A") added.add(filePath);
    }

    return { touched, added };
}

function main() {
    if (!fs.existsSync(PACK_SRC)) {
        console.error(`Directory '${PACK_SRC}' not found.`);
        process.exit(1);
    }

    const baseRef = parseBaseArg(process.argv.slice(2));
    const { touched, added } = getChangedFiles(baseRef);
    if (touched.size === 0) return;

    const allFiles = collectJsonFiles(PACK_SRC).sort();
    const parsedByPath = new Map();
    const idToPaths = new Map();
    const folderDirByPackAndId = new Map();
    const usedIds = new Set();
    const subfolderPathsByPackAndBase = new Map();

    for (const relPath of allFiles) {
        let data;
        try {
            data = JSON.parse(fs.readFileSync(relPath, "utf8"));
        } catch {
            continue;
        }
        parsedByPath.set(relPath, data);

        if (data._id) {
            usedIds.add(data._id);
            const list = idToPaths.get(data._id) ?? [];
            list.push(relPath);
            idToPaths.set(data._id, list);
        }

        const pack = packName(relPath);
        const base = path.posix.basename(relPath);
        if (base === "_folder.json" && data._id) {
            folderDirByPackAndId.set(`${pack}:${data._id}`, path.posix.dirname(relPath));
        } else if (path.posix.dirname(relPath) !== `${PACK_SRC}/${pack}`) {
            const key = `${pack}:${base}`;
            const list = subfolderPathsByPackAndBase.get(key) ?? [];
            list.push(relPath);
            subfolderPathsByPackAndBase.set(key, list);
        }
    }

    const actions = [];

    for (const [id, paths] of idToPaths) {
        if (paths.length !== 2) continue;
        const [a, b] = paths;
        if (packName(a) !== packName(b)) continue;

        let stale = null;
        let kept = null;
        if (touched.has(a) && !touched.has(b)) {
            kept = a;
            stale = b;
        } else if (touched.has(b) && !touched.has(a)) {
            kept = b;
            stale = a;
        }
        if (!stale) continue;

        runGit(["rm", "--", stale]);
        parsedByPath.delete(stale);
        actions.push(`Removed stale duplicate '${stale}' (same _id '${id}' as '${kept}')`);
    }

    for (const relPath of [...touched]) {
        if (path.posix.basename(relPath) === "_folder.json") continue;
        const data = parsedByPath.get(relPath);
        if (!data?.folder) continue;

        const pack = packName(relPath);
        const targetDir = folderDirByPackAndId.get(`${pack}:${data.folder}`);
        const currentDir = path.posix.dirname(relPath);
        if (!targetDir || targetDir === currentDir) continue;

        const dest = path.posix.join(targetDir, path.posix.basename(relPath));
        if (fs.existsSync(dest)) continue;

        runGit(["mv", "--", relPath, dest]);
        touched.delete(relPath);
        touched.add(dest);
        if (added.delete(relPath)) added.add(dest);
        parsedByPath.delete(relPath);
        parsedByPath.set(dest, data);
        actions.push(`Moved '${relPath}' -> '${dest}' (matched folder '${data.folder}')`);
    }

    for (const relPath of added) {
        const data = parsedByPath.get(relPath);
        if (!data || data._id) continue;

        data._id = generateId(usedIds);
        fs.writeFileSync(relPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
        actions.push(`Added missing _id '${data._id}' to '${relPath}'`);
    }

    for (const relPath of touched) {
        if (!fs.existsSync(relPath)) continue;
        const raw = fs.readFileSync(relPath, "utf8");
        const updated = raw.replace(FORGE_SYSTEM_URL_RE, "$1");
        if (updated === raw) continue;

        fs.writeFileSync(relPath, updated, "utf8");
        actions.push(`Stripped Forge VTT URL prefix in '${relPath}'`);
    }

    // Warn when a newly added root-level file has the same filename as an existing subfolder entry
    for (const relPath of added) {
        const data = parsedByPath.get(relPath);
        if (!data || data.folder) continue;
        const pack = packName(relPath);
        if (path.posix.dirname(relPath) !== `${PACK_SRC}/${pack}`) continue;

        const existing = subfolderPathsByPackAndBase.get(`${pack}:${path.posix.basename(relPath)}`);
        if (existing?.length) {
            console.warn(`Warning: '${relPath}' was added at pack root but already exists at ${existing.join(", ")}`);
        }
    }

    for (const action of actions) {
        console.log(`  - ${action}`);
    }
}

main();
