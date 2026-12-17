import { ResolvableValueField } from "../../system/schema-data-fields.js";
import { applyValueOperation } from "../helpers.js";
import { RuleElementPTU } from "./base.js";

/**
 * InstantChange Rule Element
 *
 * Like ActiveEffectLike, but instead of modifying derived data during preparation, it performs a real
 * actor.update() when a configurable trigger fires. Useful for permanently altering actor data at
 * runtime events such as turn start/end, combat start/end, or after a matching roll.
 *
 * Special clamping is applied automatically for well-known bounded fields:
 *   - system.health.value  → [0, health.max]
 *   - system.spirit.value  → (−∞, spirit.max]  (spirit can be negative = weary state)
 *   - system.tempHp.value  → [0, tempHp.max]
 *   - system.ap.value      → [0, ap.max]
 */
class InstantChangeRuleElement extends RuleElementPTU {
    /** @override */
    static defineSchema() {
        const { fields } = foundry.data;
        return {
            ...super.defineSchema(),
            trigger: new fields.StringField({
                required: true,
                nullable: false,
                choices: [
                    "onCreate",
                    "onDelete",
                    "onTurnStart",
                    "onTurnEnd",
                    "onCombatStart",
                    "onCombatEnd",
                    "onRoundStart",
                    "onRoundEnd",
                    "onRoll",
                ],
                initial: "onTurnStart",
            }),
            /** Selectors matched against check.selectors. Only meaningful when trigger is "onRoll". */
            selectors: new fields.ArrayField(
                new fields.StringField({ required: true, blank: false, initial: undefined }),
                { required: false, nullable: false, initial: [] }
            ),
            mode: new fields.StringField({
                type: String,
                required: true,
                choices: ["add", "subtract", "remove", "multiply", "downgrade", "upgrade", "override"],
                initial: "add",
            }),
            path: new fields.StringField({
                type: String,
                required: true,
                nullable: false,
                blank: false,
                initial: undefined,
            }),
            value: new ResolvableValueField({ required: true, nullable: true, initial: undefined }),
        };
    }

    /* --------------------------------------------------------------------- */
    /* Trigger hooks                                                         */
    /* --------------------------------------------------------------------- */

    /** @override */
    onCreate(actorUpdates) {
        if (this.trigger === "onCreate") this.#applyInstantChange(actorUpdates);
    }

    /** @override */
    onDelete(actorUpdates) {
        if (this.trigger === "onDelete") this.#applyInstantChange(actorUpdates);
    }

    /** @override */
    onTurnStart(actorUpdates) {
        if (this.trigger === "onTurnStart") this.#applyInstantChange(actorUpdates);
    }

    /** @override */
    onTurnEnd(actorUpdates) {
        if (this.trigger === "onTurnEnd") this.#applyInstantChange(actorUpdates);
    }

    /** @override */
    onCombatStart(actorUpdates) {
        if (this.trigger === "onCombatStart") this.#applyInstantChange(actorUpdates);
    }

    /** @override */
    onCombatEnd(actorUpdates) {
        if (this.trigger === "onCombatEnd") this.#applyInstantChange(actorUpdates);
    }

    /** @override */
    onRoundStart(actorUpdates) {
        if (this.trigger === "onRoundStart") this.#applyInstantChange(actorUpdates);
    }

    /** @override */
    onRoundEnd(actorUpdates) {
        if (this.trigger === "onRoundEnd") this.#applyInstantChange(actorUpdates);
    }

    /** @override */
    async afterRoll(context = {}) {
        if (this.ignored || this.trigger !== "onRoll") return;

        const domains = context.domains ?? context.check?.selectors ?? [];
        const rollOptions = context.rollOptions ?? context.check?.targetOptions;

        const selectors = this.resolveSelectors();
        if (selectors.length === 0) return;
        if (!selectors.some(s => domains.includes(s))) return;
        if (!this.test(rollOptions)) return;

        const actorUpdates = {};
        this.#applyInstantChange(actorUpdates, { rollOptions });
        if (Object.keys(actorUpdates).length > 0) {
            await this.actor.update(actorUpdates);
        }
    }

    /* --------------------------------------------------------------------- */
    /* Core logic                                                            */
    /* --------------------------------------------------------------------- */

    /**
     * Compute the new value and merge it into actorUpdates.
     * @param {Object} actorUpdates  Update dict accumulated by the caller.
     * @param {Object} [opts]
     * @param {Set<string>|string[]} [opts.rollOptions]  Override roll options for predicate testing.
     */
    #applyInstantChange(actorUpdates, { rollOptions } = {}) {
        if (this.ignored) return;
        if (!this.test(rollOptions)) return;

        const path = this.resolveInjectedProperties(this.path);
        if (!path || /\bundefined\b/.test(path)) return;

        // Read from pending actorUpdates first so multiple InstantChange rules on the same path stack.
        const pendingValue = foundry.utils.getProperty(actorUpdates, path);
        const current = pendingValue !== undefined ? pendingValue : foundry.utils.getProperty(this.actor, path);
        const change = this.resolveValue(this.value);

        const result = applyValueOperation(current, change, this.mode, {
            resolveString: (v) => this.resolveInjectedProperties(v),
        });
        if (!result.ok) {
            this.failValidation(`Invalid ${result.reason} for ${this.mode} mode`);
            return;
        }
        if (this.ignored) return;

        let newValue = result.value;
        if (result.arrayAction === "push" && Array.isArray(current)) {
            newValue = current.includes(result.value) ? [...current] : [...current, result.value];
        } else if (result.arrayAction === "remove" && Array.isArray(current)) {
            newValue = current.filter((e) => e !== result.value);
        }

        newValue = this.#postProcessValue(path, newValue);

        foundry.utils.mergeObject(actorUpdates, { [path]: newValue });
        this.#postProcessActorUpdates(actorUpdates);
    }

    /**
     * Clamp the computed value for fields that have known numeric bounds.
     * @param {string} path     Resolved data path
     * @param {*}      value    Computed value before clamping
     * @returns {*}             Post-processed value
     */
    #postProcessValue(path, value) {
        if (typeof value !== "number") return value;

        const { actor } = this;
        switch (path) {
            case "system.health.value":
                return Math.clamp(value, 0, actor.system.health.max ?? actor.system.health.total ?? value);
            case "system.spirit.value":
                // Spirit can legitimately go below 0 (weary state); only cap at max
                return Math.min(value, actor.system.spirit.max ?? value);
            case "system.ap.value":
                return Math.clamp(value, 0, actor.system.ap?.max ?? value);
            default:
                return value;
        }
    }

    /**
     * Make other changes as necessary to the actorUpdates
     */
    #postProcessActorUpdates(actorUpdates) {
        const { actor } = this;
        if (actorUpdates?.system?.tempHp?.value !== undefined && (actor.system.tempHp?.max ?? 0) < actorUpdates?.system?.tempHp?.value) {
            actorUpdates.system.tempHp.max = actorUpdates?.system?.tempHp?.value;
        }
    }
}

export { InstantChangeRuleElement };
