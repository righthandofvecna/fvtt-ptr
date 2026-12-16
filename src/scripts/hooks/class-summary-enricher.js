import { sluggify } from "../../util/misc.js";
import { getActiveContentSetKeys, buildHiddenSlugs, isHiddenByContentSet } from "../../util/content-sets.js";

const FEAT_INDEX_FIELDS = [
    "system.class",
    "system.keywords",
    "system.prerequisites",
    "system.frequency",
    "system.actionCost",
    "system.ap",
    "system.effect",
    "system.slug",
    "system.contentSet",
    "system.replacesSlug",
    "flags.ptu.automationStatus",
];

/** Compendium-sorting / edition keywords that aren't PTU rulebook [Tags]. */
const NON_TAG_KEYWORDS = new Set([
    "legacy",
    "branch",
    "playtest",
    "class rework",
    "general",
    "obsolete",
]);

/** Lead-in labels used in PTU sourcebook feature descriptions. */
const EFFECT_LABEL_RE = /^(Trigger|Target|Effect|Condition|Note|Notes|Special|Bonus|Cost|Ingredients|Equipment|Recipes?|Battle Effect|Contest Effect|Choose One Effect|Rank \d+(?:\s+(?:Moves|Blessings))?|Capture Techniques|Trickster Techniques|Talents|Signature Technique Modifications)\s*(?:[:–—]|(?:\s+-))\s*(.*)$/i;

/**
 * Returns active content set keys, treating disabled filtering as "all sets enabled".
 * @returns {string[]}
 */
function getEffectiveContentSetKeys() {
    const config = CONFIG.PTU.contentSets ?? {};
    if (!game.settings.get("ptu", "contentSetsEnabled")) {
        return Object.keys(config).sort((a, b) => (config[a].priority ?? 0) - (config[b].priority ?? 0));
    }
    return getActiveContentSetKeys();
}

/** Load a lightweight index of all feat entries from every loaded compendium pack. */
async function loadFeatEntries() {
    const entries = [];
    for (const pack of game.packs) {
        if (pack.documentName !== "Item") continue;
        const index = await pack.getIndex({ fields: FEAT_INDEX_FIELDS });
        for (const item of index) {
            if (item.type !== "feat") continue;
            entries.push({
                name: item.name,
                img: item.img,
                uuid: item.uuid ?? `Compendium.${pack.collection}.${pack.documentName}.${item._id}`,
                keywords: item.system?.keywords ?? [],
                class: item.system?.class?.trim() ?? "",
                prerequisites: Array.isArray(item.system?.prerequisites) ? item.system.prerequisites : [],
                frequency: item.system?.frequency ?? null,
                actionCost: item.system?.actionCost ?? null,
                ap: item.system?.ap ?? null,
                effect: item.system?.effect ?? "",
                slug: item.system?.slug ?? sluggify(item.name),
                contentSet: item.system?.contentSet ?? "",
                replacesSlug: item.system?.replacesSlug ?? "",
                automationStatus: item.flags?.ptu?.automationStatus ?? "needs-automation",
            });
        }
    }
    return entries;
}

/** Filter entries using content set rules, treating disabled filtering as all-sets-enabled. */
function filterByContentSets(entries) {
    const activeSetKeys = getEffectiveContentSetKeys();
    const hiddenSlugs = buildHiddenSlugs(activeSetKeys, entries);
    return entries.filter(e => !isHiddenByContentSet(e.slug, e.contentSet, hiddenSlugs, activeSetKeys));
}

/** True when a feat is automated or explicitly marked as not needing automation. */
function isAutomated(feat) {
    return feat.automationStatus === "completed" || feat.automationStatus === "no-automation-needed";
}

/** Return PTU rulebook [Tag] keywords, filtering out compendium-sorting metadata. */
function getBookTags(feat) {
    return (feat.keywords ?? []).filter(k => k && !NON_TAG_KEYWORDS.has(k.trim().toLowerCase()));
}

/** Format a feat's frequency + action cost line in PTU rulebook style (e.g. "Scene x2 – Free Action"). */
function formatFrequency(feat) {
    const freq = feat.frequency;
    if (!freq) return "";
    if (typeof freq === "string") return freq.replace(/\s+-\s+/g, " – ").trim();

    if (freq.custom?.trim()) {
        return freq.custom.trim().replace(/\s+-\s+/g, " – ");
    }

    const typeLabels = {
        static: "Static",
        "at-will": "At-Will",
        atwill: "At-Will",
        eot: "EOT",
        scene: "Scene",
        daily: "Daily",
    };

    const parts = [];
    const ap = feat.ap;
    if (ap?.cost) {
        const prefix = ap.type === "bind" ? "Bind " : ap.type === "drain" ? "Drain " : "";
        parts.push(`${prefix}${ap.cost} AP`);
    }

    const baseType = typeLabels[freq.type?.toLowerCase()] ?? "";
    if (baseType && !(parts.length && baseType === "At-Will")) {
        parts.push(freq.max && freq.max > 1 && (freq.type === "scene" || freq.type === "daily")
            ? `${baseType} x${freq.max}`
            : baseType);
    }

    if (feat.actionCost && freq.type !== "static") {
        const actionLabels = {
            standard: "Standard Action",
            rapid: "Rapid Action",
            shift: "Shift Action",
            free: "Free Action",
            extended: "Extended Action",
        };
        const actions = Object.entries(feat.actionCost)
            .filter(([, active]) => active)
            .map(([key]) => actionLabels[key])
            .filter(Boolean);
        if (actions.length) parts.push(actions.join(" + "));
    }

    return parts.join(" – ");
}

/**
 * Convert plain-text PTU feature effect text into semantic paragraphs & bullet lists
 * with bolded rulebook lead-in labels (Trigger, Target, Effect, Note, etc.).
 * Preserves @UUID[...] links and any existing inline HTML.
 * @param {string} rawEffect
 * @returns {string}
 */
function formatEffectHtml(rawEffect) {
    const lines = rawEffect.split(/\r?\n/);
    const blocks = [];
    let bulletItems = [];

    const flushBullets = () => {
        if (!bulletItems.length) return;
        blocks.push(`<ul class="feature-bullets">${bulletItems.map(item => `<li>${item}</li>`).join("")}</ul>`);
        bulletItems = [];
    };

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
            flushBullets();
            continue;
        }

        const bulletMatch = line.match(/^»+\s*(.+)$/);
        if (bulletMatch) {
            let content = bulletMatch[1];
            if (!content.startsWith("<")) {
                const subLabel = content.match(/^([^:<@]{1,45}):\s+(.+)$/);
                if (subLabel) {
                    content = `<strong>${subLabel[1]}:</strong> ${subLabel[2]}`;
                }
            }
            bulletItems.push(content);
            continue;
        }

        flushBullets();

        if (!line.startsWith("<")) {
            const labelMatch = line.match(EFFECT_LABEL_RE);
            if (labelMatch) {
                const [, label, rest] = labelMatch;
                blocks.push(rest ? `<p><strong>${label}:</strong> ${rest}</p>` : `<p><strong>${label}:</strong></p>`);
                continue;
            }
        }

        blocks.push(`<p>${line}</p>`);
    }

    flushBullets();
    return blocks.join("");
}

/**
 * Sort class features: fewest total prerequisites first, then alphabetically.
 * Topological order is enforced — a feat never appears before its class-feature prerequisites.
 * The class feat's own name is ignored as an intra-class prerequisite.
 *
 * @param {object[]} features
 * @param {Map<string,object>} featByName
 * @param {string} classFeatNameLc  Lowercase name of the class feat
 * @returns {object[]}
 */
function sortClassFeatures(features, featByName, classFeatNameLc) {
    const nameSet = new Set(features.map(f => f.name.toLowerCase()));

    /** True if prereqStr is an intra-class feature dependency. */
    function isIntraClassPrereq(prereqStr) {
        if (prereqStr.toLowerCase() === classFeatNameLc) return false;
        const linked = featByName.get(prereqStr.toLowerCase());
        return !!(linked && nameSet.has(linked.name.toLowerCase()));
    }

    // Build the directed graph: prereq → [feats that depend on prereq].
    const inDegree = new Map(features.map(f => [f.name, 0]));
    const dependents = new Map(features.map(f => [f.name, []]));
    for (const feat of features) {
        for (const prereqStr of feat.prerequisites) {
            if (!isIntraClassPrereq(prereqStr)) continue;
            const linked = featByName.get(prereqStr.toLowerCase());
            if (!linked) continue;
            dependents.get(linked.name)?.push(feat.name);
            inDegree.set(feat.name, (inDegree.get(feat.name) ?? 0) + 1);
        }
    }

    // Priority: fewest effective prerequisites first, then alphabetical name.
    // Exact class-feat-name prerequisites count as 0 (implicit for all class features).
    // "N Classname Features" prerequisites count as N.
    // Skill prerequisites count as 1 + a fractional offset by rank:
    //   Novice 1.01, Adept 1.02, Expert 1.03, Master 1.04
    // Everything else counts as 1.
    const SKILL_TIER_BONUS = { novice: 0.01, adept: 0.02, expert: 0.03, master: 0.04 };

    function prereqWeight(prereqStr) {
        if (prereqStr.toLowerCase() === classFeatNameLc) return 0;
        const numMatch = prereqStr.match(/^(\d+)\s/);
        if (numMatch) return parseInt(numMatch[1]);
        const tierWord = prereqStr.toLowerCase().split(/[\s,]+/).find(w => SKILL_TIER_BONUS[w]);
        return tierWord ? 1 + SKILL_TIER_BONUS[tierWord] : 1;
    }

    function effectiveCount(feat) {
        return feat.prerequisites.reduce((sum, p) => sum + prereqWeight(p), 0);
    }

    function insertSorted(queue, feat) {
        const idx = queue.findIndex(q => {
            const countDiff = effectiveCount(feat) - effectiveCount(q);
            if (countDiff !== 0) return countDiff < 0;
            return feat.name.localeCompare(q.name) < 0;
        });
        idx === -1 ? queue.push(feat) : queue.splice(idx, 0, feat);
    }

    // Start with features whose intra-class prerequisites are already satisfied.
    const queue = [];
    for (const feat of features) {
        if (inDegree.get(feat.name) === 0) insertSorted(queue, feat);
    }

    const sorted = [];
    while (queue.length) {
        const feat = queue.shift();
        sorted.push(feat);
        for (const depName of (dependents.get(feat.name) ?? [])) {
            const dep = features.find(f => f.name === depName);
            if (!dep) continue;
            const newDeg = inDegree.get(depName) - 1;
            inDegree.set(depName, newDeg);
            if (newDeg === 0) insertSorted(queue, dep);
        }
    }

    // Append any cyclic features alphabetically at the end.
    for (const feat of features.filter(f => !sorted.includes(f)).sort((a, b) => a.name.localeCompare(b.name))) {
        sorted.push(feat);
    }

    return sorted;
}

/** Build the complete rulebook-style class summary element. */
async function buildClassSummaryElement(rawClassName) {
    const container = document.createElement("div");
    container.classList.add("class-summary-enricher");

    let allEntries;
    try {
        allEntries = await loadFeatEntries();
    } catch (err) {
        const span = document.createElement("span");
        span.style.color = "red";
        span.textContent = `[ClassSummary: error loading feats – ${err.message}]`;
        return span;
    }

    const entries = filterByContentSets(allEntries);
    const classSlug = sluggify(rawClassName);

    // The class feat has the "Class" keyword and a name matching the input.
    const classFeat = entries.find(e =>
        e.keywords.includes("Class") &&
        (e.name.toLowerCase() === rawClassName.toLowerCase() || sluggify(e.name) === classSlug)
    );

    if (!classFeat) {
        const span = document.createElement("span");
        span.style.color = "red";
        span.textContent = `[ClassSummary: unknown class "${rawClassName}"]`;
        return span;
    }

    // All non-class feats whose system.class points at this class.
    const rawFeatures = entries.filter(e =>
        !e.keywords.includes("Class") &&
        (e.class.toLowerCase() === rawClassName.toLowerCase() || sluggify(e.class) === classSlug)
    );

    // Global name lookup used for prerequisite chain resolution.
    const featByName = new Map(entries.map(e => [e.name.toLowerCase(), e]));

    // Sort: fewest intra-class prerequisites first, then alphabetical.
    const classFeatures = sortClassFeatures(rawFeatures, featByName, classFeat.name.toLowerCase());

    // Automation stats across the class feat + all features.
    const allItems = [classFeat, ...classFeatures];
    const automatedCount = allItems.filter(isAutomated).length;
    const needsCount = allItems.length - automatedCount;
    const pct = allItems.length > 0 ? Math.round((automatedCount / allItems.length) * 100) : 0;

    // ── Class heading ─────────────────────────────────────────────────────────
    const header = document.createElement("div");
    header.classList.add("class-summary-header");

    const titleEl = document.createElement("h2");
    titleEl.classList.add("class-summary-title");
    titleEl.textContent = classFeat.name;
    header.appendChild(titleEl);

    // Automation — simple text line, no bar
    const autoText = document.createElement("p");
    autoText.classList.add("automation-text");
    autoText.innerHTML =
        `Automation: <span class="auto-pct">${pct}%</span>` +
        ` (<span class="auto-good">${automatedCount} automated / no automation needed</span>` +
        ` · <span class="auto-needs">${needsCount} needs automation</span>)`;
    header.appendChild(autoText);
    container.appendChild(header);

    // ── Class feat entry ──────────────────────────────────────────────────────
    container.appendChild(await buildFeatureEntry(classFeat, true));

    // ── Class features ────────────────────────────────────────────────────────
    if (classFeatures.length > 0) {
        const featuresSection = document.createElement("div");
        featuresSection.classList.add("class-features-section");

        const sectionTitle = document.createElement("h3");
        sectionTitle.classList.add("class-features-section-title");
        sectionTitle.textContent = `${classFeat.name} Features`;
        featuresSection.appendChild(sectionTitle);

        for (const el of await Promise.all(classFeatures.map(f => buildFeatureEntry(f, false)))) {
            featuresSection.appendChild(el);
        }
        container.appendChild(featuresSection);
    }

    return container;
}

/**
 * Build a single PTU rulebook-style feature entry block.
 * @param {object} feat
 * @param {boolean} isClassFeat
 * @returns {Promise<HTMLElement>}
 */
async function buildFeatureEntry(feat, isClassFeat) {
    const entry = document.createElement("div");
    entry.classList.add("class-feature-entry");
    if (isClassFeat) entry.classList.add("class-feat-entry");

    // ── Heading row: clickable feature name + automation badge ────────────────
    const headRow = document.createElement("div");
    headRow.classList.add("feature-head-row");

    const nameEl = document.createElement(isClassFeat ? "h3" : "h4");
    nameEl.classList.add("feature-name");

    const link = document.createElement("a");
    link.classList.add("content-link", "feature-name-link");
    link.dataset.link = "";
    link.dataset.uuid = feat.uuid;
    link.dataset.type = "Item";
    link.draggable = true;
    link.textContent = feat.name;
    nameEl.appendChild(link);
    headRow.appendChild(nameEl);

    const autoBadge = document.createElement("span");
    autoBadge.classList.add("auto-badge", isAutomated(feat) ? "auto-good" : "auto-needs");
    autoBadge.title = feat.automationStatus || "needs-automation";
    autoBadge.innerHTML = isAutomated(feat)
        ? `<i class="fa-solid fa-check"></i>`
        : `<i class="fa-solid fa-xmark"></i>`;
    headRow.appendChild(autoBadge);
    entry.appendChild(headRow);

    // ── Metadata stack: [Tags], Prerequisites, Frequency – Action ─────────────
    const tags = getBookTags(feat);
    const prereqs = feat.prerequisites.filter(Boolean);
    const freqText = formatFrequency(feat);

    if (tags.length > 0 || prereqs.length > 0 || freqText) {
        const meta = document.createElement("div");
        meta.classList.add("feature-meta");

        if (tags.length > 0) {
            const tagsEl = document.createElement("p");
            tagsEl.classList.add("feature-tags");
            tagsEl.textContent = tags.map(t => `[${t}]`).join(" ");
            meta.appendChild(tagsEl);
        }

        if (prereqs.length > 0) {
            const prereqEl = document.createElement("p");
            prereqEl.classList.add("feature-prereqs");
            const label = document.createElement("strong");
            label.textContent = "Prerequisites: ";
            prereqEl.appendChild(label);
            prereqEl.appendChild(document.createTextNode(prereqs.join(", ")));
            meta.appendChild(prereqEl);
        }

        if (freqText) {
            const freqEl = document.createElement("p");
            freqEl.classList.add("feature-frequency");
            freqEl.textContent = freqText;
            meta.appendChild(freqEl);
        }

        entry.appendChild(meta);
    }

    // ── Description ───────────────────────────────────────────────────────────
    if (feat.effect) {
        const desc = document.createElement("div");
        desc.classList.add("feature-desc");
        desc.innerHTML = await TextEditor.enrichHTML(formatEffectHtml(feat.effect), { async: true });
        entry.appendChild(desc);
    }

    return entry;
}

export const ClassSummaryEnricher = {
    listen() {
        Hooks.on("setup", () => {
            CONFIG.TextEditor.enrichers.push({
                pattern: /@ClassSummary\[([^\]]+)\]/gim,
                enricher: async (match) => buildClassSummaryElement(match[1].trim()),
            });
        });
    },
};
