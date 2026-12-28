import { getActiveContentSetKeys } from "../../util/content-sets.js";

const { HandlebarsApplicationMixin, ApplicationV2, DialogV2 } = foundry.applications.api;

const EXCLUDED_FLAG = "excludedFromMigration";
const CONTENT_MODIFIED_FLAG = "lastContentModified";
const DEFAULT_POKEBALL_IMG = "systems/ptu/static/images/item_icons/basic ball.webp";

const IGNORED_TOP_LEVEL_KEYS = [
  "_id",
  "_stats",
  "ownership",
  "sort",
  "folder",
  "type",
  "effects",
];

const IGNORED_SYSTEM_KEYS = [
  "system.schema",
  "system.schemaInfo",
  "system.enabled",
  "system.origin",
  "system.quantity",
  "system.free",
  "system.notes",
  "system.useCount",
  "system.stab",
  "system.damageBonus",
  "system.start",
  "system.expired",
  "system.target",
  "system.context",
  "system.badge",
  "system.value",
  "system.active",
  "system.owned",
];

const IGNORED_FLAG_KEYS = [
  "flags.ptu.devNote",
  "flags.ptu.prereqBackup",
  `flags.ptu.${EXCLUDED_FLAG}`,
  `flags.ptu.${CONTENT_MODIFIED_FLAG}`,
];

function deletePath(obj, path) {
  const parts = path.split(".");
  let current = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (current == null || typeof current !== "object") return;
    current = current[parts[i]];
  }
  if (current != null && typeof current === "object") {
    delete current[parts[parts.length - 1]];
  }
}

function removeKeys(obj, keys) {
  for (const key of keys) {
    deletePath(obj, key);
  }
  return obj;
}

function normalizePokeballKey(name) {
  return String(name ?? "")
    .replace(/\s*\[[^\]]*\]\s*$/, "")
    .toLowerCase()
    .replace(/pok[eé]\s*ball/g, "basic")
    .replace(/\bball\b/g, "")
    .trim();
}

async function buildPokeballImageMap() {
  const map = new Map();
  const pack = game.packs.get("ptu.items");
  if (pack) {
    try {
      const index = await pack.getIndex({ fields: ["type", "name", "img"] });
      for (const entry of index) {
        if (entry.type !== "pokeball" || !entry.img) continue;
        const key = normalizePokeballKey(entry.name);
        if (key && !map.has(key)) map.set(key, entry.img);
      }
    } catch (err) {
      console.warn("PTU | DocumentMigration: could not index pokeball icons", err);
    }
  }
  for (const item of game.items.contents) {
    if (item.type !== "pokeball" || !item.img) continue;
    const key = normalizePokeballKey(item.name);
    if (key && !map.has(key)) map.set(key, item.img);
  }
  return map;
}

function getChoiceSetFlag(rule) {
  if (rule.flag && !rule.flag.startsWith("{")) return rule.flag;
  return null;
}

function findMatchingChoiceSetRule(originRule, choiceSetIndex, itemRules) {
  const flag = getChoiceSetFlag(originRule);
  if (flag) {
    const byFlag = itemRules.find(r => r?.key === "ChoiceSet" && r.flag === flag);
    if (byFlag) return byFlag;
  }
  const itemChoiceSets = itemRules.filter(r => r?.key === "ChoiceSet");
  return itemChoiceSets[choiceSetIndex] ?? null;
}

function getChoiceSetSelection(originRule, itemRule, itemObj) {
  if (itemRule?.selection !== undefined && itemRule?.selection !== null) {
    return itemRule.selection;
  }
  const flag = getChoiceSetFlag(originRule);
  if (flag) {
    const flagged = itemObj.flags?.ptu?.rulesSelections?.[flag];
    if (flagged !== undefined && flagged !== null) return flagged;
  }
  return null;
}

function resolveChoiceLabel(choiceRule, selection, item) {
  if (Array.isArray(choiceRule.choices)) {
    const match = choiceRule.choices.find(
      c => c?.value === selection || String(c?.value) === String(selection)
    );
    if (!match?.label) return null;
    const label = game.i18n.localize(match.label);
    return label.includes("{") ? null : label;
  }
  if (typeof choiceRule.choices === "string" && item?.actor) {
    const dynamicChoices = foundry.utils.getProperty(item.actor, choiceRule.choices);
    if (Array.isArray(dynamicChoices)) {
      const match = dynamicChoices.find(
        c => c?.value === selection || String(c?.value) === String(selection)
      );
      if (match?.label) return game.i18n.localize(match.label);
    } else if (dynamicChoices && typeof dynamicChoices === "object" && typeof dynamicChoices[selection] === "string") {
      return game.i18n.localize(dynamicChoices[selection]);
    }
  }
  return null;
}

function appendChoiceLabel(name, label) {
  const next = `${name} (${label})`;
  const escaped = RegExp.escape(label);
  return next.replace(new RegExp(`\\(${escaped}\\) \\(${escaped}\\)$`), `(${label})`);
}

function applyChoiceSetData(patch, item, itemObj, originObj) {
  const originRules = Array.isArray(patch.system?.rules) ? patch.system.rules : [];
  const itemRules = Array.isArray(itemObj.system?.rules) ? itemObj.system.rules : [];

  let choiceSetIndex = 0;
  let expectedName = originObj.name;
  let hasUnresolvedNamePart = false;
  let suffixPattern = "";

  for (const originRule of originRules) {
    if (originRule?.key !== "ChoiceSet") continue;
    const itemRule = findMatchingChoiceSetRule(originRule, choiceSetIndex, itemRules);
    choiceSetIndex++;

    const selection = getChoiceSetSelection(originRule, itemRule, itemObj);
    if (selection !== null) {
      originRule.selection = foundry.utils.deepClone(selection);
      if (
        originRule.rollOption
        && typeof itemRule?.rollOption === "string"
        && itemRule.rollOption.startsWith(`${originRule.rollOption}:`)
      ) {
        originRule.rollOption = itemRule.rollOption;
      }

      if (originRule.adjustName !== false) {
        const label = resolveChoiceLabel(originRule, selection, item);
        if (label) {
          expectedName = appendChoiceLabel(expectedName, label);
          const escaped = RegExp.escape(label);
          suffixPattern += `(?: \\(${escaped}\\))?`;
        } else {
          hasUnresolvedNamePart = true;
          suffixPattern += "(?: \\([^()]+\\))?";
        }
      }
    } else if (itemRule?.ignored === true && originRule.allowNoSelection) {
      originRule.ignored = true;
    }
  }

  let matchesChoiceSetName = false;
  if (itemObj.name.startsWith(originObj.name)) {
    const itemSuffix = itemObj.name.slice(originObj.name.length);
    const expectedSuffix = expectedName.slice(originObj.name.length);
    matchesChoiceSetName = itemSuffix.toLowerCase() === expectedSuffix.toLowerCase()
      || (hasUnresolvedNamePart && new RegExp(`^${suffixPattern}$`, "i").test(itemSuffix));
  }

  if (matchesChoiceSetName) {
    patch.name = itemObj.name;
  }

  return matchesChoiceSetName;
}

function hasRuntimeFlagDiff(itemObj, originObj) {
  const itemFlat = foundry.utils.flattenObject(itemObj.flags ?? {});
  const originFlat = foundry.utils.flattenObject(originObj.flags ?? {});
  for (const [key, val] of Object.entries(itemFlat)) {
    if (
      key.startsWith("ptu.rollOptions")
      || key === "core.sourceId"
      || key === "ptu.devNote"
      || key === "ptu.prereqBackup"
      || key === "ptu.automationStatus"
      || key === `ptu.${CONTENT_MODIFIED_FLAG}`
    ) {
      continue;
    }
    if (!foundry.utils.equals(val, originFlat[key])) return true;
  }
  return false;
}

function buildPatch(item, itemObj, originObj) {
  const patch = foundry.utils.deepClone(originObj);
  removeKeys(patch, IGNORED_TOP_LEVEL_KEYS);
  removeKeys(patch, IGNORED_SYSTEM_KEYS);
  removeKeys(patch, IGNORED_FLAG_KEYS);

  const originAutomationStatus = patch.flags?.ptu?.automationStatus;
  const preservedFlags = foundry.utils.deepClone(itemObj.flags ?? {});
  removeKeys(preservedFlags, [
    "ptu.devNote",
    "ptu.prereqBackup",
    `ptu.${EXCLUDED_FLAG}`,
    `ptu.${CONTENT_MODIFIED_FLAG}`,
  ]);

  patch.flags = foundry.utils.mergeObject(patch.flags ?? {}, preservedFlags, { inplace: false });
  if (originAutomationStatus !== undefined) {
    foundry.utils.setProperty(patch, "flags.ptu.automationStatus", originAutomationStatus);
  }

  const matchesChoiceSetName = applyChoiceSetData(patch, item, itemObj, originObj);

  return { patch, matchesChoiceSetName };
}

function listChanges(currentObj, patchObj) {
  const flatCurrent = foundry.utils.flattenObject(currentObj);
  const flatPatch = foundry.utils.flattenObject(patchObj);
  const changes = [];

  for (const key of Object.keys(flatPatch)) {
    if (key.startsWith("flags.ptu.rollOptions")) continue;
    if (key === `flags.ptu.${EXCLUDED_FLAG}`) continue;
    if (key === `flags.ptu.${CONTENT_MODIFIED_FLAG}`) continue;
    const oldVal = flatCurrent[key];
    const newVal = flatPatch[key];
    if (foundry.utils.equals(oldVal, newVal)) continue;

    let op = "M";
    if (newVal === undefined) op = "R";
    else if (oldVal === undefined) op = "A";

    changes.push({ path: key, op, oldValue: oldVal, newValue: newVal });
  }

  return changes;
}

function formatDiffValue(value) {
  if (value === undefined) return "—";
  if (value === null) return "null";
  if (typeof value === "string") return value || '""';
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value, null, 2);
}

function isComplexValue(value) {
  return value !== null && typeof value === "object";
}

function getSourceUuid(item) {
  return item._stats?.compendiumSource || item.flags?.core?.sourceId || null;
}

function isOriginDisabledByContentSet(origin, activeContentSets) {
  if (!game.settings.get("ptu", "contentSetsEnabled")) return false;
  const contentSet = origin.system?.contentSet;
  if (!contentSet || contentSet === "homebrew") return false;
  return !activeContentSets.includes(contentSet);
}

/**
 * Scan world documents for compendium-sourced items that differ from their source.
 * @param {object} [options]
 * @param {Actor[]|null} [options.actors=null] Restrict actor scanning to these actors. When provided, defaults includeNPCs to true and includeWorldItems to false.
 * @param {boolean} [options.includeNPCs] Include actors without a player owner. Defaults to false, or true when actors is provided.
 * @param {boolean} [options.includeWorldItems] Include unowned world items. Defaults to true, or false when actors is provided.
 * @returns {Promise<Array<object>>}
 */
export async function collectOutdatedDocuments({
  actors = null,
  includeNPCs = actors !== null,
  includeWorldItems = actors === null,
} = {}) {
  const activeContentSets = getActiveContentSetKeys();
  const pokeballImages = await buildPokeballImageMap();
  const originCache = new Map();

  async function resolveOrigin(uuid) {
    if (originCache.has(uuid)) return originCache.get(uuid);
    let doc = null;
    try {
      doc = await fromUuid(uuid);
    } catch (err) {
      console.warn(`PTU | DocumentMigration: failed to resolve ${uuid}`, err);
    }
    originCache.set(uuid, doc ?? null);
    return doc ?? null;
  }

  const candidates = [];
  const actorList = actors === null ? game.actors.contents : actors;
  const seenActorUuids = new Set();

  for (const actor of actorList) {
    if (!actor || seenActorUuids.has(actor.uuid)) continue;
    seenActorUuids.add(actor.uuid);
    const isNPC = !actor.hasPlayerOwner;
    if (!includeNPCs && isNPC) continue;
    const isPokemon = actor.type === "pokemon";
    const trainerName = isPokemon ? (actor.trainer?.name ?? "") : "";
    const pokeballName = isPokemon ? (actor.system?.pokeball || "") : "";
    const pokeballImg = isPokemon
      ? (pokeballImages.get(normalizePokeballKey(pokeballName)) ?? DEFAULT_POKEBALL_IMG)
      : "";

    for (const item of actor.items.contents) {
      candidates.push({
        item,
        ownerName: actor.name,
        ownerUuid: actor.uuid,
        trainerName,
        isPokemon,
        pokeballName,
        pokeballImg,
        isNPC,
        isWorldItem: false,
      });
    }
  }

  if (includeWorldItems) {
    for (const item of game.items.contents) {
      candidates.push({
        item,
        ownerName: game.i18n.localize("PTU.DocumentMigration.WorldItems"),
        ownerUuid: null,
        trainerName: "",
        isPokemon: false,
        pokeballName: "",
        pokeballImg: "",
        isNPC: false,
        isWorldItem: true,
      });
    }
  }

  const entries = [];

  for (const candidate of candidates) {
    const { item, ownerName, ownerUuid, trainerName, isPokemon, pokeballName, pokeballImg, isNPC, isWorldItem } = candidate;
    const sourceUuid = getSourceUuid(item);
    if (!sourceUuid?.startsWith("Compendium.")) continue;

    const origin = await resolveOrigin(sourceUuid);
    if (!origin || origin.type !== item.type) continue;
    if (isOriginDisabledByContentSet(origin, activeContentSets)) continue;

    const itemObj = item.toObject();
    const originObj = origin.toObject();
    const { patch, matchesChoiceSetName } = buildPatch(item, itemObj, originObj);
    const changes = listChanges(itemObj, patch);
    if (changes.length === 0) continue;

    const isRedirected = origin.uuid !== sourceUuid;
    const contentSetKey = origin.system?.contentSet ?? "";
    const contentSetLabel = isRedirected
      ? game.i18n.localize(CONFIG.PTU.contentSets?.[contentSetKey]?.label || contentSetKey || "PTU.DocumentMigration.Badge.ContentSet")
      : "";

    const isExcluded = Boolean(item.getFlag("ptu", EXCLUDED_FLAG));
    const isRenamed = !matchesChoiceSetName && patch.name !== item.name;
    const originModified = origin._stats?.modifiedTime ?? 0;
    const contentModified = itemObj.flags?.ptu?.[CONTENT_MODIFIED_FLAG];
    const hasNonFlagChanges = changes.some(c => !c.path.startsWith("flags."));

    let isModified = false;
    if (hasNonFlagChanges && originModified > 0) {
      if (contentModified !== undefined) {
        isModified = contentModified > originModified;
      } else {
        const itemModified = item._stats?.modifiedTime ?? 0;
        isModified = itemModified > originModified && !hasRuntimeFlagDiff(itemObj, originObj);
      }
    }

    const defaultChecked = !isExcluded && !isRenamed && !isModified && !isNPC;
    const hasEffectDiff = (patch.system?.effect ?? "") !== (itemObj.system?.effect ?? "");

    entries.push({
      id: item.uuid,
      item,
      origin,
      sourceUuid,
      name: item.name,
      img: item.img,
      type: item.type,
      typeLabel: game.i18n.localize(`TYPES.Item.${item.type}`),
      ownerName,
      ownerUuid,
      trainerName,
      isPokemon,
      pokeballName,
      pokeballImg,
      isNPC,
      isWorldItem,
      isRedirected,
      contentSetLabel,
      isExcluded,
      isRenamed,
      isModified,
      defaultChecked,
      checked: defaultChecked,
      patch,
      changes,
      hasEffectDiff,
      changeSummary: changes.map(c => `${c.path} (${c.op})`).join("\n"),
    });
  }

  entries.sort((a, b) =>
    Number(b.defaultChecked) - Number(a.defaultChecked)
    || Number(a.isExcluded) - Number(b.isExcluded)
    || Number(a.isNPC) - Number(b.isNPC)
    || a.trainerName.localeCompare(b.trainerName)
    || a.ownerName.localeCompare(b.ownerName)
    || a.name.localeCompare(b.name)
  );

  return entries;
}

function ruleSimilarityScore(a, b) {
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return -1;
  if (foundry.utils.equals(a, b)) return 100;
  if (!a.key || a.key !== b.key) return -1;

  const flatA = foundry.utils.flattenObject(a);
  const flatB = foundry.utils.flattenObject(b);
  const keys = new Set([...Object.keys(flatA), ...Object.keys(flatB)]);
  let matches = 0;
  for (const k of keys) {
    if (foundry.utils.equals(flatA[k], flatB[k])) matches++;
  }
  const ratio = keys.size > 0 ? matches / keys.size : 1;
  return 10 + ratio * 40;
}

function alignRules(oldRules, newRules) {
  const m = oldRules.length;
  const n = newRules.length;
  const dp = Array.from({ length: m + 1 }, () => new Float64Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      let best = Math.max(dp[i + 1][j], dp[i][j + 1]);
      const score = ruleSimilarityScore(oldRules[i], newRules[j]);
      if (score >= 0) {
        best = Math.max(best, score + dp[i + 1][j + 1]);
      }
      dp[i][j] = best;
    }
  }

  const diffs = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    const score = ruleSimilarityScore(oldRules[i], newRules[j]);
    if (score >= 0 && Math.abs(dp[i][j] - (score + dp[i + 1][j + 1])) < 1e-9) {
      if (!foundry.utils.equals(oldRules[i], newRules[j])) {
        diffs.push({ op: "M", oldIndex: i, newIndex: j, oldRule: oldRules[i], newRule: newRules[j] });
      }
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      diffs.push({ op: "R", oldIndex: i, newIndex: null, oldRule: oldRules[i], newRule: null });
      i++;
    } else {
      diffs.push({ op: "A", oldIndex: null, newIndex: j, oldRule: null, newRule: newRules[j] });
      j++;
    }
  }
  while (i < m) {
    diffs.push({ op: "R", oldIndex: i, newIndex: null, oldRule: oldRules[i], newRule: null });
    i++;
  }
  while (j < n) {
    diffs.push({ op: "A", oldIndex: null, newIndex: j, oldRule: null, newRule: newRules[j] });
    j++;
  }
  return diffs;
}

function diffRuleObjects(oldRule, newRule) {
  const flatOld = foundry.utils.flattenObject(oldRule);
  const flatNew = foundry.utils.flattenObject(newRule);
  const keys = new Set([...Object.keys(flatOld), ...Object.keys(flatNew)]);
  const fieldDiffs = [];

  for (const key of keys) {
    if (foundry.utils.equals(flatOld[key], flatNew[key])) continue;
    fieldDiffs.push({ path: key, oldValue: flatOld[key], newValue: flatNew[key] });
  }
  return fieldDiffs;
}

function renderDiffCell(value, escape) {
  const text = escape(formatDiffValue(value));
  return isComplexValue(value) ? `<pre>${text}</pre>` : `<code>${text}</code>`;
}

function renderRuleDiffs(ruleChange, escape) {
  const oldRules = Array.isArray(ruleChange.oldValue) ? ruleChange.oldValue : [];
  const newRules = Array.isArray(ruleChange.newValue) ? ruleChange.newValue : [];
  const diffs = alignRules(oldRules, newRules);
  if (diffs.length === 0) return "";

  const cards = diffs.map(diff => {
    const rule = diff.newRule ?? diff.oldRule;
    const ruleKey = rule?.key || game.i18n.localize("PTU.DocumentMigration.Compare.RuleUnknown");
    const ruleHint = rule?.flag || rule?.label || rule?.slug || "";
    const meta = ruleHint ? ` <span class="rule-meta">${escape(ruleHint)}</span>` : "";

    if (diff.op === "A") {
      return `
        <div class="rule-diff-card is-added">
          <div class="rule-diff-header">
            <span class="rule-op-badge badge-added">${game.i18n.localize("PTU.DocumentMigration.Compare.RuleAdded")}</span>
            <strong>${game.i18n.format("PTU.DocumentMigration.Compare.RuleIndex", { index: diff.newIndex + 1 })}</strong>
            <code class="rule-key">${escape(ruleKey)}</code>${meta}
          </div>
          <pre class="rule-json">${escape(formatDiffValue(diff.newRule))}</pre>
        </div>
      `;
    }

    if (diff.op === "R") {
      return `
        <div class="rule-diff-card is-removed">
          <div class="rule-diff-header">
            <span class="rule-op-badge badge-removed">${game.i18n.localize("PTU.DocumentMigration.Compare.RuleRemoved")}</span>
            <strong>${game.i18n.format("PTU.DocumentMigration.Compare.RuleIndex", { index: diff.oldIndex + 1 })}</strong>
            <code class="rule-key">${escape(ruleKey)}</code>${meta}
          </div>
          <pre class="rule-json">${escape(formatDiffValue(diff.oldRule))}</pre>
        </div>
      `;
    }

    const indexLabel = diff.oldIndex === diff.newIndex
      ? game.i18n.format("PTU.DocumentMigration.Compare.RuleIndex", { index: diff.newIndex + 1 })
      : game.i18n.format("PTU.DocumentMigration.Compare.RuleMoved", { from: diff.oldIndex + 1, to: diff.newIndex + 1 });
    const rows = diffRuleObjects(diff.oldRule, diff.newRule).map(change => `
      <tr>
        <td class="diff-path"><code>${escape(change.path)}</code></td>
        <td class="diff-old">${renderDiffCell(change.oldValue, escape)}</td>
        <td class="diff-new">${renderDiffCell(change.newValue, escape)}</td>
      </tr>
    `).join("");

    return `
      <div class="rule-diff-card is-modified">
        <div class="rule-diff-header">
          <span class="rule-op-badge badge-modified">${game.i18n.localize("PTU.DocumentMigration.Compare.RuleModified")}</span>
          <strong>${indexLabel}</strong>
          <code class="rule-key">${escape(ruleKey)}</code>${meta}
        </div>
        <table class="diff-table">
          <thead>
            <tr>
              <th>${game.i18n.localize("PTU.DocumentMigration.Compare.Field")}</th>
              <th>${game.i18n.localize("PTU.DocumentMigration.Compare.Current")}</th>
              <th>${game.i18n.localize("PTU.DocumentMigration.Compare.Updated")}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }).join("");

  return `
    <div class="doc-migration-rule-diffs">
      <h4>${game.i18n.localize("PTU.DocumentMigration.Compare.RuleChanges")}</h4>
      ${cards}
    </div>
  `;
}

function showComparisonDialog(entry) {
  const escape = foundry.utils.escapeHTML;
  const parts = [];

  if (entry.hasEffectDiff) {
    const oldEffect = entry.item.toObject().system?.effect || `<em>${game.i18n.localize("PTU.DocumentMigration.Compare.Empty")}</em>`;
    const newEffect = entry.patch.system?.effect || `<em>${game.i18n.localize("PTU.DocumentMigration.Compare.Empty")}</em>`;
    parts.push(`
      <div class="doc-migration-effect-compare">
        <div class="compare-pane">
          <h4>${game.i18n.localize("PTU.DocumentMigration.Compare.CurrentEffect")}</h4>
          <div class="compare-body">${oldEffect}</div>
        </div>
        <div class="compare-pane">
          <h4>${game.i18n.localize("PTU.DocumentMigration.Compare.UpdatedEffect")}</h4>
          <div class="compare-body">${newEffect}</div>
        </div>
      </div>
    `);
  }

  const ruleChange = entry.changes.find(c => c.path === "system.rules");
  const fieldChanges = entry.changes.filter(c => c.path !== "system.effect" && c.path !== "system.rules");

  if (fieldChanges.length > 0) {
    const rows = fieldChanges.map(change => `
      <tr>
        <td class="diff-path"><code>${escape(change.path)}</code></td>
        <td class="diff-old">${renderDiffCell(change.oldValue, escape)}</td>
        <td class="diff-new">${renderDiffCell(change.newValue, escape)}</td>
      </tr>
    `).join("");

    parts.push(`
      <div class="doc-migration-field-table">
        <h4>${game.i18n.localize("PTU.DocumentMigration.Compare.ChangedFields")}</h4>
        <table class="diff-table">
          <thead>
            <tr>
              <th>${game.i18n.localize("PTU.DocumentMigration.Compare.Field")}</th>
              <th>${game.i18n.localize("PTU.DocumentMigration.Compare.Current")}</th>
              <th>${game.i18n.localize("PTU.DocumentMigration.Compare.Updated")}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `);
  }

  if (ruleChange) {
    parts.push(renderRuleDiffs(ruleChange, escape));
  }

  DialogV2.wait({
    window: {
      title: game.i18n.format("PTU.DocumentMigration.Compare.Title", {
        name: entry.name,
        owner: entry.trainerName ? `${entry.ownerName} (${entry.trainerName})` : entry.ownerName,
      }),
      resizable: true,
    },
    position: { width: 820, height: 560 },
    classes: ["ptu", "doc-migration-compare"],
    content: `<div class="doc-migration-compare-content">${parts.join("")}</div>`,
    buttons: [
      {
        action: "close",
        label: game.i18n.localize("Close"),
        icon: "fas fa-times",
        default: true,
      },
    ],
  });
}

export class DocumentMigrationApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "ptu-document-migration",
    classes: ["ptu", "document-migration"],
    position: {
      width: 720,
      height: 620,
    },
    window: {
      title: "PTU.DocumentMigration.Title",
      icon: "fas fa-sync-alt",
      minimizable: true,
      resizable: true,
    },
    actions: {
      selectAll: DocumentMigrationApp.#selectAll,
      selectNone: DocumentMigrationApp.#selectNone,
      resetDefaults: DocumentMigrationApp.#resetDefaults,
      compareItem: DocumentMigrationApp.#compareItem,
      openItem: DocumentMigrationApp.#openItem,
      applyUpdates: DocumentMigrationApp.#applyUpdates,
      cancel: DocumentMigrationApp.#cancel,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/apps/document-migration.hbs",
    },
  };

  constructor(options = {}) {
    super(options);
    this._actors = options.actors ?? null;
    this._includeNPCs = options.includeNPCs ?? (this._actors !== null);
    this._includeWorldItems = options.includeWorldItems ?? (this._actors === null);
    this._showExcluded = Boolean(options.showExcluded);
    this._searchQuery = "";
    this._entries = options.entries ?? [];
    this._loaded = Array.isArray(options.entries);
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);

    if (!this._loaded) {
      this._entries = await collectOutdatedDocuments({
        actors: this._actors,
        includeNPCs: this._includeNPCs,
        includeWorldItems: this._includeWorldItems,
      });
      this._loaded = true;
    }

    const query = this._searchQuery.trim().toLowerCase();
    const visibleEntries = [];
    let excludedCount = 0;
    let selectedCount = 0;

    for (let index = 0; index < this._entries.length; index++) {
      const entry = this._entries[index];
      if (entry.isExcluded) excludedCount++;
      if (entry.checked) selectedCount++;

      if (!this._showExcluded && entry.isExcluded) continue;
      if (query) {
        const haystack = `${entry.name} ${entry.ownerName} ${entry.trainerName} ${entry.typeLabel} ${entry.contentSetLabel}`.toLowerCase();
        if (!haystack.includes(query)) continue;
      }

      visibleEntries.push({
        ...entry,
        index,
        changeCount: entry.changes.length,
      });
    }

    const visibleSelectedCount = visibleEntries.filter(e => e.checked).length;

    return {
      ...context,
      entries: visibleEntries,
      totalCount: this._entries.length,
      visibleCount: visibleEntries.length,
      excludedCount,
      selectedCount,
      allVisibleSelected: visibleEntries.length > 0 && visibleSelectedCount === visibleEntries.length,
      includeNPCs: this._includeNPCs,
      includeWorldItems: this._includeWorldItems,
      showExcluded: this._showExcluded,
      searchQuery: this._searchQuery,
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;

    html.querySelectorAll("input.entry-checkbox").forEach(input => {
      input.addEventListener("change", (event) => {
        const index = Number(event.currentTarget.dataset.index);
        const entry = this._entries[index];
        if (!entry) return;
        entry.checked = event.currentTarget.checked;
        this.#syncSelectionUI();
      });
    });

    const searchInput = html.querySelector("input[name='search']");
    if (searchInput) {
      searchInput.addEventListener("input", (event) => {
        this._searchQuery = event.currentTarget.value;
        this.#applyClientFilter();
      });
    }

    html.querySelector("input[name='showExcluded']")?.addEventListener("change", (event) => {
      this._showExcluded = event.currentTarget.checked;
      this.render();
    });

    html.querySelector("input[name='includeNPCs']")?.addEventListener("change", async (event) => {
      this._includeNPCs = event.currentTarget.checked;
      this._loaded = false;
      await this.render();
    });

    html.querySelector("input[name='includeWorldItems']")?.addEventListener("change", async (event) => {
      this._includeWorldItems = event.currentTarget.checked;
      this._loaded = false;
      await this.render();
    });
  }

  #applyClientFilter() {
    const query = this._searchQuery.trim().toLowerCase();
    const rows = this.element.querySelectorAll(".migration-row");
    for (const row of rows) {
      const text = (row.dataset.search ?? "").toLowerCase();
      row.hidden = Boolean(query) && !text.includes(query);
    }
    this.#syncSelectionUI();
  }

  #syncSelectionUI() {
    const selectedCount = this._entries.filter(e => e.checked).length;
    const countEl = this.element.querySelector(".selected-count");
    if (countEl) countEl.textContent = String(selectedCount);

    const applyBtn = this.element.querySelector("button[data-action='applyUpdates']");
    if (applyBtn) {
      const badge = applyBtn.querySelector(".apply-count");
      if (badge) badge.textContent = String(selectedCount);
    }
  }

  #getVisibleIndices() {
    const indices = [];
    this.element.querySelectorAll(".migration-row:not([hidden]) input.entry-checkbox").forEach(input => {
      indices.push(Number(input.dataset.index));
    });
    return indices;
  }

  static #selectAll() {
    for (const index of this.#getVisibleIndices()) {
      if (this._entries[index]) this._entries[index].checked = true;
    }
    this.element.querySelectorAll(".migration-row:not([hidden]) input.entry-checkbox").forEach(input => {
      input.checked = true;
    });
    this.#syncSelectionUI();
  }

  static #selectNone() {
    for (const index of this.#getVisibleIndices()) {
      if (this._entries[index]) this._entries[index].checked = false;
    }
    this.element.querySelectorAll(".migration-row:not([hidden]) input.entry-checkbox").forEach(input => {
      input.checked = false;
    });
    this.#syncSelectionUI();
  }

  static #resetDefaults() {
    for (const entry of this._entries) {
      entry.checked = entry.defaultChecked;
    }
    this.element.querySelectorAll("input.entry-checkbox").forEach(input => {
      const index = Number(input.dataset.index);
      if (this._entries[index]) input.checked = this._entries[index].checked;
    });
    this.#syncSelectionUI();
  }

  static #compareItem(event, target) {
    const index = Number(target.dataset.index);
    const entry = this._entries[index];
    if (entry) showComparisonDialog(entry);
  }

  static #openItem(event, target) {
    const index = Number(target.dataset.index);
    const entry = this._entries[index];
    entry?.item?.sheet?.render(true);
  }

  static async #applyUpdates() {
    const toUpdate = this._entries.filter(e => e.checked);
    const toExclude = this._entries.filter(e => !e.checked && !e.isExcluded && (this._showExcluded || !e.isExcluded));

    let updatedCount = 0;
    let excludedCount = 0;
    let failedCount = 0;

    for (const entry of toUpdate) {
      try {
        const updateData = foundry.utils.deepClone(entry.patch);
        if (entry.isExcluded) {
          foundry.utils.setProperty(updateData, `flags.ptu.-=${EXCLUDED_FLAG}`, null);
        }
        if (entry.item.getFlag("ptu", CONTENT_MODIFIED_FLAG) !== undefined) {
          foundry.utils.setProperty(updateData, `flags.ptu.-=${CONTENT_MODIFIED_FLAG}`, null);
        }
        await entry.item.update(updateData, { skipContentModified: true });
        if (entry.item.sheet?.rendered) entry.item.sheet.render(true);
        updatedCount++;
      } catch (err) {
        failedCount++;
        console.error(`PTU | DocumentMigration: failed to update ${entry.name} (${entry.ownerName})`, err);
      }
    }

    for (const entry of toExclude) {
      try {
        await entry.item.setFlag("ptu", EXCLUDED_FLAG, true);
        excludedCount++;
      } catch (err) {
        console.error(`PTU | DocumentMigration: failed to mark ${entry.name} as excluded`, err);
      }
    }

    const messages = [];
    if (updatedCount > 0) {
      messages.push(game.i18n.format("PTU.DocumentMigration.Notify.Updated", { count: updatedCount }));
    }
    if (excludedCount > 0) {
      messages.push(game.i18n.format("PTU.DocumentMigration.Notify.Excluded", { count: excludedCount }));
    }
    if (messages.length === 0) {
      ui.notifications.info(game.i18n.localize("PTU.DocumentMigration.Notify.NoneSelected"));
    } else {
      ui.notifications.info(messages.join(" "));
    }

    if (failedCount > 0) {
      ui.notifications.warn(game.i18n.format("PTU.DocumentMigration.Notify.Failed", { count: failedCount }));
    }

    game.ptu.tokenPanel?.refresh?.();
    await this.close();
  }

  static #cancel() {
    this.close();
  }
}

/**
 * Scan world items and actors for compendium-sourced items that are out of date,
 * and open the review dialog so the GM can choose which items to update or exclude.
 * @param {object} [options]
 * @param {Actor[]|null} [options.actors=null] Restrict actor scanning to these actors. When provided, defaults includeNPCs to true and includeWorldItems to false.
 * @param {boolean} [options.includeNPCs] Include actors without a player owner. Defaults to false, or true when actors is provided.
 * @param {boolean} [options.includeWorldItems] Include unowned world items. Defaults to true, or false when actors is provided.
 * @param {boolean} [options.showExcluded=false]
 * @returns {Promise<DocumentMigrationApp|null>}
 */
export async function migrateDocuments({
  actors = null,
  includeNPCs = actors !== null,
  includeWorldItems = actors === null,
  showExcluded = false,
} = {}) {
  if (!game.user.isGM) {
    ui.notifications.warn(game.i18n.localize("PTU.DocumentMigration.Notify.GMOnly"));
    return null;
  }

  const entries = await collectOutdatedDocuments({ actors, includeNPCs, includeWorldItems });
  if (entries.length === 0) {
    ui.notifications.info(game.i18n.localize("PTU.DocumentMigration.Notify.UpToDate"));
    return null;
  }

  const app = new DocumentMigrationApp({
    actors,
    includeNPCs,
    includeWorldItems,
    showExcluded,
    entries,
  });
  await app.render(true);
  return app;
}
