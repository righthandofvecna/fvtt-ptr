import { sluggify, uuidToKey } from "../../../util/misc.js";
import { PTUModifier, StatisticModifier as _StatisticModifier } from "../../actor/modifiers.js";
import { DamageRoll } from "../damage/roll.js";
import { PTUDiceCheck, eventToRollParams } from "./check.js";
import { extractModifiers } from "../../rules/helpers.js";
import { buildItemDomains, buildOutcomeOptions } from "../../rules/pipeline.js";
import { CheckDialog } from "./dialogs/dialog.js";
import { resolveDbFormula } from "../../../util/value-resolver.js";
import {
  DOUBLE_STRIKE_VARIANTS,
  TRIPLE_STRIKE_VARIANTS,
  doubleStrikeRollIndex,
  tripleStrikeRollIndex,
  summarizeStrikes,
} from "../damage/double-strike.js";

function calculateDamageBase(modifiers) {
  return Math.max(
    Object.values(modifiers.reduce((a, b) => {
      if (!b.ignored && !(b.slug in a)) a[b.slug] = b.modifier;
      return a;
    }, {})).reduce((a, b) => a + b, 0),
    1
  );
}

class PTUDamageCheck extends PTUDiceCheck {

  constructor({ source, targets, selectors, event, outcomes, strikeOutcomes, accuracyRollResult }) {
    super({ source, targets, selectors, event });

    this.outcomes = outcomes;
    /** Per-strike outcomes keyed by dash-escaped token UUID, for multi-strike moves (f.e. Double Strike) */
    this.strikeOutcomes = strikeOutcomes ?? null;
    this.accuracyRollResult = accuracyRollResult;
  }

  get isSelfAttack() {
    return this._isSelfAttack ??= this.selectors.includes("self-damage");
  }
  get isRangedAttack() {
    return this._isRangedAttack ??= this.selectors.includes("ranged-damage");
  }

  get isTenStrike() {
    return this.item?.isTenStrike ?? false;
  }

  get isFiveStrike() {
    return (this.item?.isFiveStrike ?? false) && !this.isTenStrike;
  }

  get isTripleStrike() {
    return (this.item?.isTripleStrike ?? false) && !this.isTenStrike && !this.isFiveStrike;
  }

  get isDoubleStrike() {
    return (this.item?.isDoubleStrike ?? false) && !this.isTenStrike && !this.isFiveStrike && !this.isTripleStrike;
  }

  get isMultiStrike() {
    return this.isDoubleStrike || this.isTripleStrike;
  }

  /**
     * Determines which of the Double/Triple Strike damage rolls are relevant to the current targets.
     * @returns {Set<number>}
     */
  _getUsedDoubleStrikeVariants() {
    const used = new Set();
    if (!this.outcomes || this.contexts.length === 0) return new Set(this.isTripleStrike ? [0, 2, 5] : [0, 2]);

    for (const context of this.contexts) {
      const tokenKey = uuidToKey(context.token?.uuid);
      if (!tokenKey) continue;
      const summary = summarizeStrikes(this.strikeOutcomes?.[tokenKey], this.outcomes[tokenKey]);
      if (summary.hits > 0) {
        used.add(this.isTripleStrike ? tripleStrikeRollIndex(summary) : doubleStrikeRollIndex(summary));
      }
    }
    if (used.size === 0) used.add(0);
    return used;
  }

  /**
     * @type {PTUMove}
     */
  get item() {
    return this._source.item;
  }

  get rollCls() {
    return DamageRoll;
  }

  /* ----------------------------------------------------------------------- */
  /* Preparation                                                             */
  /* ----------------------------------------------------------------------- */

  /** @override */
  async prepareContexts(attackStatistic = null) {
    if (this.isSelfAttack) {
      const context = await this.actor.getContext({
        selfToken: this.token,
        targetToken: this.token,
        selfItem: this.item,
        domains: this.context.domains,
        statistic: attackStatistic
      });
      this._contexts = new Collection([[context.actor.uuid, context]]);
    }
    else await super.prepareContexts(attackStatistic);

    // Inject attack:outcome:* options so FlatModifier and other REs can predicate on attack outcome.
    if (this.outcomes) {
      for (const outcome of new Set(Object.values(this.outcomes))) {
        for (const opt of buildOutcomeOptions(outcome)) {
          this.targetOptions.add(opt);
        }
      }
    }

    // Resolve formula DB now that we have target context
    const db = this.activity?.damageBase ?? this.item.damageBase;
    if (db?.isFormula) {
      const targetActor = this.contexts[0]?.actor ?? null;
      this._resolvedDbValue = resolveDbFormula(db.formula, { target: targetActor });
    }
  }

  /**
     * @override
     * @returns {PTUDamageCheck}
     */
  prepareModifiers() {
    const db = this.activity?.damageBase ?? this.item.damageBase;
    const isFormulaDb = db?.isFormula;
    const baseDb = isFormulaDb ? (this._resolvedDbValue ?? 0) : db.preStab;
    const damageBaseModifiers = [
      new PTUModifier({
        slug: "damage-base",
        label: "Damage Base",
        modifier: baseDb,
      })
    ]
    if (db.isStab) {
      damageBaseModifiers.push(
        new PTUModifier({
          slug: "stab",
          label: "STAB",
          modifier: isFormulaDb ? 2 : (db.postStab - db.preStab),
        })
      )
    }

    const modifiers = []
    const diceModifiers = []

    const rawDamageBonus = this.activity?.effectiveDamageBonus ?? this.item.system.damageBonus;
    const damageBonus = isNaN(Number(rawDamageBonus)) ? 0 : Number(rawDamageBonus);
    if (damageBonus != 0) {
      modifiers.push(new PTUModifier({
        slug: "damage-bonus",
        label: "Sheet Damage Bonus",
        modifier: damageBonus,
      }));
    }

    const option = this.targetOptions.find(o => o.startsWith("item:overwrite:attack"));
    if (option) {
      const stat = option.replace(/(item:overwrite:attack:)/, "");
      const value = this.actor.system.stats[stat]?.total ?? 0;
      modifiers.push(new PTUModifier({
        slug: "attack-overwrite",
        label: `Attack Overwrite (${stat})`,
        modifier: value,
      }));
    }
    else {
      if (this.selectors.includes("physical-damage")) {
        modifiers.push(new PTUModifier({
          slug: "physical-damage",
          label: "Attack Stat",
          modifier: this.actor.system.stats.atk.total,
        }));
        if (this.actor.system.modifiers.damageBonus.physical?.total != 0) {
          modifiers.push(new PTUModifier({
            slug: "physical-damage-bonus",
            label: "Attack Stat",
            modifier: this.actor.system.modifiers.damageBonus.physical.total,
          }));
        }
      }
      if (this.selectors.includes("special-damage")) {
        modifiers.push(new PTUModifier({
          slug: "special-damage",
          label: "Attack Stat",
          modifier: this.actor.system.stats.spatk.total,
        }));
        if (this.actor.system.modifiers.damageBonus.special?.total != 0) {
          modifiers.push(new PTUModifier({
            slug: "special-damage-bonus",
            label: "Attack Stat",
            modifier: this.actor.system.modifiers.damageBonus.special.total,
          }));
        }
      }
    }

    const target = this.contexts[0]?.actor ?? null;
    const injectables = { move: this.item, item: this.item, actor: this.actor, activity: this.activity, target };

    modifiers.push(
      ...extractModifiers(this.actor.synthetics, this.selectors, { injectables, test: this.targetOptions })
    )
    damageBaseModifiers.push(
      ...extractModifiers(this.actor.synthetics, [
        "damage-base",
        ...buildItemDomains(this.item, "damage-base", this.activity),
      ], { injectables, test: this.targetOptions })
    )
    diceModifiers.push(
      ...extractModifiers(this.actor.synthetics, [
        "damage-dice",
        ...buildItemDomains(this.item, "damage-dice", this.activity),
      ], { injectables, test: this.targetOptions })
    )

    this.modifiers = modifiers;
    this.damageBaseModifiers = damageBaseModifiers;
    this.diceModifiers = diceModifiers;

    return this;
  }

  /**
     * @override
     * @returns {PTUDamageCheck}
     */
  prepareStatistic() {
    super.prepareStatistic(sluggify(game.i18n.format("PTU.Action.DamageRoll", { move: this.item.name })));

    this.damageBase = calculateDamageBase(this.damageBaseModifiers);
    this.targetOptions.add(`damage-base:${this.damageBase}`)

    return this;
  }

  /* ----------------------------------------------------------------------- */
  /* Execution                                                               */
  /* ----------------------------------------------------------------------- */

  /**
     * @param {Object} context
     * @param {boolean} context.isReroll
     * @param {string} context.title
     * @param {CheckCallback} callback
     * @returns 
     */
  async execute(context = { isReroll: false, title, type: "damage" }, callback) {
    const { isReroll, title, type } = context;
    if (this.isTenStrike || this.isFiveStrike) {
      const db = this.activity?.damageBase ?? this.item.damageBase;
      const baseDamageBase = db?.isFormula
        ? (this._resolvedDbValue ?? 0)
        : db.preStab;
      if (baseDamageBase == 0) {
        ui.notifications.error("Invalid DamageBase!");
        return null;
      }

      const otherModifiers = this.damageBaseModifiers.filter(m => m.slug != "damage-base");

      const newBaseDb = await (async () => {
        if (this.isTenStrike) {
          const tenStrikeRoll = await new Roll("1d20").evaluate();
          const total = tenStrikeRoll.total;
          const hits = (()=>{
            if (total <= 3) return total;
            if (total <= 5) return 4;
            if (total <= 8) return 5;
            if (total <= 11) return 6;
            if (total <= 14) return 7;
            if (total <= 17) return 8;
            if (total <= 19) return 9;
            return 10;
          })()
          this.tenStrikeResult = hits;
          return baseDamageBase * hits;
        }

        const fiveStrikeRoll = await new Roll("1d8").evaluate();
        switch (fiveStrikeRoll.total) {
          case 1: {
            this.fiveStrikeResult = 1;
            return baseDamageBase;
          }
          case 2:
          case 3: {
            this.fiveStrikeResult = 2;
            return baseDamageBase * 2;
          }
          case 4:
          case 5:
          case 6: {
            this.fiveStrikeResult = 3;
            return baseDamageBase * 3;
          }
          case 7: {
            this.fiveStrikeResult = 4;
            return baseDamageBase * 4;
          }
          case 8: {
            this.fiveStrikeResult = 5;
            return baseDamageBase * 5;
          }
        }
      })();

      this.damageBaseModifiers = [
        new PTUModifier({
          slug: "damage-base",
          label: "Damage Base",
          modifier: newBaseDb,
        }),
        ...otherModifiers
      ];
      const previousMultiStrikeDb = this.damageBase;
      this.damageBase = calculateDamageBase(this.damageBaseModifiers);
      if (this.damageBase !== previousMultiStrikeDb) {
        this.targetOptions.delete(`damage-base:${previousMultiStrikeDb}`);
        this.targetOptions.add(`damage-base:${this.damageBase}`);
      }
    }

    const skipDialog = eventToRollParams(this.event).skipDialog;
    const rollMode = this.options.has("secret") ? (game.user.isGM ? "gmroll" : "blindroll") : "roll";

    const dialogContext = await (async () => {
      if (skipDialog) return {
        rollMode,
        fortuneType: null,
        statistic: this.statistic
      };

      return await CheckDialog.DisplayDialog({
        title,
        rollMode,
        statistic: this.statistic,
        type,
        damageBaseModifiers: this.damageBaseModifiers
      });
    })();
    if (!dialogContext) return null;

    const previousDamageBase = this.damageBase;
    this.damageBase = calculateDamageBase(this.damageBaseModifiers);
    if (this.damageBase !== previousDamageBase) {
      this.targetOptions.delete(`damage-base:${previousDamageBase}`);
      this.targetOptions.add(`damage-base:${this.damageBase}`);
    }

    const dice = CONFIG.PTU.data.dbData[this.damageBase];
    if (!dice) {
      ui.notifications.error("Invalid DamageBase!");
      return null;
    }

    const parts = /(\d+d\d+)(.*)/.exec(dice);
    const diceString = parts[1];
    const diceModifier = parts[2].split(/(?=[+-])/).map(m => m.replaceAll(' ', '').trim()).filter(m => m.length > 0).map(m => Number(m)).reduce((a, b) => a + b, 0);

    this.statistic.push(new PTUModifier({
      slug: "damage-base-modifier",
      label: "Damage Base Modifier",
      modifier: diceModifier,
    }))

    const attack = (() => {
      if (!this.item || !this.actor) return null;

      return {
        actor: this.actor.uuid,
        id: this.item.realId ?? this.item._id,
        name: this.item.name,
        activityId: this.activity?.id ?? null,
        activitySlug: this.activity?.activitySlug ?? null,
        targets: (() => {
          const targets = this.contexts;
          if (!targets) return null;

          return targets.map(target => ({
            actor: target.actor?.uuid,
            token: target.token?.uuid ?? target.token?.id
          }));
        })(),
      }
    })();

    const options = {
      origin: {
        actor: this.actor.uuid,
        item: this.item?.uuid,
        uuid: this.item?.uuid,
        type: this.item?.type ?? "move",
        activityId: this.activity?.id ?? null,
        activitySlug: this.activity?.activitySlug ?? null,
      },
      rollerId: game.userId,
      isReroll,
      totalModifiers: this.statistic.totalModifier,
      domains: this.selectors,
      targets: this.contexts.map(context => ({
        actor: context.actor.uuid,
        token: context.token.uuid,
        outcome: this.outcomes?.[uuidToKey(context.token.uuid)] ?? null,
      })),
      outcomes: this.outcomes ?? {}
    }
    if (attack) options.attack = attack;
    if (this.tenStrikeResult) options.tenStrikeAmount = this.tenStrikeResult;
    if (this.fiveStrikeResult) options.fiveStrikeAmount = this.fiveStrikeResult;

    const totalModifiersPart = this.statistic.totalModifier?.signedString() ?? "";
    options.modifierPart = totalModifiersPart;

    // Add the dice modifier to the total modifier
    const diceModifierParts = this.diceModifiers.reduce((a, b) => {
      if (!b.ignored && !a[b.slug]) a[b.slug] = b.value;
      return a;
    }, {});

    // Build dice string with all dice modifiers properly concatenated
    let fullDiceString = diceString;
    for (const diceValue of Object.values(diceModifierParts)) {
      fullDiceString += `+${diceValue}`;
    }

    // Fix for +0 modifier concatenation issue
    let rollFormula;
    const totalModifier = this.statistic.totalModifier ?? 0;
    if (totalModifier === 0) {
      rollFormula = fullDiceString;
    } else {
      const signedModifier = totalModifier > 0 ? `+${totalModifier}` : `${totalModifier}`;
      rollFormula = `${fullDiceString}${signedModifier}`;
    }
    const roll = await new DamageRoll(rollFormula, {}, options).evaluate();

    // For critical hits, double the base dice but not the ability dice modifiers
    const critDice = `${diceString}+${diceString}`;
        
    // Add dice modifiers once (not doubled) to crit formula
    let critFullDiceString = critDice;
    for (const diceValue of Object.values(diceModifierParts)) {
      critFullDiceString += `+${diceValue}`;
    }
        
    // Use the original damageBaseModifier value for critical hit calculation
    // This represents the damage base modifier that should be doubled
    const otherModifiersTotal = (this.statistic.totalModifier ?? 0) - diceModifier;
        
    // For critical hits, double the damage base modifier
    const totalModifiersPartCrit = (otherModifiersTotal + (diceModifier * 2))?.signedString() ?? "";
        
    // Fix for +0 modifier concatenation issue in crit roll
    let critRollFormula;
    if (totalModifiersPartCrit === "+0" || totalModifiersPartCrit === "0") {
      critRollFormula = critFullDiceString;
    } else {
      critRollFormula = `${critFullDiceString}${totalModifiersPartCrit}`;
    }

    const diceResult = roll.terms.find(t => t instanceof foundry.dice.terms.DiceTerm);
    const fudges = {
      [`${diceResult.number}d${diceResult.faces}`]: diceResult.results,
    }

    const hasCrit = Object.values(this.outcomes ?? {}).some(o => o == "crit-hit")
    const critRoll = await new DamageRoll(critRollFormula, {}, { ...options, crit: { hit: true, show: hasCrit, nonCritValue: roll.total }, fudges }).evaluate();

    // Double/Triple Strike: multiply the Damage Base by the number of hits (1x, 2x, or 3x).
    // Each Critical Hit adds the base (non-multiplied) Damage Base dice & modifier once.
    // Rolls are stored in the order described in double-strike.js
    const extraRolls = [];
    if (this.isMultiStrike) {
      const maxStrikes = this.isTripleStrike ? 3 : 2;
      const variants = this.isTripleStrike ? TRIPLE_STRIKE_VARIANTS : DOUBLE_STRIKE_VARIANTS;
      const invalidDbKey = this.isTripleStrike
        ? "PTU.TripleStrike.InvalidTripledDamageBase"
        : "PTU.DoubleStrike.InvalidDoubledDamageBase";

      const used = this._getUsedDoubleStrikeVariants();
      const variant = (index) => ({
        ...variants[index],
        show: used.has(index),
        ...(this.isTripleStrike ? { triple: true } : {}),
      });

      roll.options.doubleStrike = variant(0);
      critRoll.options.doubleStrike = variant(1);
      critRoll.options.crit.show = used.has(1);

      const db = this.activity?.damageBase ?? this.item.damageBase;
      const baseDamageBase = db?.isFormula
        ? (this._resolvedDbValue ?? 0)
        : db.preStab;
      const otherDbModifiers = this.damageBaseModifiers.filter(m => m.slug != "damage-base");
      const maxDb = Math.max(...Object.keys(CONFIG.PTU.data.dbData).map(Number).filter(n => !isNaN(n)));
      const singleDiceParts = /(\d+)d(\d+)/.exec(diceString);

      if (singleDiceParts) {
        const [, singleDiceNumber, singleDiceFaces] = singleDiceParts;
        const extraDiceString = Object.values(diceModifierParts).map(d => `+${d}`).join("");
        const buildFormula = (diceTerms, flat) => {
          const formula = `${diceTerms.join("+")}${extraDiceString}`;
          if (!flat) return formula;
          return `${formula}${flat > 0 ? `+${flat}` : `${flat}`}`;
        };

        let baseIndex = 2;
        for (let hits = 2; hits <= maxStrikes; hits++) {
          const multipliedDamageBase = Math.max(
            Object.values(
              [
                new PTUModifier({
                  slug: "damage-base",
                  label: "Damage Base",
                  modifier: baseDamageBase * hits,
                }),
                ...otherDbModifiers
              ].reduce((a, b) => {
                if (!b.ignored && !(b.slug in a)) a[b.slug] = b.modifier;
                return a;
              }, {})
            ).reduce((a, b) => a + b, 0),
            1
          );
          const multipliedDb = CONFIG.PTU.data.dbData[Math.min(multipliedDamageBase, maxDb)];
          const multipliedParts = /(\d+d\d+)(.*)/.exec(multipliedDb ?? "");
          if (!multipliedParts) {
            extraRolls.length = 0;
            ui.notifications.warn(invalidDbKey, { localize: true });
            break;
          }

          const multipliedDiceString = multipliedParts[1];
          const multipliedDiceModifier = multipliedParts[2].split(/(?=[+-])/).map(m => m.replaceAll(' ', '').trim()).filter(m => m.length > 0).map(m => Number(m)).reduce((a, b) => a + b, 0);

          const multipliedRoll = await new DamageRoll(
            buildFormula([multipliedDiceString], otherModifiersTotal + multipliedDiceModifier),
            {},
            { ...options, doubleStrike: variant(baseIndex) }
          ).evaluate();

          const multipliedDiceResult = multipliedRoll.terms.find(t => t instanceof foundry.dice.terms.DiceTerm);
          const multipliedFudges = {
            [`${multipliedDiceResult.number}d${multipliedDiceResult.faces}`]: multipliedDiceResult.results,
          }

          extraRolls.push(multipliedRoll);
          for (let crits = 1; crits <= hits; crits++) {
            const index = baseIndex + crits;
            const critBonusDice = `${Number(singleDiceNumber) * crits}d${singleDiceFaces}`;
            const multipliedCritRoll = await new DamageRoll(
              buildFormula([multipliedDiceString, critBonusDice], otherModifiersTotal + multipliedDiceModifier + (diceModifier * crits)),
              {},
              {
                ...options,
                crit: { hit: true, show: used.has(index), nonCritValue: multipliedRoll.total },
                fudges: multipliedFudges,
                doubleStrike: variant(index)
              }
            ).evaluate();
            extraRolls.push(multipliedCritRoll);
          }
          baseIndex += hits + 1;
        }
      }
      else {
        ui.notifications.warn(invalidDbKey, { localize: true });
      }
    }

    const flags = {
      core: {
        canPopout: true
      },
      ptu: {
        context: {
          actor: this.actor?.id ?? null,
          token: this.token?.id ?? null,
          domains: this.selectors ?? [],
          targets: options.targets,
          options: Array.from(this.targetOptions).sort(),
          rollMode: dialogContext.rollMode,
          rollTwice: !!dialogContext.fortuneType,
          title,
          type,
          skipDialog,
          isReroll,
          outcomes: this.outcomes,
          ...(this.isMultiStrike ? {
            [this.isTripleStrike ? "tripleStrike" : "doubleStrike"]: extraRolls.length > 0,
            strikeOutcomes: this.strikeOutcomes ?? {}
          } : {}),
          activityId: this.activity?.id ?? null,
          activitySlug: this.activity?.activitySlug ?? null,
          accuracyRollResult: this.accuracyRollResult
        },
        modifierName: this.statistic.slug,
        modifiers: this.statistic.modifiers.map(m => m.toObject()),
        origin: options.origin,
        attack
      }
    }

    const extraTags = [];
    if (this.tenStrikeResult > 0) extraTags.push(`Ten Strike x${this.tenStrikeResult}`);
    else if (this.fiveStrikeResult > 0) extraTags.push(`Five Strike x${this.fiveStrikeResult}`);
    if (this.isTripleStrike) extraTags.push("PTU.TripleStrike.Tag");
    else if (this.isDoubleStrike) extraTags.push("PTU.DoubleStrike.Tag");
    extraTags.push(...Object.entries(diceModifierParts).flatMap(([slug, mod]) => `${Handlebars.helpers.formatSlug(slug)} +${mod}`))

    const message = await this.createMessage({ roll, rollMode, flags, inverse: false, critRoll, extraRolls, type, extraTags });

    if (callback) {
      const msg = message instanceof ChatMessage ? message : new ChatMessage(message);
      const evt = !!this.event && this.event instanceof Event ? this.event : this.event?.originalEvent ?? null;
      await callback([roll, critRoll, ...extraRolls].filter(r => r), options.targets, msg, evt);
    }

    this.rolls = [roll];

    return {
      rolls: this.rolls,
      targets: options.targets,
    }
  }

  /**
     * Fully Executes the attack, including all checks and preparations
     * @param {StatisticModifier?} attackStatistic
     * @param {CheckCallback?} callback
     * @returns {Promise<DamageRoll>}
     */
  async executeDamage(callback = null, attackStatistic = null) {
    const db = this.activity?.damageBase ?? this.item?.damageBase;
    if (!db || (!db.isFormula && (!Number.isNumeric(db.preStab) || db.preStab < 1))) return;

    await this.prepareContexts(attackStatistic);

    this.prepareModifiers();
    this.prepareStatistic();

    await this.beforeRoll();

    const roll = await this.execute({
      isReroll: false,
      title: game.i18n.format("PTU.Action.DamageRoll", { move: this.item.name }),
      type: "damage-roll"
    }, callback);

    await this.afterRoll();
    return roll;
  }
}

export { PTUDamageCheck }