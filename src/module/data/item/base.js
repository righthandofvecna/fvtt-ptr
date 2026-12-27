import { normalizeSchemaInfo } from "../../../util/misc.js";
import {
  APField,
  ActionCostField,
  ActivitiesField,
  FrequencyField,
} from "../fields.js";

const {
  ArrayField,
  BooleanField,
  NumberField,
  ObjectField,
  SchemaField,
  StringField,
} = foundry.data.fields;

export class BaseItemData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      origin: new StringField({ initial: "", blank: true }),
      effect: new StringField({ initial: "", blank: true }),
      snippet: new StringField({ initial: "", blank: true }),
      rules: new ArrayField(new ObjectField(), { initial: [] }),
      enabled: new BooleanField({ initial: true }),
      slug: new StringField({ initial: null, nullable: true, blank: true }),
      contentSet: new StringField({ initial: "homebrew", blank: true }),
      replacesSlug: new StringField({ initial: "", blank: true }),
      // Avoid colliding with DataModel.prototype.schema getter in Foundry v13.
      schemaInfo: new SchemaField({
        version: new NumberField({ initial: null, nullable: true }),
        lastMigration: new ObjectField({ initial: null, nullable: true }),
      }),
      referenceEffect: new StringField({ initial: "", blank: true }),
      source: new SchemaField({
        value: new StringField({ initial: "Homebrew", blank: true }),
      }),
      stackSlugs: new BooleanField({ initial: false }),
      keywords: new ArrayField(new StringField(), { initial: [] }),
    };
  }

  static migrateData(source) {
    if (!source || typeof source !== "object") return super.migrateData(source);
    if (source.rules === null) source.rules = [];
    if (source.keywords === null) source.keywords = [];
    if (typeof source.source === "string") source.source = { value: source.source };
    normalizeSchemaInfo(source);
    return super.migrateData(source);
  }
}

export class ActivatableItemData extends BaseItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      frequency: new FrequencyField(),
      actionCost: new ActionCostField(),
      ap: new APField(),
      leagueLegal: new BooleanField({ initial: false }),
      activities: new ActivitiesField(),
    };
  }

  static migrateData(source) {
    if (!source || typeof source !== "object") return super.migrateData(source);

    if (typeof source.ap === "number") {
      source.ap = { cost: source.ap, type: "use" };
    } else if (source.ap && typeof source.ap === "object") {
      if (source.ap.cost !== undefined && source.ap.cost !== null && typeof source.ap.cost !== "number") {
        const n = Number(source.ap.cost);
        source.ap.cost = Number.isNaN(n) ? 0 : Math.max(0, n);
      }
      if ("bind" in source.ap) {
        if (!source.ap.type) source.ap.type = source.ap.bind ? "bind" : "use";
        delete source.ap.bind;
      } else if (source.ap.type === null) {
        source.ap.type = "use";
      }
    }

    if (source.frequency && typeof source.frequency === "object") {
      if (source.frequency.max !== undefined && source.frequency.max !== null) {
        const n = Number(source.frequency.max);
        source.frequency.max = Number.isNaN(n) ? 0 : Math.max(0, Math.floor(n));
      }
      if (source.frequency.ppCost === "") source.frequency.ppCost = null;
    }

    if (source.actionCost && typeof source.actionCost === "object") {
      if ("swift" in source.actionCost && !("rapid" in source.actionCost)) {
        source.actionCost.rapid = Boolean(source.actionCost.swift);
      }
      if ("move" in source.actionCost && !("shift" in source.actionCost)) {
        source.actionCost.shift = Boolean(source.actionCost.move);
      }
      delete source.actionCost.swift;
      delete source.actionCost.move;
    }

    return super.migrateData(source);
  }
}
