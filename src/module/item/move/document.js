import { sluggify, uuidToKey } from '../../../util/misc.js';
import { PTUItem } from '../index.js';
import { PTUAttackCheck } from '../../system/check/attack.js';
import { PTUDamageCheck } from '../../system/check/damage.js';
import { resolveDbFormula } from '../../../util/value-resolver.js';
import { RuleElements } from "../../rules/index.js";
class PTUMove extends PTUItem {
  get rollable() {
    if (this.hasActivities) {
      return this.visibleActivities.some(a => a.type === "attack" || a.type === "statusAttack");
    }
    return !(isNaN(Number(this.system.ac ?? undefined)) && !this.isDamaging);
  }

  get usable() {
    if (!this.actor) return false;
    if (this.hasActivities) return this.visibleActivities.length > 0;
    return !this.rollable && this.system.frequency?.type !== "static";
  }

  get showInTokenPanel() {
    return this.flags.ptu?.showInTokenPanel ?? true;
  }

  /** @override */
  get rollOptions() {
    const options = super.rollOptions;
    if(this.isDamaging && this.damageBase.isStab) {
      options.all['move:is-stab'] = true;
      options.item['move:is-stab'] = true;
    }
    if (this.isDamaging && !this.damageBase.isFormula && this.damageBase.isStab && !!options.all[`move:damage-base:${this.damageBase.preStab}`]) {
      delete this.flags.ptu.rollOptions.all[`move:damage-base:${this.damageBase.preStab}`];
      delete this.flags.ptu.rollOptions.item[`move:damage-base:${this.damageBase.preStab}`];

      this.flags.ptu.rollOptions.all[`move:damage-base:${this.damageBase.postStab}`] = true;
      this.flags.ptu.rollOptions.item[`move:damage-base:${this.damageBase.postStab}`] = true;

      options.all[`move:damage-base:${this.damageBase.postStab}`] = true;
      options.item[`move:damage-base:${this.damageBase.postStab}`] = true;
    }
    for(const keyword of this.system.keywords) {
      options.all[`move:${sluggify(keyword)}`] = true;
      options.item[`move:${sluggify(keyword)}`] = true;
    }
    return options;
  }

  /** @override */
  get realId() {
    return this.system.isStruggle
      ? `struggle-${this.system.type.toLocaleLowerCase(game.i18n.lang)}-${this.system.category.toLocaleLowerCase(game.i18n.lang)}${this.system.isRangedStruggle ? "-ranged" : ""}`
      : super.realId;
  }

  get isDamaging() {
    const raw = String(this.system.damageBase ?? "").trim();
    if (!raw) return false;
    if (raw === "--") return false;
    if (!isNaN(Number(raw))) return true;
    // non-numeric and non-arithmetic without a {{...}} token = not a valid formula
    if ((/[^0-9 +\-*/()]/i).test(raw) && !/\{\{.*\}\}/.test(raw)) return false;
    return true;
  }

  get isTenStrike() {
    return (!!this.rollOptions.item["move:range:ten-strike"]) || (!!this.rollOptions.item["move:ten-strike"]);
  }

  get isFiveStrike() {
    return (!!this.rollOptions.item["move:range:five-strike"]) || (!!this.rollOptions.item["move:five-strike"]);
  }

  get isDoubleStrike() {
    return (!!this.rollOptions.item["move:range:double-strike"]) || (!!this.rollOptions.item["move:double-strike"]);
  }

  get isTripleStrike() {
    return (!!this.rollOptions.item["move:range:triple-strike"]) || (!!this.rollOptions.item["move:triple-strike"]);
  }

  /**
     * Numeric DB value suitable for UI display; formula resolved with no target (using fallback defaults), STAB applied.
     * Returns null if undamaging or formula is unresolvable.
     * @returns {number|null}
     */
  get dbPreviewNumber() {
    const db = this.damageBase;
    if (!db) return null;
    if (!db.isFormula) return db.postStab;
    const resolved = resolveDbFormula(db.formula, {});
    if (resolved === null) return null;
    return resolved + (db.isStab ? 2 : 0);
  }

  get acDisplay() {
    return this.system.ac > 0 ? this.system.ac : null;
  }

  get dbDisplay() {
    const db = this.damageBase;
    if (!db) return null;
    if (!db.isFormula) return db.postStab;
    const preview = this.dbPreviewNumber;
    return preview !== null ? `${preview}*` : "?*";
  }

  get damageBase() {
    if (!this.isDamaging) return null;
    const raw = String(this.system.damageBase).trim();
    if (isNaN(Number(raw))) {
      // Formula DB: preStab/postStab are resolved at roll time
      return {
        preStab: null,
        postStab: null,
        isStab: !this.system.isStruggle && !!this.actor?.types.includes(this.system.type),
        isFormula: true,
        formula: raw,
      };
    }
    const result = {
      preStab: Number(this.system.damageBase),
      postStab: 0,
      isStab: false,
      isFormula: false,
    }
    result.postStab = result.preStab + (!this.system.isStruggle && this.actor?.types.includes(this.system.type) ? 2 : 0);
    result.isStab = result.preStab !== result.postStab;
    return result;
  }

  get learnedFrom() {
    if (this.flags?.ptu?.learnedFrom !== undefined) return this.flags.ptu.learnedFrom;
    if (this.system.isStruggle) return null;
    if (this.actor === null) return null;
    const species = this.actor?.species;
    if (!species) return null;
    // check if this move is granted by something
    if (this.grantedBy !== null) return "grant";
    // check if this move is a level-up move
    if (species.system?.moves?.level?.some(move => move.slug == this.slug)) return "level";
    // check if this move is an egg move
    if (species.system?.moves?.egg?.some(move => move.slug == this.slug)) return "egg";
    // check if this move is on the TM list
    if (species.system?.moves?.machine?.some(move => move.slug == this.slug)) return "tm";
    // check if this move is a tutor move
    if (species.system?.moves?.tutor?.some(move => move.slug == this.slug)) return "tutor";
    return "unknown";
  }

  /**
     * The selector array used by the check system to locate modifiers for this move.
     * Mirrors the logic formerly in PTUActor#prepareAttack().
     */
  get selectors() {
    const selectors = [
      `${this.id}-attack`,
      `${this.slug}-attack`,
      `${this.system.category.toLocaleLowerCase(game.i18n.lang)}-attack`,
      `${this.system.type.toLocaleLowerCase(game.i18n.lang)}-attack`,
      `${this.system.frequency?.type ?? "at-will"}-attack`,
      "attack-roll",
      "attack",
      "all"
    ];
    if (this.system.isStruggle) selectors.push("struggle-attack");

    const rangeType = (() => {
      const range = this.system.range;
      if (range?.includes("Melee")) return "melee";
      if (range?.includes("Self")) return "self";
      return "ranged";
    })();
    if (rangeType) selectors.push(`${rangeType}-attack`);

    return selectors;
  }

  /**
     * @deprecated Access the move item directly instead of going through a wrapper's `.item`.
     * @returns {PTUMove} this
     */
  get item() {
    foundry.utils.logCompatibilityWarning(
      "PTUMove#item is deprecated. The collection now contains PTUMove items directly; use the move itself.",
      { since: "2.0", until: "3.0", stack: false }
    );
    return this;
  }

  /**
     * @deprecated Use move.name directly.
     * @returns {string}
     */
  get label() {
    foundry.utils.logCompatibilityWarning(
      "PTUMove#label is deprecated. Use move.name instead.",
      { since: "2.0", until: "3.0", stack: false }
    );
    return this.name;
  }

  /**
     * Roll an accuracy check for this move, running the full PTUAttackCheck pipeline.
     * @param {object} [params={}]
     * @param {Event}   [params.event]
     * @param {any[]}   [params.targets]
     * @param {any}     [params.token]
     * @param {Function} [params.callback]
     * @returns {Promise<AttackRoll|null>}
     */
  async roll(params = {}) {
    const actor = this.actor;
    if (!actor) return null;

    const activity = params.activity
      ?? this.system.activities?.find(a => a.type === "attack" || a.type === "statusAttack")
      ?? null;
    if (activity) return await activity.roll(params);

    const attackRollOptions = this.getRollOptions("attack");
    const rollOptions = [...actor.getRollOptions(this.selectors), ...attackRollOptions];

    const check = new PTUAttackCheck({
      source: {
        actor,
        item: this,
        token: params.token ?? null,
        options: rollOptions
      },
      targets: params.targets ?? [...game.user.targets],
      selectors: this.selectors,
      event: params.event,
    });

    return await check.executeAttack(params.callback ?? null, null);
  }

  async damage(params = {}) {
    const actor = this.actor;
    if (!actor) return null;

    const activity = params.activity
      ?? this.system.activities?.getByType?.("attack")?.[0]
      ?? null;
    if (activity) return await activity.rollDamage(params);

    const domains = this.selectors.map(s =>
      s === "attack" ? "damage" : s.replace(/-attack$/, "-damage").replace(/^attack-roll$/, "damage-roll")
    );
    const accuracyRollResult = params.rollResult;

    const preTargets = params.targets?.length > 0 ? params.targets : [...game.user.targets];
    const targets = [];
    let outcomes = {};
    let strikeOutcomes = {};
    if (preTargets.length > 0 && !(preTargets[0] instanceof Actor)) {
      for (const target of preTargets) {
        if (!target.token?.object) continue;
        targets.push(target.token.object);
        const key = uuidToKey(target.token.uuid);
        outcomes[key] = target.outcome;
        if (Array.isArray(target.strikes)) strikeOutcomes[key] = [...target.strikes];
      }
      if (targets.length === 0) {
        targets.push(...game.user.targets);
        outcomes = null;
        strikeOutcomes = null;
      }
    }

    const check = new PTUDamageCheck({
      source: {
        actor,
        item: this,
        token: params.token ?? null,
        options: params.options ?? []
      },
      targets,
      outcomes,
      strikeOutcomes,
      selectors: domains,
      event: params.event,
      accuracyRollResult
    });

    return await check.executeDamage(params.callback ?? null, null);
  }

  /** @override */
  prepareBaseData() {
    super.prepareBaseData();

    const rollOptions = {
      all: {
        [`move:type:${sluggify(this.system.type)}`]: true,
        [`move:category:${sluggify(this.system.category)}`]: true,
        [`move:frequency:${this.system.frequency?.type ?? "at-will"}`]: true,
      },
    }

    const ranges = this.system.range?.split(",").map(r => r.trim()) ?? [];
    for (const range of ranges) {
      rollOptions.all[`move:range:${sluggify(range)}`] = true;
    }

    if (this.isDamaging && !this.damageBase.isFormula) {
      rollOptions.all[`move:damage-base:${this.damageBase.postStab}`] = true;
      rollOptions.all[`move:damage-base:pre-stab:${this.damageBase.preStab}`] = true;
    }
    if (!isNaN(Number(this.system.ac))) rollOptions.all[`move:ac:${this.system.ac}`] = true;
    rollOptions.item = rollOptions.all;

    this.flags.ptu = foundry.utils.mergeObject(this.flags.ptu, {rollOptions});
    this.flags.ptu.rollOptions.attack = Object.keys(this.flags.ptu.rollOptions.all).reduce((obj, key) => {
      obj[key.replace("move:", "attack:").replace("item:", "attack:")] = true;
      return obj;
    }, {});
  }

  /** @override */
  getRollOptionsWithTarget(target, _domains = [], activity = null) {
    if (!target) return [];
    const toReturn = new Set();
    const moveType = activity?.effectiveType ?? this.system.type;
    const effectiveness = target?.iwr?.all?.[sluggify(moveType)] ?? 1;
    if (effectiveness > 1) {
      toReturn.add("move:super-effective");
    } else if (effectiveness < 1) {
      toReturn.add("move:not-very-effective");
    }
    return Array.from(new Set(toReturn)).sort();
  }

  /** @override */
  prepareRuleElements(options={}) {
    if (!this.actor) throw new Error("PTU | Item must have an actor to prepare rule elements");
    if (!this.actor.canHostRuleElements) return (this.rules = []);
    super.prepareRuleElements(options);
        
    // add an Apply Effect for this move if it has a reference effect and no other rules
    // This is to support legacy items that don't have the apply effects set up for them
    // and instead relied on the use() auto-applying the reference effect
    // TODO: replace this with a migration script and remove the referenceEffect field
    if (this.system.frequency?.type !== "static" && this.referenceEffect && (this.system.rules?.length ?? 0) === 0) {
      try {
        const { ApplyEffect } = RuleElements.builtin;
        const affects = this.range.includes("Self") ? "origin" : "target";
        this.rules.push(new ApplyEffect({
          key: "ApplyEffect",
          ignored: false,
          predicate: [],
          uuid: this.referenceEffect,
          affects,
          selectors: [`${this.id}-apply-effects`],
        }, this, { ...options, sourceIndex: -1 }));
      } catch (error) {
        console.error("Failed to prepare ApplyEffect rule element:", error);
      }
    }
    return this.rules;
  }
}

export { PTUMove }