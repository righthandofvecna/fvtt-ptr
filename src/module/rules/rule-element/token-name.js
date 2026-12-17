import { RuleElementPTU } from "./base.js";

export class TokenNameRuleElement extends RuleElementPTU {
    /** @override */
    static defineSchema() {
        const { fields } = foundry.data;
        return {
            ...super.defineSchema(),
            value: new fields.StringField({ required: true, nullable: false, blank: false, initial: undefined }),
        };
    }

    /** @override */
    afterPrepareData() {
        if (!this.test()) return;

        const name = this.resolveInjectedProperties(this.value);
        if (typeof name !== "string") return this.failValidation("Missing value field");

        this.actor.synthetics.tokenOverrides.name = name;
    }
}