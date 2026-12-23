/**
 * Helpers for the Double Strike move keyword.
 *
 * Rules: Make two Attack Rolls. If one hits, the Move deals damage as indicated by its Damage Base;
 * if both hit, the Damage Base is doubled. Each hit may Critically Hit separately; Critical Hit damage
 * adds the (non-doubled) Damage Base dice & modifier once per Critical Hit.
 *
 * Damage messages for Double Strike moves contain five rolls, in this order:
 *   0 - one hit                (normal DB)
 *   1 - one hit, crit          (normal DB + 1x DB crit bonus)
 *   2 - two hits               (doubled DB)
 *   3 - two hits, one crit     (doubled DB + 1x DB crit bonus)
 *   4 - two hits, two crits    (doubled DB + 2x DB crit bonus)
 */

const HIT_OUTCOMES = new Set(["hit", "crit-hit", "blocked-crit"]);

function isHitOutcome(outcome) {
  return HIT_OUTCOMES.has(outcome);
}

/**
 * Combines the outcome of every strike into a single summary outcome,
 * used for backwards compatibility with everything that expects a single outcome per target.
 * @param {string[]} strikes
 * @returns {string|null}
 */
function combineStrikeOutcomes(strikes) {
  if (!Array.isArray(strikes) || strikes.length === 0) return null;
  if (strikes.includes("crit-hit")) return "crit-hit";
  if (strikes.includes("blocked-crit")) return "blocked-crit";
  if (strikes.includes("hit")) return "hit";
  if (strikes.every(s => s === "crit-miss")) return "crit-miss";
  return "miss";
}

/**
 * @param {string[]|null} strikes Per-strike outcomes
 * @param {string|null} outcome Fallback summary outcome if no per-strike outcomes are known
 * @returns {{hits: number, crits: number}}
 */
function summarizeStrikes(strikes, outcome = null) {
  if (!Array.isArray(strikes) || strikes.length === 0) {
    return {
      hits: isHitOutcome(outcome) ? 1 : 0,
      crits: outcome === "crit-hit" ? 1 : 0
    };
  }
  return {
    hits: strikes.filter(isHitOutcome).length,
    crits: strikes.filter(s => s === "crit-hit").length
  };
}

/**
 * @param {{hits: number, crits: number}} summary
 * @returns {number} The index of the damage roll to use for a Double Strike damage message
 */
function doubleStrikeRollIndex({ hits, crits }) {
  if (hits >= 2) return 2 + Math.min(Math.max(crits, 0), 2);
  return crits > 0 ? 1 : 0;
}

/**
 * @param {{hits: number, crits: number}} summary
 * @returns {number} The index of the damage roll to use for a Triple Strike damage message
 */
function tripleStrikeRollIndex({ hits, crits }) {
  if (hits >= 3) return 5 + Math.min(Math.max(crits, 0), 3);
  return doubleStrikeRollIndex({ hits, crits });
}

/** Hits & crits represented by each of the five Double Strike damage rolls. */
const DOUBLE_STRIKE_VARIANTS = [
  { index: 0, hits: 1, crits: 0 },
  { index: 1, hits: 1, crits: 1 },
  { index: 2, hits: 2, crits: 0 },
  { index: 3, hits: 2, crits: 1 },
  { index: 4, hits: 2, crits: 2 },
];

/** Hits & crits represented by each of the nine Triple Strike damage rolls. */
const TRIPLE_STRIKE_VARIANTS = [
  ...DOUBLE_STRIKE_VARIANTS,
  { index: 5, hits: 3, crits: 0 },
  { index: 6, hits: 3, crits: 1 },
  { index: 7, hits: 3, crits: 2 },
  { index: 8, hits: 3, crits: 3 },
];

export {
  isHitOutcome,
  combineStrikeOutcomes,
  summarizeStrikes,
  doubleStrikeRollIndex,
  tripleStrikeRollIndex,
  DOUBLE_STRIKE_VARIANTS,
  TRIPLE_STRIKE_VARIANTS,
}
