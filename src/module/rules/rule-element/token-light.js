import { isObject } from "../../../util/misc.js";
import { RuleElementPTU } from "./base.js";

export class TokenLightRuleElement extends RuleElementPTU {
    /** @override */
    static defineSchema() {
        const { fields } = foundry.data;
        return {
            ...super.defineSchema(),
            value: new fields.ObjectField({ required: true, nullable: false, initial: () => ({}) }),
        };
    }

    #resolveLightData() {
        if (!isObject(this.value)) return null;
        const light = foundry.utils.deepClone(this.value);

        for (const key of ["dim", "bright"]) {
            if (light[key] !== undefined) {
                const resolvedValue = this.resolveValue(light[key]);
                if (typeof resolvedValue === "number") {
                    light[key] = resolvedValue;
                }
            }
        }

        try {
            new foundry.data.LightData(light);
        } catch (error) {
            if (error instanceof Error) this.failValidation(error.message);
            return null;
        }

        return light;
    }

    /** @override */
    afterPrepareData() {
        if (!this.test()) return;
        const light = this.#resolveLightData();
        if (!light) return;
        this.actor.synthetics.tokenOverrides.light = light;
    }
}