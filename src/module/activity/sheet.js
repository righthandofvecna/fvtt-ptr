import { copyToClipboard, getAvailableTypes, sluggify } from "../../util/misc.js";
import { normalizeEmptyTagify, tagify } from "../../util/tags.js";
import { CONSUMPTION_TYPES } from "../data/fields.js";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const isSimplePredicate = (value) => Array.isArray(value) && value.every(p => typeof p === "string");

export class PTUActivitySheet extends HandlebarsApplicationMixin(ApplicationV2) {
  static _openSheets = new Map();

  static open(item, activityId, options = {}) {
    const key = `${item.uuid}.Activity.${activityId}`;
    const existing = this._openSheets.get(key);
    if (existing && existing.state >= 0) {
      existing.item = item;
      existing.render({ force: true });
      existing.bringToFront();
      return existing;
    }
    const sheet = new this(item, activityId, options);
    this._openSheets.set(key, sheet);
    sheet.render({ force: true });
    return sheet;
  }

  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["ptu", "ptu-activity-sheet"],
    position: { width: 520, height: "auto" },
    window: {
      resizable: true,
    },
    form: {
      handler: PTUActivitySheet.#onSubmitForm,
      submitOnChange: true,
      closeOnSubmit: false,
    },
    actions: {
      addConsumptionTarget: PTUActivitySheet.#onAddConsumptionTarget,
      deleteConsumptionTarget: PTUActivitySheet.#onDeleteConsumptionTarget,
      regenerateSlug: PTUActivitySheet.#onRegenerateSlug,
      resetActivityEOT: PTUActivitySheet.#onResetActivityEOT,
      pickImage: PTUActivitySheet.#onPickImage,
      toggleVisibilityMode: PTUActivitySheet.#onToggleVisibilityMode,
      copySelector: PTUActivitySheet.#onCopySelector,
    },
  };

  static PARTS = {
    tabs: {
      template: "templates/generic/tab-navigation.hbs",
    },
    identity: {
      template: "systems/ptu/static/templates/activity/identity.hbs",
    },
    activation: {
      template: "systems/ptu/static/templates/activity/activation.hbs",
    },
    effect: {
      template: "systems/ptu/static/templates/activity/effect.hbs",
    },
  };

  static TABS = {
    sheet: {
      tabs: [
        { id: "identity", label: "PTU.Activity.Tab.Identity", icon: "fa-solid fa-tag" },
        { id: "activation", label: "PTU.Activity.Tab.Activation", icon: "fa-solid fa-bolt" },
        { id: "effect", label: "PTU.Activity.Tab.Effect", icon: "fa-solid fa-wand-sparkles" },
      ],
      initial: "identity",
    },
  };

  constructor(item, activityId, options = {}) {
    super({ ...options, id: `ptu-activity-sheet-${item.id}-${activityId}` });
    this.item = item;
    this.activityId = activityId;
    this._sheetKey = `${item.uuid}.Activity.${activityId}`;
  }

  get activity() {
    return this.item?.system?.activities?.get(this.activityId) ?? null;
  }

  get title() {
    const activity = this.activity;
    if (!activity) return game.i18n.localize("PTU.Activity.Base.Label");
    return `${this.item.name} - ${activity.displayName}`;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const activity = this.activity;
    if (!activity) return context;

    const source = activity.toObject(true);
    const freqConfig = CONFIG.PTU.data.frequencies[activity.frequency?.type] ?? {};
    const runtime = activity.runtimeFlags;

    const filteredTypes = getAvailableTypes();

    const ownedItems = this.item.actor
      ? this.item.actor.items.contents.map(i => ({ value: i.id, label: `${i.name} (${i.type})` }))
      : [];

    const consumptionTargets = (source.consumption?.targets ?? []).map((t, index) => {
      const cfg = CONSUMPTION_TYPES[t.type] ?? CONSUMPTION_TYPES.activityUses;
      return {
        ...t,
        index,
        hasTarget: Boolean(cfg.hasTarget),
        targetType: cfg.targetType ?? null,
      };
    });

    const visibility = source.visibility ?? [];
    const visibilityIsMultiple = isSimplePredicate(visibility);

    return {
      ...context,
      item: this.item,
      activity,
      source,
      editable: this.item.isOwner,
      tabs: this._prepareTabs("sheet"),
      config: CONFIG.PTU.data,
      activityMeta: activity.metadata,
      activityTypeLabel: game.i18n.localize(activity.metadata.label),
      freqConst: freqConfig,
      runtime,
      eotCooldown: Boolean(runtime.eot > 0),
      visibilityIsMultiple,
      visibilityJson: JSON.stringify(visibility),
      ppVariant: game.settings.get("ptu", "variant.usePP"),
      effectivePpCost: activity.effectivePpCost,
      consumptionTypes: Object.entries(CONSUMPTION_TYPES).reduce((acc, [k, v]) => {
        acc[k] = v.label;
        return acc;
      }, {}),
      apTypes: {
        use: "ITEM.APType.Use",
        bind: "ITEM.APType.Bind",
        drain: "ITEM.APType.Drain",
      },
      consumptionTargets,
      ownedItems,
      isAttack: activity.type === "attack",
      isStatusAttack: activity.type === "statusAttack",
      hasAttackFields: activity.type === "attack" || activity.type === "statusAttack",
      isCapture: activity.type === "capture",
      isContest: activity.type === "contest",
      isMove: this.item.type === "move",
      moveTypes: filteredTypes,
      contestTypes: Object.keys(CONFIG.PTU.data.contestTypes),
      selectorPreview: activity.selectorHints,
    };
  }

  async _preparePartContext(partId, context, options) {
    const partContext = await super._preparePartContext(partId, context, options);
    if (partContext.tabs?.[partId]) {
      partContext.tab = partContext.tabs[partId];
    }
    return partContext;
  }

  _onRender(context, options) {
    super._onRender(context, options);

    if (this.item.isOwner) {
      for (const input of this.element.querySelectorAll(".ptu-tagify")) {
        tagify(input);
      }
    }

    if (this._updateHookId !== undefined) Hooks.off("updateItem", this._updateHookId);
    if (this._deleteHookId !== undefined) Hooks.off("deleteItem", this._deleteHookId);

    this._updateHookId = Hooks.on("updateItem", (item) => {
      if (item.uuid !== this.item.uuid) return;
      this.item = item;
      if (!this.activity) {
        this.close();
        return;
      }
      this.render();
    });

    this._deleteHookId = Hooks.on("deleteItem", (item) => {
      if (item.uuid === this.item.uuid) this.close();
    });
  }

  async close(options = {}) {
    if (this._updateHookId !== undefined) {
      Hooks.off("updateItem", this._updateHookId);
      this._updateHookId = undefined;
    }
    if (this._deleteHookId !== undefined) {
      Hooks.off("deleteItem", this._deleteHookId);
      this._deleteHookId = undefined;
    }
    PTUActivitySheet._openSheets.delete(this._sheetKey);
    return super.close(options);
  }

  _onSubmitForm(formConfig, event) {
    normalizeEmptyTagify(this.form ?? this.element);
    return super._onSubmitForm(formConfig, event);
  }

  static async #onSubmitForm(_event, _form, formData) {
    const activity = this.activity;
    if (!activity || !this.item.isOwner) return;

    const expanded = foundry.utils.expandObject(formData.object);

    if (typeof expanded.slug === "string") {
      expanded.slug = sluggify(expanded.slug);
    }

    if (Array.isArray(expanded.visibility)) {
      expanded.visibility = expanded.visibility
        .map(s => (typeof s === "string" ? s : s?.value))
        .filter(Boolean);
    } else if (typeof expanded.visibility === "string") {
      const raw = expanded.visibility.trim();
      if (!raw) {
        expanded.visibility = [];
      } else {
        try {
          const parsed = JSON.parse(raw);
          if (!parsed || typeof parsed !== "object") {
            throw new Error("Predicate must be a JSON array or object");
          }
          expanded.visibility = parsed;
        } catch (err) {
          ui.notifications.error(game.i18n.format("PTU.RuleParseSyntaxError", { message: err?.message }));
          return;
        }
      }
    }

    if (expanded.consumption?.targets && !Array.isArray(expanded.consumption.targets)) {
      const existing = activity.toObject(true).consumption?.targets ?? [];
      const merged = existing.map((entry, idx) => {
        const patch = expanded.consumption.targets[idx];
        if (!patch) return entry;
        const next = foundry.utils.mergeObject(entry, patch);
        if (next.type === "activityUses") next.target = "";
        return next;
      });
      expanded.consumption.targets = merged;
    }

    if (expanded.damage?.bonus === "") expanded.damage.bonus = null;
    if (expanded.capture?.ac === "") expanded.capture.ac = null;
    if (expanded.capture?.modifier === "") expanded.capture.modifier = null;
    if (expanded.dice === "") expanded.dice = null;
    if (expanded.frequency?.ppCost === "") expanded.frequency.ppCost = null;

    await this.item.update({ [`system.activities.${this.activityId}`]: expanded });
  }

  static async #onAddConsumptionTarget(_event, _target) {
    const activity = this.activity;
    if (!activity) return;
    const targets = foundry.utils.deepClone(activity.toObject(true).consumption?.targets ?? []);
    targets.push({ type: "activityUses", target: "", value: "1" });
    await this.item.update({ [`system.activities.${this.activityId}.consumption.targets`]: targets });
  }

  static async #onDeleteConsumptionTarget(_event, target) {
    const activity = this.activity;
    if (!activity) return;
    const index = Number(target.dataset.index ?? NaN);
    if (!Number.isInteger(index)) return;
    const targets = foundry.utils.deepClone(activity.toObject(true).consumption?.targets ?? []);
    targets.splice(index, 1);
    await this.item.update({ [`system.activities.${this.activityId}.consumption.targets`]: targets });
  }

  static async #onRegenerateSlug(_event, _target) {
    const activity = this.activity;
    if (!activity) return;
    const nameInput = this.element?.querySelector('input[name="name"]');
    const name = nameInput ? nameInput.value : activity.name;
    const next = sluggify(name || activity.type);
    await this.item.update({
      [`system.activities.${this.activityId}.name`]: name,
      [`system.activities.${this.activityId}.slug`]: next,
    });
  }

  static async #onResetActivityEOT(_event, _target) {
    await this.item.update({ [`flags.ptu.activities.${this.activityId}.-=eot`]: null });
  }

  static async #onToggleVisibilityMode(_event, _target) {
    const activity = this.activity;
    if (!activity || !this.item.isOwner) return;
    const visibility = activity.toObject(true).visibility ?? [];
    let next;
    if (isSimplePredicate(visibility)) {
      next = [{ and: visibility }];
    } else {
      const first = visibility[0];
      next = isSimplePredicate(first?.and) ? first.and : [];
    }
    await this.item.update({ [`system.activities.${this.activityId}.visibility`]: next });
  }

  static #onCopySelector(_event, target) {
    copyToClipboard(target.dataset.selector);
  }

  static #onPickImage(_event, _target) {
    if (!this.item.isOwner) return;
    const current = this.activity?.img || this.item.img || "";
    new foundry.applications.apps.FilePicker.implementation({
      type: "image",
      current,
      callback: (path) => {
        this.item.update({ [`system.activities.${this.activityId}.img`]: path });
      },
    }).render({ force: true });
  }
}
