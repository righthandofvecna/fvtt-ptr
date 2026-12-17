import { ResolvableValueField } from "../../system/schema-data-fields.js";
import { RuleElementPTU, isBracketedValue } from "./base.js";

export class TokenImageRuleElement extends RuleElementPTU {
    /** @override */
    static defineSchema() {
        const { fields } = foundry.data;
        return {
            ...super.defineSchema(),
            value: new ResolvableValueField({ required: false, nullable: true, initial: null }),
            scale: new fields.NumberField({ required: false, nullable: true, positive: true, initial: null }),
            tint: new fields.StringField({ required: false, nullable: true, blank: false, initial: null }),
            alpha: new fields.NumberField({ required: false, nullable: true, initial: null }),
        };
    }

    constructor(data, item, options = {}) {
        super(data, item, options);

        if (!(typeof this.value === "string" || isBracketedValue(this.value))) {
            this.value = null;
        }
        if (typeof this.tint === "string") {
            this.tint = Color.from(this.tint).toString();
        }
    }

    /** @override */
    afterPrepareData() {
        let src = this.value;
        if (!this.#srcIsValid(src)) src = this.resolveValue(this.value, 0, { evaluate: false });

        if (!this.test()) return;

        const texture = {};
        if (this.#srcIsValid(src)) {
            texture.src = src;
        }
        if (this.scale) {
            texture.scaleX = this.scale;
            texture.scaleY = this.scale;
        }
        if (this.tint) {
            texture.tint = this.tint;
        }

        if (typeof this.alpha === "number") {
            this.actor.synthetics.tokenOverrides.alpha = this.alpha;
        }

        if (Object.keys(texture).length > 0) {
            this.actor.synthetics.tokenOverrides.texture = {
                ...(this.actor.synthetics.tokenOverrides.texture ?? {}),
                ...texture,
            };
        }
    }

    #srcIsValid(src) {
        if (typeof src !== "string") return false;
        if (src.includes("{")) return false;
        const extension = /(?<=\.)([a-z0-9]{3,4})(\?[a-zA-Z0-9]+)?$/i.exec(src)?.at(1);
        return !!extension && (extension in CONST.IMAGE_FILE_EXTENSIONS || extension in CONST.VIDEO_FILE_EXTENSIONS);
    }
}