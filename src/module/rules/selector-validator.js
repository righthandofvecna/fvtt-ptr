export const WILDCARD_TOKEN = "\0WILD\0";
export const SLUG_SEGMENT = "[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*";

// Exact selector names queried by each rule element family.
export const CHECK_SELECTORS = [
  "all",
  "check",
  "initiative",
  "evasion",
  "save-check",
  "save-dc",
  "hypermode",
  "paralyzed",
  "capture-dc",
  "capture-roll",
  "capture-check",
  "pokeball-throw",
  "attack",
  "attack-roll",
  "struggle-attack",
  "crit-range",
  "damage",
  "damage-roll",
  "damage-base",
  "damage-dice",
  "struggle-damage",
  "skill-check",
  "skill-check-dice",
];

const PIPELINE_SELECTORS = [
  "apply-effects",
  "damage-received",
  "damage-dealt",
  "turn-start",
  "turn-end",
  "combat-start",
  "faint",
  "apply-capture",
];

const ITEM_DOMAIN_SUFFIXES = [
  "attack",
  "damage",
  "damage-base",
  "damage-dice",
  "crit-range",
  "apply-effects",
  "damage-received",
  "damage-dealt",
  "effect-range",
  "attack-roll",
  "capture-roll",
  "apply-capture",
];

const RULE_CONFIG = {
  FlatModifier: {
    exact: [...CHECK_SELECTORS, "effect-range"],
    suffixes: ["attack", "damage", "damage-base", "damage-dice", "crit-range", "effect-range", "attack-roll", "capture-roll"],
    skills: true,
    allowReceived: false,
    allowCondition: false,
  },
  ApplyEffect: {
    exact: PIPELINE_SELECTORS,
    suffixes: ["apply-effects", "damage-received", "damage-dealt", "apply-capture"],
    skills: false,
    allowReceived: false,
    allowCondition: false,
  },
  EphemeralEffect: {
    exact: [...CHECK_SELECTORS, "apply-effects", "damage-received", "damage-dealt"],
    suffixes: ITEM_DOMAIN_SUFFIXES,
    skills: true,
    allowReceived: true,
    allowCondition: false,
  },
  Reminder: {
    exact: [...CHECK_SELECTORS, ...PIPELINE_SELECTORS, "gained"],
    suffixes: ITEM_DOMAIN_SUFFIXES,
    skills: true,
    allowReceived: false,
    allowCondition: true,
  },
  HealOnDamageDealt: {
    exact: ["damage-dealt"],
    suffixes: ["damage-dealt"],
    skills: false,
    allowReceived: false,
    allowCondition: false,
  },
  InstantChange: {
    exact: [...CHECK_SELECTORS, "apply-effects", "damage-dealt"],
    suffixes: ["attack", "damage", "damage-base", "damage-dice", "crit-range", "apply-effects", "damage-dealt", "attack-roll", "capture-roll"],
    skills: true,
    allowReceived: false,
    allowCondition: false,
  },
};

export function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function normalizeSelectorList(raw, { splitCommas = false } = {}) {
  if (Array.isArray(raw)) {
    return raw
      .map(s => (typeof s === "string" ? s : s?.value))
      .filter(s => typeof s === "string")
      .map(s => s.trim())
      .filter(Boolean);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    return splitCommas
      ? trimmed.split(",").map(s => s.trim()).filter(Boolean)
      : [trimmed];
  }
  return [];
}

export function resolveSelectorPlaceholders(selector, item) {
  const id = item?.id || WILDCARD_TOKEN;
  const slug = item?.slug || WILDCARD_TOKEN;

  return selector
    .trim()
    .replaceAll("{item|id}", id)
    .replaceAll("{item|slug}", slug)
    .replaceAll("{id}", id)
    .replaceAll("{slug}", slug)
    .replace(/\{[^}]+\}/g, WILDCARD_TOKEN);
}

export function expandReceived(exactSet, suffixes, allowReceived) {
  const allExact = new Set(exactSet);
  const allSuffixes = allowReceived
    ? [...new Set([...suffixes, ...suffixes.map(s => `${s}-received`)])]
    : suffixes;
  if (allowReceived) {
    for (const s of [...allExact]) {
      allExact.add(`${s}-received`);
    }
  }
  return { allExact, allSuffixes };
}

export function buildSuffixRegexes(suffixes) {
  return suffixes.map(suffix => new RegExp(`^${SLUG_SEGMENT}-${escapeRegex(suffix)}$`));
}

function getSkillKeys() {
  const keys = globalThis.CONFIG?.PTU?.data?.skills?.keys;
  return Array.isArray(keys) && keys.length > 0 ? keys : [];
}

function buildMatchers(config) {
  const baseExact = new Set(config.exact);
  if (config.skills) {
    for (const skill of getSkillKeys()) {
      baseExact.add(`skill-${skill}`);
      baseExact.add(`skill-${skill}-dice`);
    }
  }
  const { allExact, allSuffixes } = expandReceived(baseExact, config.suffixes, config.allowReceived);
  return {
    exactSet: allExact,
    allSuffixes,
    suffixRegexes: buildSuffixRegexes(allSuffixes),
  };
}

function matchesExactOrPattern(candidate, exactSet, suffixRegexes, { allowCondition = false, skillRegex = null } = {}) {
  if (exactSet.has(candidate)) return true;
  if (skillRegex?.test(candidate)) return true;
  if (allowCondition && /^condition:[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*$/.test(candidate)) {
    return true;
  }
  return suffixRegexes.some(re => re.test(candidate));
}

export function matchesWildcardPattern(
  resolved,
  exactSet,
  suffixRegexes,
  allSuffixes,
  { allowCondition = false, skillRegex = null } = {},
) {
  const regex = new RegExp(`^${resolved.split(WILDCARD_TOKEN).map(escapeRegex).join(".*")}$`);

  for (const s of exactSet) {
    if (regex.test(s)) return true;
  }
  if (allowCondition && regex.test("condition:sample")) return true;
  if (skillRegex && regex.test("skill-combat")) return true;

  const opts = { allowCondition, skillRegex };
  if (matchesExactOrPattern(resolved.replaceAll(WILDCARD_TOKEN, "sample"), exactSet, suffixRegexes, opts)) {
    return true;
  }
  for (const suffix of allSuffixes) {
    if (
      matchesExactOrPattern(resolved.replaceAll(WILDCARD_TOKEN, suffix), exactSet, suffixRegexes, opts)
      || matchesExactOrPattern(resolved.replaceAll(WILDCARD_TOKEN, `sample-${suffix}`), exactSet, suffixRegexes, opts)
    ) {
      return true;
    }
  }
  return false;
}

function evaluateSelector(selector, item, config, matchers) {
  const trimmed = selector.trim();
  if (!trimmed) return null;

  const resolved = resolveSelectorPlaceholders(trimmed, item);
  const opts = { allowCondition: config.allowCondition };
  const valid = resolved.includes(WILDCARD_TOKEN)
    ? matchesWildcardPattern(resolved, matchers.exactSet, matchers.suffixRegexes, matchers.allSuffixes, opts)
    : matchesExactOrPattern(resolved, matchers.exactSet, matchers.suffixRegexes, opts);

  return {
    selector: trimmed,
    resolved: resolved.replaceAll(WILDCARD_TOKEN, "*"),
    valid,
  };
}

/**
 * Validate a single selector string for a given rule element type.
 * @param {string} selector
 * @param {object} [options]
 * @param {PTUItem|null} [options.item]
 * @param {string} [options.ruleKey]
 * @param {string} [options.trigger]
 * @returns {{ selector: string, resolved: string, valid: boolean } | null}
 */
export function validateSelector(selector, { item = null, ruleKey = "", trigger = null } = {}) {
  if (typeof selector !== "string") return null;
  const trimmed = selector.trim();
  if (!trimmed) return null;

  const config = RULE_CONFIG[ruleKey];
  if (!config || (ruleKey === "InstantChange" && trigger !== "onRoll")) {
    return { selector: trimmed, resolved: trimmed, valid: true };
  }

  return evaluateSelector(trimmed, item, config, buildMatchers(config));
}

/**
 * Validate all selectors on a rule element and return entries that will never fire.
 * @param {object} rule
 * @param {PTUItem|null} item
 * @returns {Array<{ selector: string, resolved: string, valid: boolean }>}
 */
export function validateRuleSelectors(rule, item = null) {
  if (!rule) return [];
  const ruleKey = String(rule.key ?? "");
  const config = RULE_CONFIG[ruleKey];
  if (!config) return [];
  if (ruleKey === "InstantChange" && rule.trigger !== "onRoll") return [];

  const list = normalizeSelectorList(rule.selectors, { splitCommas: ruleKey === "InstantChange" });
  if (list.length === 0) return [];

  const matchers = buildMatchers(config);
  const warnings = [];
  for (const s of list) {
    const result = evaluateSelector(s, item, config, matchers);
    if (result && !result.valid) {
      warnings.push(result);
    }
  }
  return warnings;
}
