import { ResolvableValueField } from "../../system/schema-data-fields.js";
import { RuleElementPTU } from "./base.js";

export class TypeOverwriteRuleElement extends RuleElementPTU {
  /** @override */
  static defineSchema() {
    const { fields } = foundry.data;
    return {
      ...super.defineSchema(),
      value: new ResolvableValueField({ required: true, nullable: false, initial: undefined }),
      mode: new fields.StringField({
        required: false,
        nullable: false,
        choices: ["add", "overwrite", "subtract"],
        initial: "add",
      }),
    };
  }

  /** @override */
  static migrateData(source) {
    if (source.mode === undefined && source.overwrite !== undefined) {
      source.mode = source.overwrite ? "overwrite" : "add";
    }
    return super.migrateData(source);
  }

  /** @override */
  static async description(source) {
    let valLabel = source.value;
    if (Array.isArray(source.value)) {
      valLabel = source.value.join(", ");
    }

    const mode = source.mode ?? (source.overwrite ? "overwrite" : "add");
    if (mode === "overwrite") return valLabel;
    if (mode === "subtract") return `-${valLabel}`;
    return `+${valLabel}`;
  }

  /** @override */
  beforePrepareData() {
    const type = this.resolveInjectedProperties(this.value);
    const isArray = Array.isArray(type);
    if (isArray && type.some(t => typeof t !== "string")) return this.failValidation("Invalid value field");
    if (!isArray && typeof type !== "string") return this.failValidation("Invalid value field");

    if (!this.test()) return;

    const typeSet = isArray ? new Set(type.flatMap(v => v.split(','))) : new Set([type].flatMap(v => v.split(',')));
    const realTypes = Array.from(typeSet).map(t => t.trim()).filter(t => !!t && CONFIG.PTU.data.typeEffectiveness[t]);

    if (this.mode === "overwrite") {
      for (const existing of this.actor.types) {
        delete this.actor.rollOptions.all[`self:types:${existing.toLowerCase()}`];
      }
      for (const t of realTypes) {
        this.actor.rollOptions.all[`self:types:${t.toLowerCase()}`] = true;
      }
      return this.actor.synthetics.typeOverride.typing = [...realTypes];
    }

    if (!this.actor.synthetics.typeOverride.typing) {
      this.actor.synthetics.typeOverride.typing = [...(this.actor._calculateTyping() ?? [])];
    }

    if (this.mode === "subtract") {
      const toRemove = new Set(realTypes);
      const remaining = this.actor.synthetics.typeOverride.typing.filter(t => !toRemove.has(t));
      for (const t of realTypes) {
        delete this.actor.rollOptions.all[`self:types:${t.toLowerCase()}`];
      }
      this.actor.synthetics.typeOverride.typing = remaining.length ? remaining : ["Untyped"];
      if (!remaining.length) {
        this.actor.rollOptions.all["self:types:untyped"] = true;
      }
      return;
    }

    this.actor.synthetics.typeOverride.typing.push(...realTypes);
    for (const t of realTypes) {
      this.actor.rollOptions.all[`self:types:${t.toLowerCase()}`] = true;
    }
  }
}