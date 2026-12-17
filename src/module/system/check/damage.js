import { sluggify } from "../../../util/misc.js";
import { PTUModifier, StatisticModifier } from "../../actor/modifiers.js";
import { PTUMove } from "../../item/index.js";
import { DamageRoll } from "../damage/roll.js";
import { PTUDiceCheck, eventToRollParams } from "./check.js";
import { extractModifiers } from "../../rules/helpers.js";
import { buildOutcomeOptions } from "../../rules/pipeline.js";
import { CheckDialog } from "./dialogs/dialog.js";
import { resolveDbFormula } from "../../../util/value-resolver.js";
import { DOUBLE_STRIKE_VARIANTS, doubleStrikeRollIndex, summarizeStrikes } from "../damage/double-strike.js";

class PTUDamageCheck extends PTUDiceCheck {

    constructor({ source, targets, selectors, event, outcomes, strikeOutcomes, accuracyRollResult }) {
        super({ source, targets, selectors, event });

        this.outcomes = outcomes;
        /** Per-strike outcomes keyed by token id, for multi-strike moves (f.e. Double Strike) */
        this.strikeOutcomes = strikeOutcomes ?? null;
        this.accuracyRollResult = accuracyRollResult;
    }

    get isSelfAttack() {
        return this._isSelfAttack ??= this.selectors.includes("self-damage");
    }
    get isRangedAttack() {
        return this._isRangedAttack ??= this.selectors.includes("ranged-damage");
    }

    get isFiveStrike() {
        return this.item?.isFiveStrike ?? false;
    }

    get isDoubleStrike() {
        return (this.item?.isDoubleStrike ?? false) && !this.isFiveStrike;
    }

    /**
     * Determines which of the Double Strike damage rolls are relevant to the current targets.
     * @returns {Set<number>}
     */
    _getUsedDoubleStrikeVariants() {
        const used = new Set();
        if (!this.outcomes || this.contexts.length === 0) return new Set([0, 2]);

        for (const context of this.contexts) {
            const tokenId = context.token?.id;
            if (!tokenId) continue;
            const summary = summarizeStrikes(this.strikeOutcomes?.[tokenId], this.outcomes[tokenId]);
            if (summary.hits > 0) used.add(doubleStrikeRollIndex(summary));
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

    /* --------------------------------------------------------------------- */
    /* Preparation                                                           */
    /* --------------------------------------------------------------------- */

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
        if (this.item.damageBase?.isFormula) {
            const targetActor = this.contexts[0]?.actor ?? null;
            this._resolvedDbValue = resolveDbFormula(this.item.damageBase.formula, { target: targetActor });
        }
    }

    /**
     * @override
     * @returns {PTUDamageCheck}
     */
    prepareModifiers() {
        const isFormulaDb = this.item.damageBase?.isFormula;
        const baseDb = isFormulaDb ? (this._resolvedDbValue ?? 0) : this.item.damageBase.preStab;
        const damageBaseModifiers = [
            new PTUModifier({
                slug: "damage-base",
                label: "Damage Base",
                modifier: baseDb,
            })
        ]
        if (this.item.damageBase.isStab) {
            damageBaseModifiers.push(
                new PTUModifier({
                    slug: "stab",
                    label: "STAB",
                    modifier: isFormulaDb ? 2 : (this.item.damageBase.postStab - this.item.damageBase.preStab),
                })
            )
        }

        const modifiers = []
        const diceModifiers = []

        const damageBonus = isNaN(Number(this.item.system.damageBonus)) ? 0 : Number(this.item.system.damageBonus);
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

        modifiers.push(
            ...extractModifiers(this.actor.synthetics, this.selectors, { injectables: { move: this.item, item: this.item, actor: this.actor }, test: this.targetOptions })
        )
        damageBaseModifiers.push(
            ...extractModifiers(this.actor.synthetics, [
                "damage-base",
                `${this.item.id}-damage-base`,
                `${this.item.slug}-damage-base`,
                `${sluggify(this.item.system.category)}-damage-base`,
                `${sluggify(this.item.system.type)}-damage-base`,
                `${sluggify(this.item.system.frequency?.type ?? "at-will")}-damage-base`
            ], { injectables: { move: this.item, item: this.item, actor: this.actor }, test: this.targetOptions })
        )
        diceModifiers.push(
            ...extractModifiers(this.actor.synthetics, [
                "damage-dice",
                `${this.item.id}-damage-dice`,
                `${this.item.slug}-damage-dice`,
                `${sluggify(this.item.system.category)}-damage-dice`,
                `${sluggify(this.item.system.type)}-damage-dice`,
                `${sluggify(this.item.system.frequency?.type ?? "at-will")}-damage-dice`
            ], { injectables: { move: this.item, item: this.item, actor: this.actor }, test: this.targetOptions })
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

        this.damageBase = Math.max(
            Object.values(this.damageBaseModifiers.reduce((a, b) => {
                if (!b.ignored && !a[b.slug]) a[b.slug] = b.modifier;
                return a;
            }, {})).reduce((a, b) => a + b, 0),
            1
        );
        this.targetOptions.add(`damage-base:${this.damageBase}`)

        return this;
    }

    /* --------------------------------------------------------------------- */
    /* Execution                                                             */
    /* --------------------------------------------------------------------- */

    /**
     * @param {Object} context
     * @param {boolean} context.isReroll
     * @param {string} context.title
     * @param {CheckCallback} callback
     * @returns 
     */
    async execute(context = { isReroll: false, title, type: "damage" }, callback) {
        const { isReroll, title, type } = context;
        const dice = await (async () => {
            if (this.isFiveStrike) {
                const baseDamageBase = this.item.damageBase?.isFormula
                    ? (this._resolvedDbValue ?? 0)
                    : this.item.damageBase.preStab;
                if (baseDamageBase == 0) return null;

                const otherModifiers = this.damageBaseModifiers.filter(m => m.slug != "damage-base");

                const newBaseDb = await (async () => {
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

                this.damageBase = Object.values(
                    [
                        new PTUModifier({
                            slug: "damage-base",
                            label: "Damage Base",
                            modifier: newBaseDb,
                        }),
                        ...otherModifiers
                    ].reduce(
                        (a, b) => {
                            if (!b.ignored && !a[b.slug]) a[b.slug] = b.modifier;
                            return a;
                        }, {}
                    )
                ).reduce((a, b) => a + b, 0);
            }

            const db = CONFIG.PTU.data.dbData[this.damageBase];
            if (!db) return null;
            return db;
        })();
        if (!dice) {
            ui.notifications.error("Invalid DamageBase!");
            return null;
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
                type
            });
        })();
        if (!dialogContext) return null;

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
                type: 'move'
            },
            rollerId: game.userId,
            isReroll,
            totalModifiers: this.statistic.totalModifier,
            domains: this.selectors,
            targets: this.contexts.map(context => ({
                actor: context.actor.uuid,
                token: context.token.uuid,
                outcome: this.outcomes?.[context.token.id] ?? null,
            })),
            outcomes: this.outcomes ?? {}
        }
        if (attack) options.attack = attack;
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

        // Double Strike: if both Attack Rolls hit, the Damage Base is doubled.
        // Each Critical Hit adds the (non-doubled) Damage Base dice & modifier once.
        // Rolls are stored in the order described in double-strike.js
        const extraRolls = [];
        if (this.isDoubleStrike) {
            const used = this._getUsedDoubleStrikeVariants();
            const variant = (index) => ({ ...DOUBLE_STRIKE_VARIANTS[index], show: used.has(index) });

            roll.options.doubleStrike = variant(0);
            critRoll.options.doubleStrike = variant(1);
            critRoll.options.crit.show = used.has(1);

            const baseDamageBase = this.item.damageBase?.isFormula
                ? (this._resolvedDbValue ?? 0)
                : this.item.damageBase.preStab;
            const otherDbModifiers = this.damageBaseModifiers.filter(m => m.slug != "damage-base");
            const doubledDamageBase = Math.max(
                Object.values(
                    [
                        new PTUModifier({
                            slug: "damage-base",
                            label: "Damage Base",
                            modifier: baseDamageBase * 2,
                        }),
                        ...otherDbModifiers
                    ].reduce((a, b) => {
                        if (!b.ignored && !a[b.slug]) a[b.slug] = b.modifier;
                        return a;
                    }, {})
                ).reduce((a, b) => a + b, 0),
                1
            );
            const maxDb = Math.max(...Object.keys(CONFIG.PTU.data.dbData).map(Number).filter(n => !isNaN(n)));
            const doubledDb = CONFIG.PTU.data.dbData[Math.min(doubledDamageBase, maxDb)];
            const doubledParts = /(\d+d\d+)(.*)/.exec(doubledDb ?? "");
            const singleDiceParts = /(\d+)d(\d+)/.exec(diceString);

            if (doubledParts && singleDiceParts) {
                const doubledDiceString = doubledParts[1];
                const doubledDiceModifier = doubledParts[2].split(/(?=[+-])/).map(m => m.replaceAll(' ', '').trim()).filter(m => m.length > 0).map(m => Number(m)).reduce((a, b) => a + b, 0);
                const [, singleDiceNumber, singleDiceFaces] = singleDiceParts;

                const extraDiceString = Object.values(diceModifierParts).map(d => `+${d}`).join("");
                const buildFormula = (diceTerms, flat) => {
                    const formula = `${diceTerms.join("+")}${extraDiceString}`;
                    if (!flat) return formula;
                    return `${formula}${flat > 0 ? `+${flat}` : `${flat}`}`;
                };

                const doubledRoll = await new DamageRoll(
                    buildFormula([doubledDiceString], otherModifiersTotal + doubledDiceModifier),
                    {},
                    { ...options, doubleStrike: variant(2) }
                ).evaluate();

                const doubledDiceResult = doubledRoll.terms.find(t => t instanceof foundry.dice.terms.DiceTerm);
                const doubledFudges = {
                    [`${doubledDiceResult.number}d${doubledDiceResult.faces}`]: doubledDiceResult.results,
                }

                extraRolls.push(doubledRoll);
                for (const crits of [1, 2]) {
                    const index = 2 + crits;
                    const critBonusDice = `${Number(singleDiceNumber) * crits}d${singleDiceFaces}`;
                    const doubledCritRoll = await new DamageRoll(
                        buildFormula([doubledDiceString, critBonusDice], otherModifiersTotal + doubledDiceModifier + (diceModifier * crits)),
                        {},
                        {
                            ...options,
                            crit: { hit: true, show: used.has(index), nonCritValue: doubledRoll.total },
                            fudges: doubledFudges,
                            doubleStrike: variant(index)
                        }
                    ).evaluate();
                    extraRolls.push(doubledCritRoll);
                }
            }
            else {
                ui.notifications.warn("PTU.DoubleStrike.InvalidDoubledDamageBase", { localize: true });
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
                    rollTwice: !!dialogContext.fortuneType ?? false,
                    title,
                    type,
                    skipDialog,
                    isReroll,
                    outcomes: this.outcomes,
                    ...(this.isDoubleStrike ? { doubleStrike: extraRolls.length > 0, strikeOutcomes: this.strikeOutcomes ?? {} } : {}),
                    accuracyRollResult: this.accuracyRollResult
                },
                modifierName: this.statistic.slug,
                modifiers: this.statistic.modifiers.map(m => m.toObject()),
                origin: options.origin,
                attack
            }
        }

        const extraTags = this.fiveStrikeResult > 0 ? [`Five Strike x${this.fiveStrikeResult}`] : [];
        if (this.isDoubleStrike) extraTags.push("PTU.DoubleStrike.Tag");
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
        const db = this.item?.damageBase;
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