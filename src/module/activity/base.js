import { sluggify } from "../../util/misc.js";
import { resolveInjectedProperties } from "../../util/value-resolver.js";
import { PTUPredicate } from "../system/predication.js";
import { PredicateField } from "../system/schema-data-fields.js";
import { ActionCostField, ConsumptionTargetsField, FrequencyField } from "../data/fields.js";
import { RuleElements } from "../rules/index.js";

const {
  BooleanField,
  DocumentIdField,
  FilePathField,
  HTMLField,
  IntegerSortField,
  SchemaField,
  StringField,
} = foundry.data.fields;

export class BaseActivity extends foundry.abstract.DataModel {
  static metadata = Object.freeze({
    type: "base",
    label: "PTU.Activity.Base.Label",
    icon: "fa-solid fa-bolt",
    img: "icons/svg/dice-target.svg",
  });

  static defineSchema() {
    return {
      _id: new DocumentIdField({ initial: () => foundry.utils.randomID() }),
      type: new StringField({
        required: true,
        blank: false,
        readOnly: true,
        initial: () => this.metadata.type,
      }),
      name: new StringField({ initial: "", blank: true }),
      slug: new StringField({ initial: "", nullable: true, blank: true }),
      img: new FilePathField({ blank: true, categories: ["IMAGE"], base64: false }),
      sort: new IntegerSortField({ initial: 0 }),
      description: new SchemaField({
        chatFlavor: new StringField({ initial: "", blank: true }),
        value: new HTMLField({ initial: "" }),
      }),
      visibility: new PredicateField(),
      frequency: new FrequencyField(),
      actionCost: new ActionCostField({ defaultStandard: true, override: true }),
      range: new SchemaField({
        value: new StringField({ initial: "", blank: true }),
        override: new BooleanField({ initial: false }),
      }),
      consumption: new SchemaField({
        targets: new ConsumptionTargetsField(),
      }),
    };
  }

  get metadata() {
    return this.constructor.metadata;
  }

  get id() {
    return this._id;
  }

  get item() {
    return this.parent?.parent ?? null;
  }

  get actor() {
    return this.item?.actor ?? null;
  }

  get uuid() {
    if (!this.item || !this.id) return null;
    return `${this.item.uuid}.Activity.${this.id}`;
  }

  get displayName() {
    return this.name || game.i18n.localize(this.metadata.label);
  }

  get displayImg() {
    return this.img || this.item?.img || this.metadata.img;
  }

  get activitySlug() {
    return this.slug || sluggify(this.name || this.type);
  }

  get effectiveActionCost() {
    if (this.actionCost?.override) return this.actionCost;
    return this.item?.system?.actionCost ?? this.actionCost;
  }

  get effectiveRange() {
    if (this.range?.override) return this.range.value;
    return this.item?.system?.range ?? this.range?.value ?? "";
  }

  get runtimeFlags() {
    return this.item?.flags?.ptu?.activities?.[this.id] ?? {};
  }

  get effectivePpCost() {
    const freq = this.frequency;
    if (!freq) return 0;
    if (freq.ppCost !== null && freq.ppCost !== undefined) return Number(freq.ppCost);
    const maxUses = Math.max(1, freq.max || 1);
    if (this.item?.system?.isStruggle) return 0;
    switch (freq.type) {
      case "daily": return Math.floor(24 / maxUses);
      case "scene": return Math.floor(12 / maxUses);
      case "at-will": return this.item?.type === "move" ? 1 : 0;
      default: return 0;
    }
  }

  get isVisible() {
    if (!this.visibility?.length) return true;
    if (!this.actor) return true;
    const target = game.user?.targets?.first()?.actor ?? null;
    const options = new Set([
      ...(this.actor.getRollOptions?.() ?? []),
      ...(this.item?.getRollOptions?.() ?? []),
      ...(target?.getSelfRollOptions?.("target") ?? []),
      ...(target?.getFilteredRollOptions?.("condition").map(o => `target:${o}`) ?? []),
    ]);
    const predicate = new PTUPredicate(
      resolveInjectedProperties(this.visibility.toObject(), {
        actor: this.actor,
        item: this.item,
        target,
      })
    );
    return predicate.test(options);
  }

  get onCooldown() {
    if (this.item?.hasOwnCooldown) return true;
    const freq = CONFIG.PTU.data.frequencies[this.frequency?.type];
    if (!freq) return false;
    const flags = this.runtimeFlags;
    if (freq.eot && (flags.eot ?? 0) > 0) return true;
    const usePP = game.settings.get("ptu", "variant.usePP");
    if (!usePP && freq.limited && (flags.used ?? 0) >= Math.max(1, this.frequency.max ?? 1)) {
      return true;
    }
    if (
      usePP
      && this.consumption.targets.some(t => t.type === "activityUses")
      && this.effectivePpCost > (this.actor?.system?.pp?.value ?? 0)
    ) {
      return true;
    }
    return false;
  }

  get canUse() {
    return this.isVisible && !this.onCooldown;
  }

  get selectorHints() {
    return [`{item|id}-${this.activitySlug}-apply-effects`];
  }

  getRollOptions() {
    return [
      `activity:slug:${this.activitySlug}`,
      `activity:id:${this.id}`,
      `activity:type:${this.type}`,
    ];
  }

  getRollData() {
    return {
      ...(this.item?.getRollData?.() ?? {}),
      activity: this,
    };
  }

  validateConsumption({ notify = true } = {}) {
    if (!this.actor || !this.item) return false;
    if (this.item.isUsageProhibited({ notify, skipAP: true })) return false;
    if (!this.isVisible) {
      if (notify) ui.notifications.warn("PTU.Activity.Warning.NotAvailable", { localize: true });
      return false;
    }

    const targets = this.consumption?.targets ?? [];
    for (const target of targets) {
      if (!target.validateConsumption(this.actor, this.item, this, { notify })) {
        return false;
      }
    }

    // Fallback for items with AP cost set directly instead of a consumption target
    if (!targets.some(t => t.type === "ap")) {
      const ap = this.item.system?.ap;
      if (ap?.cost > 0 && this.actor.system.ap !== undefined && this.actor.system.ap !== null) {
        const available = Number(this.actor.system.ap.value) || 0;
        if (ap.cost > available) {
          if (notify) ui.notifications.warn(game.i18n.format("PTU.Action.InsufficientAP", { cost: ap.cost, available }));
          return false;
        }
      }
    }

    return true;
  }

  async consume() {
    const actor = this.actor;
    const item = this.item;
    if (!actor || !item) return;

    const itemUpdatesById = new Map();
    const pendingUsed = new Map();
    const pendingQty = new Map();
    const accum = {
      actorUpdates: {},
      ppDelta: 0,
      apEffects: [],
      addItemUpdate(doc, patch, isSelf) {
        if (isSelf && item.flags?.ptu?.phantom) return;
        const entry = itemUpdatesById.get(doc.id) ?? { doc, data: {} };
        Object.assign(entry.data, patch);
        itemUpdatesById.set(doc.id, entry);
      },
      getPendingUsed(doc, activityId) {
        const key = activityId ? `${doc.id}:${activityId}` : doc.id;
        if (pendingUsed.has(key)) return pendingUsed.get(key);
        const current = activityId
          ? Number(doc.flags?.ptu?.activities?.[activityId]?.used ?? 0)
          : Number(doc.flags?.ptu?.used ?? 0);
        pendingUsed.set(key, current);
        return current;
      },
      getPendingQuantity(doc) {
        if (pendingQty.has(doc.id)) return pendingQty.get(doc.id);
        const current = Number(doc.system.quantity ?? 0);
        pendingQty.set(doc.id, current);
        return current;
      },
    };

    const targets = this.consumption?.targets ?? [];
    for (const target of targets) {
      target.prepareUpdates(actor, item, this, accum);
      if (target.type === "itemUses") {
        const tItem = target.resolveTargetItem(actor, item);
        if (tItem) {
          const entry = itemUpdatesById.get(tItem.id)?.data;
          if (entry && "flags.ptu.used" in entry) pendingUsed.set(tItem.id, entry["flags.ptu.used"]);
        }
      } else if (target.type === "itemQuantity") {
        const tItem = target.resolveTargetItem(actor, item);
        if (tItem) {
          const entry = itemUpdatesById.get(tItem.id)?.data;
          if (entry && "system.quantity" in entry) pendingQty.set(tItem.id, entry["system.quantity"]);
        }
      } else if (target.type === "activityUses") {
        const key = `${item.id}:${this.id}`;
        const entry = itemUpdatesById.get(item.id)?.data;
        const path = `flags.ptu.activities.${this.id}.used`;
        if (entry && path in entry) pendingUsed.set(key, entry[path]);
      }
    }

    // Fallback for items with AP cost set directly instead of a consumption target
    if (!targets.some(t => t.type === "ap")) {
      const ap = item.system?.ap;
      if (ap?.cost > 0) {
        if (ap.type === "use" && actor.system.ap != null) {
          const current = accum.actorUpdates["system.ap.value"] ?? (Number(actor.system.ap.value) || 0);
          accum.actorUpdates["system.ap.value"] = Math.max(0, current - ap.cost);
        } else if (ap.type === "bind" || ap.type === "drain") {
          accum.apEffects.push({ cost: ap.cost, type: ap.type });
        }
      }
    }

    // Any activity puts a limited or EOT parent item on cooldown unless already consumed via itemUses
    const itemFreq = CONFIG.PTU.data.frequencies[item.system?.frequency?.type];
    if (game.combat?.active && itemFreq?.eot) {
      accum.addItemUpdate(item, { "flags.ptu.eot": 2 }, true);
    }
    const consumesSelf = targets.some(
      t => t.type === "itemUses" && t.resolveTargetItem(actor, item)?.id === item.id
    );
    if (!consumesSelf && itemFreq?.limited && !game.settings.get("ptu", "variant.usePP")) {
      const used = accum.getPendingUsed(item, null);
      accum.addItemUpdate(item, { "flags.ptu.used": used + 1 }, true);
    }

    if (accum.ppDelta > 0) {
      const currentPP = accum.actorUpdates["system.pp.value"]
        ?? actor.system.pp?.value
        ?? actor.system.pp?.max
        ?? 0;
      accum.actorUpdates["system.pp.value"] = Math.max(0, currentPP - accum.ppDelta);
    }

    for (const { doc, data } of itemUpdatesById.values()) {
      if (Object.keys(data).length > 0) await doc.update(data);
    }

    if (Object.keys(accum.actorUpdates).length > 0) {
      await actor.update(accum.actorUpdates);
    }

    if (accum.apEffects.length > 0) {
      const { ApplyEffect } = RuleElements.builtin;
      if (!item.rules?.some(r => r instanceof ApplyEffect && !r.ignored)) {
        const effectsData = accum.apEffects.map(({ cost, type }) => ({
          name: `AP: ${item.name}`,
          type: "effect",
          img: item.img,
          system: {
            rules: [{
              key: "ActionPoint",
              drainedValue: type === "drain" ? cost : 0,
              boundValue: type === "bind" ? cost : 0,
            }],
          },
        }));
        await actor.createEmbeddedDocuments("Item", effectsData);
      }
    }
  }

  async use(options = {}) {
    if (!this.actor || !this.item) return;
    if (!this.validateConsumption({ notify: options.notify ?? true })) return;
    return this._execute(options);
  }

  async _execute(_options = {}) {
    throw new Error(`Activity type "${this.type}" must implement _execute()`);
  }

  async update(data = {}, options = {}) {
    if (!this.item) return null;
    return this.item.update({ [`system.activities.${this.id}`]: data }, options);
  }

  async delete(options = {}) {
    if (!this.item) return null;
    const ForcedDeletion = foundry.data.operators?.ForcedDeletion;
    return this.item.update(
      ForcedDeletion
        ? { [`system.activities.${this.id}`]: new ForcedDeletion() }
        : { [`system.activities.-=${this.id}`]: null },
      options
    );
  }
}
