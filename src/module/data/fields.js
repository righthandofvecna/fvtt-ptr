import { sluggify } from "../../util/misc.js";

const {
  ArrayField,
  BooleanField,
  EmbeddedDataField,
  NumberField,
  ObjectField,
  SchemaField,
  StringField,
} = foundry.data.fields;

export const CONSUMPTION_TYPES = {
  itemUses: {
    label: "PTU.Activity.Consumption.ItemUses",
    hasTarget: true,
    targetType: "item",
  },
  activityUses: {
    label: "PTU.Activity.Consumption.ActivityUses",
    hasTarget: false,
  },
  itemQuantity: {
    label: "PTU.Activity.Consumption.ItemQuantity",
    hasTarget: true,
    targetType: "item",
  },
  ap: {
    label: "PTU.Activity.Consumption.AP",
    hasTarget: true,
    targetType: "apType",
  },
  spirit: {
    label: "PTU.Activity.Consumption.Spirit",
    hasTarget: false,
  },
  attribute: {
    label: "PTU.Activity.Consumption.Attribute",
    hasTarget: true,
    targetType: "text",
  },
};

export function staticID(id) {
  return String(id).replace(/[^a-zA-Z0-9]/g, "").padEnd(16, "0").slice(0, 16);
}

export class FrequencyField extends SchemaField {
  constructor(options = {}) {
    super(
      {
        type: new StringField({ initial: "at-will", blank: true }),
        max: new NumberField({ initial: 0, nullable: true, integer: true, min: 0 }),
        custom: new StringField({ initial: "", blank: true }),
        modifiers: new SchemaField({
          priorityLimited: new BooleanField({ initial: false }),
          priorityAdvanced: new BooleanField({ initial: false }),
          priority: new BooleanField({ initial: false }),
          reaction: new BooleanField({ initial: false }),
          interrupt: new BooleanField({ initial: false }),
        }),
        ppCost: new NumberField({ initial: null, nullable: true, min: 0 }),
      },
      options
    );
  }
}

export class ActionCostField extends SchemaField {
  constructor({ defaultStandard = true, override = false, ...options } = {}) {
    const fields = {
      standard: new BooleanField({ initial: defaultStandard }),
      rapid: new BooleanField({ initial: false }),
      shift: new BooleanField({ initial: false }),
      free: new BooleanField({ initial: false }),
      extended: new BooleanField({ initial: false }),
    };
    if (override) {
      fields.override = new BooleanField({ initial: false });
    }
    super(fields, options);
  }
}

export class APField extends SchemaField {
  constructor(options = {}) {
    super(
      {
        cost: new NumberField({ initial: 0, nullable: true, min: 0 }),
        type: new StringField({ initial: "use", blank: true, choices: ["use", "bind", "drain", ""] }),
      },
      options
    );
  }
}

export class ConsumptionTargetData extends foundry.abstract.DataModel {
  static defineSchema() {
    return {
      type: new StringField({ required: true, blank: false, initial: "activityUses" }),
      target: new StringField({ initial: "", blank: true }),
      value: new StringField({ initial: "1", blank: true }),
    };
  }

  get activity() {
    return this.parent;
  }

  get item() {
    return this.activity?.item ?? null;
  }

  get actor() {
    return this.activity?.actor ?? null;
  }

  resolveCost(rollData = null) {
    const raw = String(this.value ?? "").trim();
    if (!raw) return 1;
    const direct = Number(raw);
    if (!Number.isNaN(direct)) return Math.max(0, direct);

    const data = rollData ?? this.activity?.getRollData?.() ?? {};
    try {
      const replaced = Roll.replaceFormulaData(raw, data);
      const evaluated = Number(Roll.safeEval(replaced));
      return Number.isFinite(evaluated) ? Math.max(0, evaluated) : 0;
    } catch {
      return 0;
    }
  }

  resolveTargetItem(actor, item) {
    if (!this.target) return item;
    if (!actor) return null;
    return actor.items.get(this.target)
      ?? actor.items.find(i => i.slug === this.target)
      ?? null;
  }

  validateConsumption(actor, item, activity, { notify = true } = {}) {
    const cost = this.resolveCost(activity?.getRollData?.());
    if (this.type === "ap") {
      if (cost <= 0 || actor?.system?.ap === undefined || actor?.system?.ap === null) return true;
      const available = Number(actor.system.ap.value) || 0;
      if (cost > available) {
        if (notify) ui.notifications.warn(game.i18n.format("PTU.Action.InsufficientAP", { cost, available }));
        return false;
      }
      return true;
    }

    if (this.type === "itemQuantity" && activity?.type === "capture") {
      const targetItem = this.resolveTargetItem(actor, item);
      const qty = Number(targetItem?.system?.quantity ?? 0);
      if (qty < Math.max(1, cost)) {
        if (notify) ui.notifications.warn("PTU.Action.NoPokeballs", { localize: true });
        return false;
      }
    }

    return true;
  }

  prepareUpdates(actor, item, activity, accum) {
    const cost = this.resolveCost(activity?.getRollData?.());
    const usePP = game.settings.get("ptu", "variant.usePP");

    switch (this.type) {
      case "itemUses": {
        const targetItem = this.resolveTargetItem(actor, item);
        if (!targetItem) return;
        const freq = CONFIG.PTU.data.frequencies[targetItem.system.frequency?.type];
        const isSelf = targetItem.id === item.id;
        if (game.combat?.active && freq?.eot) {
          accum.addItemUpdate(targetItem, { "flags.ptu.eot": 2 }, isSelf);
        }
        if (usePP && actor) {
          const ppCost = targetItem.effectivePpCost ?? 0;
          if (ppCost > 0) accum.ppDelta += ppCost;
        } else if (freq?.limited && cost > 0) {
          const used = accum.getPendingUsed(targetItem, null);
          accum.addItemUpdate(targetItem, { "flags.ptu.used": used + cost }, isSelf);
        }
        return;
      }
      case "activityUses": {
        if (!activity) return;
        const freq = CONFIG.PTU.data.frequencies[activity.frequency?.type];
        if (game.combat?.active && freq?.eot) {
          accum.addItemUpdate(item, { [`flags.ptu.activities.${activity.id}.eot`]: 2 }, true);
        }
        if (usePP && actor) {
          const ppCost = activity.effectivePpCost ?? 0;
          if (ppCost > 0) accum.ppDelta += ppCost;
        } else if (freq?.limited && cost > 0) {
          const used = accum.getPendingUsed(item, activity.id);
          accum.addItemUpdate(item, { [`flags.ptu.activities.${activity.id}.used`]: used + cost }, true);
        }
        return;
      }
      case "itemQuantity": {
        const targetItem = this.resolveTargetItem(actor, item);
        if (!targetItem || cost <= 0) return;
        const currentQty = Number(targetItem.system.quantity ?? 0);
        accum.addItemUpdate(targetItem, { "system.quantity": Math.max(0, currentQty - cost) }, targetItem.id === item.id);
        return;
      }
      case "ap": {
        if (cost <= 0) return;
        const apType = this.target || "use";
        if (apType === "use") {
          if (actor?.system?.ap !== undefined) {
            const current = accum.actorUpdates["system.ap.value"] ?? (Number(actor.system.ap.value) || 0);
            accum.actorUpdates["system.ap.value"] = Math.max(0, current - cost);
          }
        } else if (apType === "bind" || apType === "drain") {
          accum.apEffects.push({ cost, type: apType });
        }
        return;
      }
      case "spirit": {
        if (cost <= 0 || !actor?.system?.spirit) return;
        const current = accum.actorUpdates["system.spirit.value"] ?? (Number(actor.system.spirit.value) || 0);
        accum.actorUpdates["system.spirit.value"] = current - cost;
        return;
      }
      case "attribute": {
        if (cost <= 0 || !this.target || !actor) return;
        const keyPath = `system.${this.target}`;
        if (!foundry.utils.hasProperty(actor, keyPath)) return;
        const current = accum.actorUpdates[keyPath] ?? (Number(foundry.utils.getProperty(actor, keyPath)) || 0);
        accum.actorUpdates[keyPath] = current - cost;
      }
    }
  }
}

export class ConsumptionTargetsField extends ArrayField {
  constructor(options = {}) {
    super(new EmbeddedDataField(ConsumptionTargetData), {
      initial: [],
      ...options,
    });
  }
}

export class PTUActivityCollection extends Collection {
  constructor(model, entries = []) {
    super();
    this.model = model;
    for (const entry of entries) {
      if (!entry?._id) continue;
      this.set(entry._id, entry);
    }
  }

  #types = new Map();

  get visible() {
    return this.contents.filter(a => a.isVisible);
  }

  getByType(type) {
    return Array.from(this.#types.get(type) ?? []).map(id => this.get(id)).filter(Boolean);
  }

  getBySlug(slug) {
    const normalized = sluggify(slug);
    return this.contents.find(a => a.activitySlug === normalized) ?? null;
  }

  set(key, value) {
    if (!this.#types.has(value.type)) this.#types.set(value.type, new Set());
    this.#types.get(value.type).add(key);
    return super.set(key, value);
  }

  delete(key) {
    const existing = this.get(key);
    if (existing) this.#types.get(existing.type)?.delete(key);
    return super.delete(key);
  }

  toObject(source = true) {
    return this.map(a => a.toObject(source));
  }
}

function getActivityClass(type) {
  return CONFIG.PTU?.activityTypes?.[type]?.documentClass ?? CONFIG.PTU?.activityTypes?.utility?.documentClass ?? null;
}

export class ActivitiesField extends ObjectField {
  constructor(options = {}) {
    super({
      initial: {},
      ...options,
    });
  }

  _cleanType(value, options = {}) {
    if (!value) return {};
    const operators = foundry.data.operators;
    const DataFieldOperator = operators?.DataFieldOperator;
    const cleaned = {};
    for (const [id, raw] of Object.entries(value)) {
      if (id.startsWith("-=") || !raw || typeof raw !== "object" || (DataFieldOperator && raw instanceof DataFieldOperator)) {
        cleaned[id] = raw;
        continue;
      }
      if (operators && Object.hasOwn(raw, "__$OPERATOR$__")) {
        const opName = raw.__$OPERATOR$__;
        cleaned[id] = opName === "ForcedDeletion" && operators.ForcedDeletion
          ? new operators.ForcedDeletion()
          : raw;
        continue;
      }
      const existingSource = options.source?.[id];
      const entry = options.partial ? { ...raw } : { ...raw, _id: raw._id || id };
      const type = entry.type ?? existingSource?.type;
      const ActivityCls = options.partial && !type ? null : getActivityClass(type);
      if (ActivityCls) {
        cleaned[id] = ActivityCls.cleanData(entry, { ...options, source: existingSource });
      } else {
        cleaned[id] = entry;
      }
    }
    return cleaned;
  }

  initialize(value, model, _options = {}) {
    const entries = [];
    if (value) {
      for (const [id, raw] of Object.entries(value)) {
        if (!raw) continue;
        const ActivityCls = getActivityClass(raw.type);
        if (!ActivityCls) continue;
        try {
          entries.push(new ActivityCls({ ...raw, _id: raw._id || id }, { parent: model, strict: false }));
        } catch (err) {
          console.error(`PTU | Failed to initialize activity "${id}" (${raw.type}) on ${model?.parent?.name}:`, err);
        }
      }
    }
    entries.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
    return new PTUActivityCollection(model, entries);
  }
}
