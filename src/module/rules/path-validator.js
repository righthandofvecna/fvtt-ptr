const NUMERIC_MODES = new Set(["multiply", "downgrade", "upgrade"]);
const ADDITIVE_MODES = new Set(["add", "subtract", "remove"]);

// Paths read/written on actors at runtime that are absent from template.json.
const KNOWN_DYNAMIC_PATHS = new Set([
  "system.modifiers.resistanceSteps.mod",
  "system.modifiers.resistanceSteps.value",
  "system.modifiers.resistanceSteps.total",
  "system.modifiers.tp",
  "system.modifiers.hardened",
  "system.modifiers.immuneToEffectDamage",
  "system.modifiers.typeOverwrite",
  "system.health.tick",
]);

const KNOWN_DYNAMIC_PREFIXES = [
  "flags.",
  "system.modifiers.capabilities.",
  "system.capabilities.",
];

function getTargets(item) {
  if (item?.actor) return [item.actor];
  const models = globalThis.game?.system?.model?.Actor;
  if (!models || typeof models !== "object") return [];
  return Object.values(models)
    .filter(m => m && typeof m === "object")
    .map(system => ({ system }));
}

function isKnownDynamicPath(path) {
  if (KNOWN_DYNAMIC_PATHS.has(path)) return true;
  return KNOWN_DYNAMIC_PREFIXES.some(prefix => path.startsWith(prefix) && path.length > prefix.length);
}

function checkModeCompatibility(path, current, mode) {
  if (current === null || current === undefined) return null;
  const isObject = typeof current === "object";
  const modHint = isObject && !Array.isArray(current) && typeof current.mod === "number"
    ? ` (did you mean ${path}.mod?)`
    : "";

  if (NUMERIC_MODES.has(mode)) {
    if (isObject) return { path, reason: `target is an object, not a number${modHint}` };
    if (typeof current !== "number") return { path, reason: "target is not a number" };
    return null;
  }

  if (ADDITIVE_MODES.has(mode) && isObject && !Array.isArray(current)) {
    return { path, reason: `target is an object, not a number or array${modHint}` };
  }

  return null;
}

/**
 * Validate an ActiveEffectLike rule element path against the owning actor or system actor models.
 * Paths containing injected property placeholders (`{...}`) are skipped.
 * @param {string} path
 * @param {object} [options]
 * @param {string} [options.mode]
 * @param {PTUItem|null} [options.item]
 * @returns {{ path: string, reason: string } | null}
 */
export function validatePath(path, { mode = "", item = null } = {}) {
  if (typeof path !== "string") return null;
  const trimmed = path.trim();
  if (!trimmed) return null;
  if (/\{[^}]*\}/.test(trimmed)) return null;

  const targets = getTargets(item);
  if (targets.length === 0) return null;

  let found = false;
  let sampleValue;
  for (const target of targets) {
    const val = foundry.utils.getProperty(target, trimmed);
    if (val !== undefined) {
      found = true;
      sampleValue = val;
      break;
    }
  }

  if (found) {
    return checkModeCompatibility(trimmed, sampleValue, mode);
  }

  if (isKnownDynamicPath(trimmed)) return null;
  return { path: trimmed, reason: "path does not exist on actor" };
}

/**
 * Validate an ActiveEffectLike rule element's `path` field and return any warning.
 * @param {object} rule
 * @param {PTUItem|null} item
 * @returns {Array<{ path: string, reason: string }>}
 */
export function validateRulePath(rule, item = null) {
  if (!rule || rule.key !== "ActiveEffectLike") return [];
  const warning = validatePath(rule.path, { mode: rule.mode ?? "", item });
  return warning ? [warning] : [];
}
