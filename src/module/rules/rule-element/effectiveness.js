import { sluggify } from "../../../util/misc.js";
import { ImmunityData, ResistanceData, WeaknessData } from "../../actor/iwr.js";
import { PTUModifier } from "../../actor/modifiers.js";
import { PTUPredicate } from "../../system/predication.js";
import { ResolvableValueField } from "../../system/schema-data-fields.js";
import { formatValue } from "../description.js";
import { RuleElementPTU } from "./base.js";

class EffectivenessRuleElement extends RuleElementPTU {
  constructor(source, item, options) {
    super(source, item, options);
  }

  /** @override */
  static async description(source) {
    const type = typeof source.type === "string" && source.type
      ? (source.type.includes("{") ? "Chosen type" : source.type.capitalize())
      : "";
    const rawVal = source.value;
    const num = Number(rawVal);
    let effect;
    if (!Number.isNaN(num) && rawVal !== "" && rawVal !== null && rawVal !== undefined) {
      if (num === 0) effect = "Immune";
      else if (num < 1) effect = `Resist (×${num})`;
      else if (num > 1) effect = `Weak (×${num})`;
      else effect = "Normal (×1)";
    } else {
      const formatted = formatValue(rawVal);
      effect = formatted ? `×${formatted}` : "";
    }
    return [type, effect].filter(Boolean).join(": ") || (source?.label ?? "");
  }

  /** @override */
  static defineSchema() {
    const { fields } = foundry.data;

    return {
      ...super.defineSchema(),
      type: new fields.StringField({required: true, blank: false, initial: undefined}),
      value: new ResolvableValueField({required: true, nullable: false, initial: 1})
    };
  }

  /** @override */
  beforePrepareData() {
    if(this.ignored) return;

    const slug = this.slug ?? sluggify(this.reducedLabel);

    const resolvedValue = Number(this.resolveValue(this.value, 1));
    const resolvedType = this.resolveInjectedProperties(this.type);

    function isValidValue(num) {
      if (num === 1 || num === 0) return true;
      if (num > 1) {
        return Math.log2(num) % 1 === 0;
      }
      if (num < 0.5) return isValidValue(num/0.5);
      return num === 0.5;
    }

    if(!isValidValue(resolvedValue)) {
      return this.failValidation("Value must be base 0.5 or base 2");
    }

    function isValidType(type) {
      return Object.keys(CONFIG.PTU.data.typeEffectiveness).includes(type.capitalize());
    }

    if(!isValidType(resolvedType)) {
      return this.failValidation("Type must be a valid type");
    }

    const construct = (options = {}) => {
      if (!this.test(options.test)) return null;
      if (resolvedValue === 1) return null;

      if (resolvedValue === 0) return new ImmunityData({ type: resolvedType, source: this.item.uuid });
      if (resolvedValue > 1) return new WeaknessData({ type: resolvedType, value: resolvedValue, source: this.item.uuid });
      if (resolvedValue < 1) return new ResistanceData({ type: resolvedType, value: resolvedValue, source: this.item.uuid });

      return null;
    }; 

    this.actor.synthetics.effectiveness.push(construct);
  }
}

export { EffectivenessRuleElement }