import { PTUModifier } from "../../actor/modifiers.js";
import { ResolvableValueField } from "../../system/schema-data-fields.js";
import { formatAffects, resolveUuidName } from "../description.js";
import { applyItemModifications, extractModifiers } from "../helpers.js";
import { buildItemDomains } from "../pipeline.js";
import { RuleElementPTU } from "./base.js";

class ApplyEffectRuleElement extends RuleElementPTU {
  constructor(source, item, options) {
    super(source, item, options);
  }

  /** @override */
  static async description(source) {
    const name = (await resolveUuidName(source.uuid)) || (source?.label ?? "");
    const affects = formatAffects(source.affects ?? "target", source.selectors);
    const extras = [];
    if (source.range) extras.push(`${source.range}+`);
    if (source.even) extras.push("even");
    const suffix = extras.length ? ` (${extras.join(", ")})` : "";
    return [name, affects].filter(Boolean).join(" ") + suffix;
  }

  /** @override */
  static defineSchema() {
    const { fields } = foundry.data;

    return {
      ...super.defineSchema(),
      uuid: new foundry.data.fields.StringField({ required: true, nullable: false, blank: false, initial: undefined }),
      affects: new fields.StringField({ required: true, choices: ["target", "origin", "allies", "enemies", "all"], initial: "target" }),
      selectors: new fields.ArrayField(
        new fields.StringField({ required: true, blank: false, initial: undefined }),
      ),
      range: new ResolvableValueField({ required: false, nullable: false, initial: undefined }),
      even: new fields.BooleanField({ required: false, nullable: false, initial: false }),
      linked: new fields.BooleanField({ required: false, nullable: false, initial: false }),
      overwrites: new fields.ObjectField({ required: false, nullable: false, initial: undefined }),
      modifications: new fields.ArrayField(
        new fields.SchemaField({
          key: new fields.StringField({ required: true, nullable: false, blank: false, initial: undefined }),
          operation: new fields.StringField({
            required: true, nullable: false,
            choices: ["add", "subtract", "remove", "multiply", "override", "upgrade", "downgrade"],
            initial: "override"
          }),
          value: new fields.StringField({ required: true, nullable: false, initial: "" }),
        }),
        { required: false, nullable: false, initial: [] }
      ),
    };
  }

  /** @override */
  beforePrepareData() {
    if (this.ignored) return;

    const uuid = this.resolveInjectedProperties(this.uuid);

    const selectors = this.resolveSelectors();
    if (selectors.length === 0) {
      return this.failValidation("must have at least one selector");
    }

    for (const selector of selectors) {
      const construct = async (options = {}) => {
        if (!this.test(options.test ?? this.actor.getRollOptions())) {
          return null;
        }

        const grantedItem = await (async () => {
          try {
            return (await fromUuid(uuid))?.clone(this.overwrites ?? {}) ?? null;
          }
          catch (error) {
            console.error(error);
            return null;
          }
        })();
        if (!(grantedItem instanceof CONFIG.PTU.Item.documentClass)) return null;

        if (this.even && Number(options.roll) % 2 !== 0) {
          return null;
        }

        const effectRange = (() => {
          const modifiers = [
            new PTUModifier({
              slug: "effect-range",
              label: "Effect Range",
              modifier: this.actor?.system?.modifiers?.effectRange?.total ?? 0,
            })
          ]
          if (this.actor?.synthetics) {
            modifiers.push(
              ...extractModifiers(
                this.actor.synthetics,
                ["effect-range", ...buildItemDomains(this.item, "effect-range")],
                { test: options.test ?? this.actor.getRollOptions() }
              )
            );
          }

          return Number(Object.values(
            modifiers.reduce((acc, mod) => {
              if (!mod.ignored && !acc[mod.slug]) acc[mod.slug] = mod.modifier;
              return acc;
            }, {})
          ).reduce((acc, mod) => acc + mod, 0)) || 0;
        })();

        if (this.range && (Number(options.roll) + effectRange) < Number(this.range)) {
          return null;
        }

        const itemObject = grantedItem.toObject();
        if (this.modifications?.length) {
          applyItemModifications(itemObject, this.modifications, {
            resolveString: (v) => this.resolveInjectedProperties(v),
          });
        }
        itemObject.system.effect ??= "";
        itemObject.system.effect += `<blockquote>Applied by ${this.label ?? this.item.name} from ${this.actor.name}</blockquote>`;

        if (this.linked) {
          foundry.utils.setProperty(itemObject, "flags.ptu.linked", true);
        }

        return itemObject;
      }

      (this.actor.synthetics.applyEffects[selector] ??= {});
      (this.actor.synthetics.applyEffects[selector][this.affects] ??= []).push(construct);
    }
  }
}

export { ApplyEffectRuleElement }