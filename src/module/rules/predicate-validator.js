import { StatementValidator } from "../system/predication.js";
import {
  WILDCARD_TOKEN,
  buildSuffixRegexes,
  expandReceived,
  matchesWildcardPattern,
  normalizeSelectorList,
  resolveSelectorPlaceholders,
} from "./selector-validator.js";

const VALID_INJECTION_KEYS = new Set(["actor", "item", "trainer", "rule", "target"]);
const VALID_ATTACK_OUTCOMES = new Set(["hit", "miss", "crit-hit", "crit-miss"]);
const SKILL_SELECTOR_REGEX = /^skill-[a-zA-Z0-9-]+(?:-dice)?$/;

const DAMAGE_EXACT_SELECTORS = new Set([
  "all",
  "damage",
  "damage-roll",
  "damage-base",
  "damage-dice",
  "struggle-damage",
]);
const DAMAGE_SUFFIXES = ["damage", "damage-base", "damage-dice"];

const ATTACK_EXACT_SELECTORS = new Set([
  "all",
  "attack",
  "attack-roll",
  "struggle-attack",
  "pokeball-throw",
  "crit-range",
]);
const ATTACK_SUFFIXES = ["attack", "attack-roll", "crit-range"];

const MOVE_CONTEXT_EXACT_SELECTORS = new Set([
  ...ATTACK_EXACT_SELECTORS,
  ...DAMAGE_EXACT_SELECTORS,
  "apply-effects",
  "damage-received",
  "damage-dealt",
  "effect-range",
  "evasion",
  "faint",
]);
const MOVE_CONTEXT_SUFFIXES = [
  ...ATTACK_SUFFIXES,
  ...DAMAGE_SUFFIXES,
  "apply-effects",
  "damage-received",
  "damage-dealt",
  "effect-range",
];

const SKILL_EXACT_SELECTORS = new Set([
  "all",
  "check",
  "skill-check",
  "skill-check-dice",
]);

const SELF_ONLY_EXACT_SELECTORS = new Set([
  "turn-start",
  "turn-end",
  "combat-start",
  "initiative",
  "skill-check",
  "skill-check-dice",
  "hypermode",
  "paralyzed",
  "gained",
]);

const SELECTOR_RULE_KEYS = new Set([
  "FlatModifier",
  "ApplyEffect",
  "EphemeralEffect",
  "Reminder",
  "HealOnDamageDealt",
  "InstantChange",
]);

const MOVE_ONLY_PREFIXES = [
  "move:type:",
  "move:category:",
  "move:frequency:",
  "move:range:",
  "move:damage-base:",
  "move:ac:",
  "move:target:",
];
const MOVE_ONLY_EXACT = new Set([
  "move:super-effective",
  "move:not-very-effective",
]);

const DAMAGE_IWR_PREFIXES = [
  "damage:type:",
  "damage:category:",
  "damage:component:",
];

function getEffectiveSelectors(rule) {
  if (!rule) return [];
  const key = String(rule.key ?? "");
  if (key === "RollOption") {
    const domain = typeof rule.domain === "string" && rule.domain.trim() ? rule.domain.trim() : "all";
    return [domain];
  }
  return normalizeSelectorList(rule.selectors, { splitCommas: key === "InstantChange" });
}

function selectorMatchesAny(selectors, item, exactSet, suffixes, { allowReceived = false, allowSkill = false } = {}) {
  const { allExact, allSuffixes } = expandReceived(exactSet, suffixes, allowReceived);
  const suffixRegexes = buildSuffixRegexes(allSuffixes);
  const skillRegex = allowSkill ? SKILL_SELECTOR_REGEX : null;

  for (const raw of selectors) {
    const resolved = resolveSelectorPlaceholders(raw, item);
    if (!resolved) continue;

    if (resolved.includes(WILDCARD_TOKEN)) {
      if (matchesWildcardPattern(resolved, allExact, suffixRegexes, allSuffixes, { skillRegex })) {
        return true;
      }
      continue;
    }

    if (allExact.has(resolved)) return true;
    if (skillRegex?.test(resolved)) return true;
    if (suffixRegexes.some(re => re.test(resolved))) return true;
  }
  return false;
}

function isSelfOnlySelector(raw, item) {
  const resolved = resolveSelectorPlaceholders(raw, item);
  return SELF_ONLY_EXACT_SELECTORS.has(resolved) || SKILL_SELECTOR_REGEX.test(resolved);
}

function supportsAttackOutcome(ruleKey, trigger, selectors, item) {
  if (selectors.length === 0) return false;
  switch (ruleKey) {
    case "ApplyEffect":
      return selectorMatchesAny(selectors, item, new Set(["apply-effects", "damage-received", "damage-dealt", "faint"]), ["apply-effects", "damage-received", "damage-dealt"]);
    case "FlatModifier":
      return selectorMatchesAny(selectors, item, DAMAGE_EXACT_SELECTORS, DAMAGE_SUFFIXES);
    case "EphemeralEffect":
      return selectorMatchesAny(selectors, item, new Set(["apply-effects"]), ["apply-effects"], { allowReceived: true });
    case "Reminder":
      return selectorMatchesAny(
        selectors,
        item,
        new Set([...ATTACK_EXACT_SELECTORS, ...DAMAGE_EXACT_SELECTORS, "apply-effects", "damage-received", "damage-dealt"]),
        [...ATTACK_SUFFIXES, ...DAMAGE_SUFFIXES, "apply-effects", "damage-received", "damage-dealt"],
      );
    case "HealOnDamageDealt":
      return selectorMatchesAny(selectors, item, new Set(["damage-dealt"]), ["damage-dealt"]);
    case "InstantChange":
      if (trigger !== "onRoll") return false;
      return selectorMatchesAny(
        selectors,
        item,
        new Set([...DAMAGE_EXACT_SELECTORS, "apply-effects", "damage-dealt"]),
        [...DAMAGE_SUFFIXES, "apply-effects", "damage-dealt"],
      );
    default:
      return false;
  }
}

function supportsDamageBase(ruleKey, trigger, selectors, item) {
  if (selectors.length === 0) return false;
  if (ruleKey === "InstantChange" && trigger !== "onRoll") return false;
  if (ruleKey === "FlatModifier" || ruleKey === "EphemeralEffect" || ruleKey === "InstantChange") {
    return selectorMatchesAny(selectors, item, DAMAGE_EXACT_SELECTORS, DAMAGE_SUFFIXES, { allowReceived: ruleKey === "EphemeralEffect" });
  }
  if (ruleKey === "Reminder") {
    return selectorMatchesAny(
      selectors,
      item,
      new Set([...DAMAGE_EXACT_SELECTORS, "damage-received", "damage-dealt"]),
      [...DAMAGE_SUFFIXES, "damage-received", "damage-dealt"],
    );
  }
  return false;
}

function supportsSkillOptions(ruleKey, trigger, selectors, item) {
  if (selectors.length === 0) return false;
  if (ruleKey === "InstantChange" && trigger !== "onRoll") return false;
  if (ruleKey === "RollOption") {
    return selectorMatchesAny(selectors, item, SKILL_EXACT_SELECTORS, [], { allowSkill: true });
  }
  if (ruleKey === "FlatModifier" || ruleKey === "EphemeralEffect" || ruleKey === "Reminder" || ruleKey === "InstantChange") {
    return selectorMatchesAny(selectors, item, SKILL_EXACT_SELECTORS, [], { allowReceived: ruleKey === "EphemeralEffect", allowSkill: true });
  }
  return false;
}

function supportsMoveOptions(ruleKey, trigger, selectors, item) {
  if (item?.type === "move") return true;
  if (selectors.length === 0) return false;
  if (ruleKey === "InstantChange" && trigger !== "onRoll") return false;
  if (ruleKey === "RollOption") {
    return selectorMatchesAny(selectors, item, MOVE_CONTEXT_EXACT_SELECTORS, MOVE_CONTEXT_SUFFIXES);
  }
  if (SELECTOR_RULE_KEYS.has(ruleKey)) {
    return selectorMatchesAny(
      selectors,
      item,
      MOVE_CONTEXT_EXACT_SELECTORS,
      MOVE_CONTEXT_SUFFIXES,
      { allowReceived: ruleKey === "EphemeralEffect" },
    );
  }
  return false;
}

function supportsTargetOrOrigin(ruleKey, trigger, selectors, item) {
  if (ruleKey === "InstantChange" && trigger !== "onRoll") return false;
  if (!SELECTOR_RULE_KEYS.has(ruleKey) && ruleKey !== "RollOption") return false;
  if (selectors.length === 0) return false;
  return selectors.some(s => !isSelfOnlySelector(s, item));
}

function supportsDamageIWR(ruleKey, trigger, selectors, item) {
  if (item?.type === "condition" || item?.type === "effect") return true;
  if (ruleKey === "Effectiveness") return true;
  if (ruleKey === "InstantChange" && trigger !== "onRoll") return false;
  if (selectors.length === 0) return false;
  if (SELECTOR_RULE_KEYS.has(ruleKey)) {
    return selectorMatchesAny(
      selectors,
      item,
      new Set([...DAMAGE_EXACT_SELECTORS, "damage-received", "damage-dealt"]),
      [...DAMAGE_SUFFIXES, "damage-received", "damage-dealt"],
      { allowReceived: ruleKey === "EphemeralEffect" },
    );
  }
  return false;
}

function checkInjections(raw, item, warnings) {
  let hasUnknown = false;
  const regex = /\{([^{}]+)\}/g;
  for (const match of raw.matchAll(regex)) {
    const body = match[1];
    const pipeIdx = body.indexOf("|");
    if (pipeIdx === -1) {
      warnings.push({ atom: raw, reason: `Malformed placeholder "${match[0]}" (expected {actor|...}, {item|...}, {trainer|...}, {rule|...}, or {target|...})` });
      hasUnknown = true;
      continue;
    }
    const key = body.slice(0, pipeIdx);
    if (!VALID_INJECTION_KEYS.has(key)) {
      warnings.push({ atom: raw, reason: `Unknown placeholder source "${key}" in "${match[0]}"` });
      hasUnknown = true;
    }
  }
  if (hasUnknown) return null;

  return raw.replace(regex, (_match, body) => {
    const pipeIdx = body.indexOf("|");
    const key = body.slice(0, pipeIdx);
    const prop = body.slice(pipeIdx + 1);
    if (key === "item" && item && !prop.startsWith("flags.ptu.rulesSelections.")) {
      if (prop === "id" && !item.id) return WILDCARD_TOKEN;
      if (prop === "slug" && item.slug) return String(item.slug);
      const val = foundry.utils.getProperty(item, prop);
      if (val !== undefined && val !== null) return String(val);
    }
    return WILDCARD_TOKEN;
  });
}

function checkAtom(raw, context, warnings, { negated = false, isPrefix = false } = {}) {
  if (typeof raw !== "string") return;
  const trimmed = raw.trim();
  if (!trimmed) {
    warnings.push({ atom: String(raw), reason: "Empty predicate statement" });
    return;
  }

  const resolved = checkInjections(trimmed, context.item, warnings);
  if (resolved === null) return;

  // Skip context checks for pure wildcards or numeric strings used in binary ops.
  if (resolved === WILDCARD_TOKEN || (isPrefix && !Number.isNaN(Number(resolved)))) return;

  const { ruleKey, trigger, selectors, item } = context;

  if (resolved.startsWith("attack:outcome:")) {
    const outcome = resolved.slice("attack:outcome:".length);
    if (outcome !== WILDCARD_TOKEN && !outcome.includes(WILDCARD_TOKEN) && !VALID_ATTACK_OUTCOMES.has(outcome)) {
      warnings.push({ atom: trimmed, reason: `Unknown attack outcome "${outcome}" (expected hit, miss, crit-hit, or crit-miss)` });
      return;
    }
    if (!negated && !supportsAttackOutcome(ruleKey, trigger, selectors, item)) {
      warnings.push({ atom: trimmed, reason: "attack:outcome:* is not available for this rule/selector" });
    }
    return;
  }

  // Negated checks against absent options evaluate to true, so skip availability warnings.
  if (negated) return;

  if (resolved === "attack:outcome" && isPrefix) {
    if (!supportsAttackOutcome(ruleKey, trigger, selectors, item)) {
      warnings.push({ atom: trimmed, reason: "attack:outcome:* is not available for this rule/selector" });
    }
    return;
  }

  if (resolved.startsWith("damage-base:") || (isPrefix && resolved === "damage-base")) {
    if (!supportsDamageBase(ruleKey, trigger, selectors, item)) {
      warnings.push({ atom: trimmed, reason: "damage-base:* is only available on damage selectors" });
    }
    return;
  }

  if (resolved.startsWith("skill:") || (isPrefix && resolved === "skill")) {
    if (!supportsSkillOptions(ruleKey, trigger, selectors, item)) {
      warnings.push({ atom: trimmed, reason: "skill:* is only available on skill check selectors" });
    }
    return;
  }

  if (MOVE_ONLY_EXACT.has(resolved) || MOVE_ONLY_PREFIXES.some(p => resolved.startsWith(p) || (isPrefix && p === `${resolved}:`))) {
    if (!supportsMoveOptions(ruleKey, trigger, selectors, item)) {
      warnings.push({ atom: trimmed, reason: "Move roll options are not available for this rule/selector" });
    }
    return;
  }

  for (const prefix of ["target", "origin"]) {
    if (resolved === prefix || resolved.startsWith(`${prefix}:`)) {
      if (!supportsTargetOrOrigin(ruleKey, trigger, selectors, item)) {
        warnings.push({ atom: trimmed, reason: `${prefix}:* is not available for this rule/selector` });
      }
      return;
    }
  }

  if (DAMAGE_IWR_PREFIXES.some(p => resolved.startsWith(p))) {
    if (!supportsDamageIWR(ruleKey, trigger, selectors, item)) {
      warnings.push({ atom: trimmed, reason: "damage:* is only available on Effectiveness or damage selectors" });
    }
  }
}

function walkStatement(statement, context, warnings, negated = false) {
  if (!StatementValidator.isStatement(statement)) {
    warnings.push({ atom: JSON.stringify(statement), reason: "Invalid predicate statement syntax" });
    return;
  }

  if (typeof statement === "string") {
    checkAtom(statement, context, warnings, { negated });
    return;
  }

  if ("and" in statement) {
    for (const s of statement.and) walkStatement(s, context, warnings, negated);
    return;
  }
  if ("or" in statement) {
    for (const s of statement.or) walkStatement(s, context, warnings, negated);
    return;
  }
  if ("nor" in statement) {
    for (const s of statement.nor) walkStatement(s, context, warnings, !negated);
    return;
  }
  if ("nand" in statement) {
    for (const s of statement.nand) walkStatement(s, context, warnings, !negated);
    return;
  }
  if ("not" in statement) {
    walkStatement(statement.not, context, warnings, !negated);
    return;
  }
  if ("if" in statement) {
    // !(A -> B) is equivalent to A && !B, so `if` is always positive.
    walkStatement(statement.if, context, warnings, false);
    walkStatement(statement.then, context, warnings, negated);
    return;
  }

  const [[op, [left, right]]] = Object.entries(statement);
  if (op === "eq") {
    if (typeof left === "string" && typeof right === "string" && (left.includes("{") || right.includes("{"))) {
      checkAtom(left, context, warnings, { negated, isPrefix: true });
      checkAtom(right, context, warnings, { negated, isPrefix: true });
      return;
    }
    checkAtom(`${left}:${right}`, context, warnings, { negated });
    return;
  }
  checkAtom(String(left), context, warnings, { negated, isPrefix: true });
  if (typeof right === "string") {
    checkAtom(right, context, warnings, { negated, isPrefix: true });
  }
}

/**
 * Validate a predicate value for a given rule element context.
 * @param {Array|object|null|undefined} predicate
 * @param {object} [options]
 * @param {PTUItem|null} [options.item]
 * @param {string} [options.ruleKey]
 * @param {string[]} [options.selectors]
 * @param {string|null} [options.trigger]
 * @returns {Array<{ atom: string, reason: string }>}
 */
export function validatePredicate(
  predicate,
  { item = null, ruleKey = "", selectors = [], trigger = null } = {},
) {
  if (predicate === undefined || predicate === null) return [];

  if (!Array.isArray(predicate)) {
    if (typeof predicate === "object" && StatementValidator.isCompound(predicate)) {
      const warnings = [];
      walkStatement(predicate, { item, ruleKey, selectors, trigger }, warnings, false);
      return warnings;
    }
    return [{ atom: JSON.stringify(predicate), reason: "Predicate must be an array of statements" }];
  }

  if (predicate.length === 0) return [];

  const warnings = [];
  const context = { item, ruleKey, selectors, trigger };
  for (const statement of predicate) {
    walkStatement(statement, context, warnings, false);
  }
  return warnings;
}

/**
 * Validate a rule element's predicate field (defaults to "predicate").
 * @param {object} rule
 * @param {PTUItem|null} item
 * @param {string} [field]
 * @returns {Array<{ atom: string, reason: string }>}
 */
export function validateRulePredicate(rule, item = null, field = "predicate") {
  if (!rule) return [];
  const predicate = foundry.utils.getProperty(rule, field);
  return validatePredicate(predicate, {
    item,
    ruleKey: String(rule.key ?? ""),
    selectors: getEffectiveSelectors(rule),
    trigger: rule.trigger ?? null,
  });
}

export { getEffectiveSelectors };
