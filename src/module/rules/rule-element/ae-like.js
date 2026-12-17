import { PTUModifier } from "../../actor/modifiers.js";
import { ResolvableValueField } from "../../system/schema-data-fields.js";
import { applyValueOperation } from "../helpers.js";
import { RuleElementPTU } from "./base.js";

class AELikeRuleElement extends RuleElementPTU {
    constructor(source, item, options = {}) {
        const hasExplicitPriority = typeof source.priority === "number";
        super(source, item, options);

        if (!hasExplicitPriority) {
            this.priority = AELikeRuleElement.CHANGE_MODES[this.mode] ?? 100;
        }
    }

    static defineSchema() {
        return {
            ...super.defineSchema(),
            mode: new foundry.data.fields.StringField({ type: String, required: true, choices: Object.keys(AELikeRuleElement.CHANGE_MODES), initial: undefined }),
            path: new foundry.data.fields.StringField({ type: String, required: true, nullable: false, blank: false, initial: undefined }),
            phase: new foundry.data.fields.StringField({ type: String, required: false, nullable: false, choices: foundry.utils.deepClone(AELikeRuleElement.PHASES), initial: "applyAEs" }),
            value: new ResolvableValueField({ required: true, nullable: true, initial: undefined }),
            priority: new foundry.data.fields.NumberField({ required: false, nullable: true, initial: undefined }),
        }
    }

    /** Change modes and their default priority orders */
    static CHANGE_MODES = {
        multiply: 10,
        add: 20,
        subtract: 20,
        remove: 20,
        downgrade: 30,
        upgrade: 40,
        override: 50,
    };
    static PHASES = ["applyAEs", "beforeDerived", "afterDerived", "beforeRoll"]

    validateData() {
        const actor = this.item.actor;
        const pathIsValid =
            typeof this.path === "string" &&
            this.path.length > 0 &&
            [this.path, this.path.replace(/\.\w+$/, ""), this.path.replace(/\.?\w+\.\w+$/, "")].some(
                (path) => typeof foundry.utils.getProperty(actor, path) !== "undefined"
            );
        if (!pathIsValid) return this._warn("path");
    }

    /** @override */
    onApplyActiveEffects() {
        if (!this.ignored && this.phase == "applyAEs") {
            this.apply();
        }
    }

    /** @override */
    beforePrepareData() {
        if (!this.ignored && this.phase == "beforeDerived") {
            this.apply();
        }
    }

    /** @override */
    afterPrepareData() {
        if (!this.ignored && this.phase == "afterDerived") {
            this.apply();
        }
    }

    /** @override */
    async beforeRoll(context = {}) {
        if (this.ignored || this.phase !== "beforeRoll") return;

        const check = context.check ?? null;
        const rollOptions = context.rollOptions ?? check?.targetOptions;

        if (check) {
            if (!this.test(rollOptions)) return;
            if (check.selectors.includes(this.path)) {
                const current = check.statistic.totalModifier;
                const change = this.resolveValue(this.value);
                const newValue = this.getNewValue(current, change);
                if (this.ignored || newValue === null) return;

                check.statistic.push(new PTUModifier({
                    label: this.label,
                    modifier: newValue - current
                }));
                return check;
            }
        }

        return this.apply(rollOptions);
    }

    apply(rollOptions) {
        this.validateData();
        if (!this.test(rollOptions ?? this.actor.getRollOptions())) return;

        const path = this.resolveInjectedProperties(this.path);

        // Do not proceed if injected-property resolution failed
        if (/\bundefined\b/.test(path)) return;

        const { actor } = this;
        const current = foundry.utils.getProperty(actor, path);
        const change = this.resolveValue(this.value);
        const result = applyValueOperation(current, change, this.mode, {
            resolveString: (v) => this.resolveInjectedProperties(v),
        });
        if (!result.ok) {
            this._warn(result.reason, result.reason === "value" ? change : undefined);
            return;
        }
        if (this.ignored) return;

        if (result.arrayAction === "push" && Array.isArray(current)) {
            if (!current.includes(result.value)) {
                current.push(result.value);
            }
            return;
        }
        if (result.arrayAction === "remove" && Array.isArray(current)) {
            const idx = current.indexOf(result.value);
            if (idx !== -1) current.splice(idx, 1);
            return;
        }
        try {
            foundry.utils.setProperty(actor, path, result.value);
            this._logChange(change);
        } catch (error) {
            console.warn(error);
        }
    }

    getNewValue(current, change) {
        const result = applyValueOperation(current, change, this.mode, {
            resolveString: (v) => this.resolveInjectedProperties(v),
        });
        if (!result.ok) {
            this._warn(result.reason, result.reason === "value" ? change : undefined);
            return null;
        }
        return result.value;
    }

    // Log changes to actor.system.changes set.
    _logChange(value) {
        const isLoggable =
            (typeof value === "number" || typeof value === "string") &&
            this.mode !== "override";
        if (!isLoggable) return;

        const { changes } = this.actor.system;
        const realPath = this.resolveInjectedProperties(this.path);
        const entries = (changes[realPath] ??= {});
        entries[foundry.utils.randomID()] = { mode: this.mode, value, sourceId: this.item.isGlobal ? (this.item.flags?.core?.sourceId ?? this.item.uuid) : this.item.uuid, source: this.item.name.includes(":") ? this.item.name.split(":")[1].trim() : this.item.name};
    }

    _warn(property, value) {
        this.failValidation(`Invalid ${property} for ${this.mode} rule element`, value ?? this[property]);
    }
}

export { AELikeRuleElement }