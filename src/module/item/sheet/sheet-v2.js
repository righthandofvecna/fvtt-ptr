import { bindDropZone, getAvailableTypes, sluggify } from "../../../util/misc.js";
import { normalizeEmptyTagify, parseTagList } from "../../../util/tags.js";
import { prepareRulesListContext } from "../../apps/rule-element-dialog.js";
import { PTUItemSheetBaseV2 } from "./base-v2.js";
import { PTUActivitySheet } from "../../activity/sheet.js";
import { buildActionCostIcons } from "../../activity/choice-dialog.js";
import { ACTIVITY_TYPES } from "../../activity/index.js";
import { ACTIVATABLE_ITEM_TYPES } from "../../data/item/index.js";
import { processConditionalsHTML } from "../../../scripts/hooks/conditional-enricher.js";

const { DialogV2 } = foundry.applications.api;

const RULES_TYPES = new Set([
  "move", "feat", "edge", "pokeedge", "ability", "capability",
  "contestmove", "spiritaction", "item", "pokeball", "effect", "condition", "recipe",
]);

export class PTUItemSheetV2 extends PTUItemSheetBaseV2 {
  static DEFAULT_OPTIONS = {
    position: { width: 660, height: 560 },
    form: {
      handler: PTUItemSheetV2.#onSubmitForm,
    },
    actions: {
      useItem: PTUItemSheetV2.#onUseItem,
      resetEOT: PTUItemSheetV2.#onResetEOT,
      clearReferenceEffect: PTUItemSheetV2.#onClearReferenceEffect,
      addActivity: PTUItemSheetV2.#onAddActivity,
      editActivity: PTUItemSheetV2.#onEditActivity,
      useActivity: PTUItemSheetV2.#onUseActivity,
      duplicateActivity: PTUItemSheetV2.#onDuplicateActivity,
      deleteActivity: PTUItemSheetV2.#onDeleteActivity,
      moveActivityUp: PTUItemSheetV2.#onMoveActivityUp,
      moveActivityDown: PTUItemSheetV2.#onMoveActivityDown,
      addIngredient: PTUItemSheetV2.#onAddIngredient,
      removeIngredient: PTUItemSheetV2.#onRemoveIngredient,
    },
  };

  static PARTS = {
    header: {
      template: "systems/ptu/static/templates/item-v2/header.hbs",
    },
    tabs: {
      template: "templates/generic/tab-navigation.hbs",
    },
    overview: {
      template: "systems/ptu/static/templates/item-v2/overview.hbs",
      scrollable: [""],
    },
    details: {
      template: "systems/ptu/static/templates/item-v2/details.hbs",
      scrollable: [""],
    },
    activities: {
      template: "systems/ptu/static/templates/item-v2/activities.hbs",
      scrollable: [""],
    },
    rules: {
      template: "systems/ptu/static/templates/item-v2/rules.hbs",
      scrollable: [""],
    },
  };

  constructor(options = {}) {
    super(options);
    this._onDropBound = this._onDropItemData.bind(this);
    this._dropZoneElement = null;
  }

  get item() {
    return this.document;
  }

  get isEditing() {
    return this.isEditable && this._editing;
  }

  get hasActivitiesTab() {
    return ACTIVATABLE_ITEM_TYPES.includes(this.item.type);
  }

  get hasRulesTab() {
    return RULES_TYPES.has(this.item.type);
  }

  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    if (!this.isEditing) {
      delete parts.tabs;
      delete parts.details;
      delete parts.activities;
      delete parts.rules;
      return parts;
    }
    delete parts.overview;
    if (!this.hasActivitiesTab) delete parts.activities;
    if (!this.hasRulesTab) delete parts.rules;
    return parts;
  }

  _getTabs() {
    if (!this.isEditing) return {};
    const tabs = {
      details: { id: "details", group: "primary", label: "Details", icon: "fas fa-gear" },
    };
    if (this.hasActivitiesTab) {
      tabs.activities = { id: "activities", group: "primary", label: "PTU.Activity.Tab.Activities", icon: "fas fa-bolt" };
    }
    if (this.hasRulesTab) {
      tabs.rules = { id: "rules", group: "primary", label: "Rules", icon: "fas fa-toolbox" };
    }

    const current = this.tabGroups.primary;
    const activeId = current && tabs[current] ? current : "details";
    this.tabGroups.primary = activeId;

    for (const tab of Object.values(tabs)) {
      tab.active = tab.id === activeId;
      tab.cssClass = tab.active ? "active" : "";
    }
    return tabs;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const item = this.item;
    const editing = this.isEditing;
    const source = item.toObject(true);

    item._updateIcon?.({ update: true });

    const TextEditor = foundry.applications.ux.TextEditor.implementation;
    const fullEffect = item.fullEffectText ?? item.system?.effect ?? "";
    const itemEffect = fullEffect
      ? processConditionalsHTML(await TextEditor.enrichHTML(fullEffect, { async: true, relativeTo: item }))
      : "";
    const enrichedEffect = source.system?.effect
      ? await TextEditor.enrichHTML(source.system.effect, { async: true, relativeTo: item })
      : "";
    const enrichedSnippet = source.system?.snippet
      ? await TextEditor.enrichHTML(source.system.snippet, { async: true, relativeTo: item })
      : "";
    const referenceEffect = item.referenceEffect
      ? await TextEditor.enrichHTML(`@UUID[${item.referenceEffect}]`, { async: true, relativeTo: item })
      : null;

    const itemCost = await (async () => {
      if (!["item", "pokeball", "recipe"].includes(item.type)) return null;
      const rawCost = String(item.system.cost ?? "").trim();
      if (!rawCost) return { value: "-" };
      if (/^\d+(\.\d+)?$/.test(rawCost) && Number(rawCost) > 0) {
        return { html: await foundry.applications.ux.TextEditor.implementation.enrichHTML(`@Poke[${item.uuid} noname]`, { async: true, relativeTo: item }) };
      }
      return { value: rawCost };
    })();

    const typeOptions = getAvailableTypes();

    const summaryBadges = this._buildSummaryBadges(itemCost);
    const moveVisuals = this._buildMoveVisuals();
    const activities = this.hasActivitiesTab && item.system.activities
      ? [...item.system.activities].map((a, idx, arr) => {
        const freq = CONFIG.PTU.data.frequencies[a.frequency?.type];
        const maxUses = Math.max(1, a.frequency?.max ?? 1);
        const used = Number(a.runtimeFlags?.used ?? 0);
        return {
          id: a.id,
          name: a.displayName,
          slug: a.activitySlug,
          img: a.displayImg,
          icon: a.metadata.icon,
          typeLabel: game.i18n.localize(a.metadata.label),
          freqLabel: freq ? game.i18n.localize(freq.label) : "",
          actionCostIcons: buildActionCostIcons(a.effectiveActionCost),
          maxUses: freq?.limited ? maxUses : null,
          remaining: freq?.limited ? Math.max(0, maxUses - used) : null,
          eot: Boolean(freq?.eot && (a.runtimeFlags?.eot ?? 0) > 0),
          onCooldown: a.onCooldown,
          isVisible: a.isVisible,
          hasVisibilityRule: Boolean(a.visibility?.length),
          canMoveUp: idx > 0,
          canMoveDown: idx < arr.length - 1,
          consumptionCount: a.consumption?.targets?.length ?? 0,
        };
      })
      : [];

    const rules = this.hasRulesTab
      ? await prepareRulesListContext(item, this.selectedRuleElementType)
      : { cards: [], selection: { selected: null, types: {} } };

    const detailsType = item.type === "pokeball" ? "item" : item.type;

    const automationStatus = item.getFlag("ptu", "automationStatus") ?? "needs-automation";
    const automationStatusOptions = {
      "needs-automation": "PTU.DevAutomation.Status.NeedsAutomation",
      "completed": "PTU.DevAutomation.Status.Completed",
      "requires-system-changes": "PTU.DevAutomation.Status.RequiresSystemChanges",
      "no-automation-needed": "PTU.DevAutomation.Status.NoAutomationNeeded",
      "delete": "PTU.DevAutomation.Status.Delete",
    };
    const abilitySlotOptions = {
      "": "PTU.ActorSheetV2.UnslottedAbility",
      basic: "PTU.LevelUpForm.Abilities.Basic",
      advanced: "PTU.LevelUpForm.Abilities.Advanced",
      high: "PTU.LevelUpForm.Abilities.High",
    };

    return {
      ...context,
      item,
      source,
      editing,
      editable: editing,
      canEdit: this.isEditable,
      isGM: game.user.isGM,
      devMode: game.settings.get("ptu", "devMode"),
      config: CONFIG.PTU.data,
      tabs: this._getTabs(),
      itemEffect,
      enrichedEffect,
      enrichedSnippet,
      referenceEffect,
      hasActivitiesTab: this.hasActivitiesTab,
      hasRulesTab: this.hasRulesTab,
      itemCost,
      summaryBadges,
      moveVisuals,
      activities,
      rules,
      detailsTemplate: `systems/ptu/static/templates/item-v2/details/${detailsType}.hbs`,
      types: item.type === "contestmove" ? Object.keys(CONFIG.PTU.data.contestTypes) : typeOptions,
      eotCooldown: Boolean(item.flags.ptu?.eot),
      freqConst: CONFIG.PTU.data.frequencies[item.system.frequency?.type] ?? {},
      ppVariant: game.settings.get("ptu", "variant.usePP"),
      effectivePpCost: item.effectivePpCost,
      isPokeball: item.type === "pokeball" || item.system?.subtype === "pokeball",
      contentSets: CONFIG.PTU.contentSets,
      automationStatus,
      automationStatusLabel: game.i18n.localize(automationStatusOptions[automationStatus] ?? automationStatus),
      devNote: item.getFlag("ptu", "devNote") ?? "",
      automationStatusOptions,
      abilityChosen: item.getFlag("ptu", "abilityChosen") ?? "",
      abilitySlotOptions,
      prerequisitesValue: (item.resolvedPrerequisites ?? item.system.prerequisites)?.join?.(", ") ?? "",
      keywordsValue: item.system.keywords?.join?.(", ") ?? "",
    };
  }

  _buildMoveVisuals() {
    const item = this.item;
    if (item.type === "move") {
      const moveType = item.system.type;
      const moveCategory = item.system.category;
      const typeImages = moveType ? CONFIG.PTU.data.typeEffectiveness[moveType]?.images : null;
      return {
        typeLabel: moveType || "",
        typeBarImg: typeImages?.bar ?? null,
        typeIconImg: typeImages?.icon ?? null,
        typeColor: moveType ? `var(--type-color-${moveType.toLowerCase()})` : null,
        categoryLabel: moveCategory || "",
        categoryBarImg: moveCategory ? `/systems/ptu/static/images/svg/types/${moveCategory.toLowerCase()}_bar.svg` : null,
        categoryIconImg: moveCategory ? `/systems/ptu/static/images/svg/types/${moveCategory.toLowerCase()}_icon.svg` : null,
      };
    }
    if (item.type === "contestmove") {
      const contestType = item.system.type;
      const cap = contestType ? contestType.capitalize() : "";
      return {
        typeLabel: cap,
        typeBarImg: cap ? `/systems/ptu/static/css/images/types2/${cap}IC.png` : null,
        typeIconImg: cap ? `/systems/ptu/static/css/images/types2/${cap}IC_Icon.png` : null,
        typeColor: null,
        categoryLabel: "",
        categoryBarImg: null,
        categoryIconImg: null,
      };
    }
    return null;
  }

  _buildSummaryBadges(itemCost = null) {
    const item = this.item;
    const badges = [];
    if (item.type === "move") {
      if (item.system.ac) badges.push({ label: "AC", value: item.system.ac });
      if (item.system.damageBase && item.system.category !== "Status") {
        const db = Number(item.system.damageBase);
        const dice = Number.isInteger(db) ? CONFIG.PTU.data.dbData[Math.clamp(db, 0, 28)] : null;
        const bonus = Number(item.system.damageBonus) || 0;
        const bonusSuffix = bonus > 0 ? ` + ${bonus}` : bonus < 0 ? ` - ${Math.abs(bonus)}` : "";
        const value = dice ? `${item.system.damageBase} (${dice}${bonusSuffix})` : item.system.damageBase;
        badges.push({ label: "DB", value });
      }
      if (item.system.range) badges.push({ label: "Range", value: item.system.range });
      if (item.system.contestType) badges.push({ label: "Contest", value: item.system.contestType });
    } else if (item.type === "contestmove") {
      badges.push({ label: "Dice", value: item.system.dice ?? 0 });
    } else if (item.type === "spiritaction") {
      badges.push({ label: "Cost", value: `${item.system.cost ?? 0} Spirit` });
      if (item.system.trigger) badges.push({ label: "Trigger", value: item.system.trigger });
      if (item.system.active) badges.push({ label: "Active", value: "Yes" });
    } else if (item.type === "ability") {
      const abilityChosen = item.getFlag("ptu", "abilityChosen");
      const slotLabels = {
        basic: "PTU.LevelUpForm.Abilities.Basic",
        advanced: "PTU.LevelUpForm.Abilities.Advanced",
        high: "PTU.LevelUpForm.Abilities.High",
      };
      if (abilityChosen && slotLabels[abilityChosen]) {
        badges.push({ label: game.i18n.localize("ITEM.Tier"), value: game.i18n.localize(slotLabels[abilityChosen]) });
      }
    } else if (item.type === "feat") {
      if (item.system.class) badges.push({ label: "Class", value: item.system.class });
    } else if (item.type === "item" || item.type === "pokeball") {
      badges.push({ label: "Qty", value: item.system.quantity ?? 1 });
      if (itemCost) badges.push({ label: "Cost", ...itemCost });
      if (item.system.category) badges.push({ label: "Category", value: item.system.category });
      if (item.type === "pokeball" || item.system.subtype === "pokeball") {
        badges.push({ label: "Mod", value: item.system.modifier ?? 0 });
      }
    } else if (item.type === "recipe") {
      if (item.system.category) badges.push({ label: "Category", value: item.system.category });
      if (item.system.craftingCheck) badges.push({ label: "Crafting Check", value: item.system.craftingCheck });
      if (item.system.result) badges.push({ label: "Result", value: item.system.result });
      if (itemCost) badges.push({ label: "Cost", ...itemCost });
    } else if ((item.type === "effect" || item.type === "condition") && item.system.duration?.unit) {
      const { value, unit, expiry } = item.system.duration;
      const effectsConfig = CONFIG.PTU.data.effects;
      const unitKey = effectsConfig.durationUnitOptions[unit];
      const unitLabel = unitKey ? game.i18n.localize(unitKey) : unit;
      let durationValue;
      if (["unlimited", "encounter"].includes(unit)) {
        durationValue = unitLabel;
      } else {
        durationValue = `${value ?? 0} ${unitLabel}`;
        if (unit === "rounds" && expiry) {
          const expiryKey = effectsConfig.expiryOptions[expiry];
          const expiryLabel = expiryKey ? game.i18n.localize(expiryKey) : expiry;
          durationValue = `${durationValue} (${expiryLabel})`;
        }
      }
      badges.push({ label: "Duration", value: durationValue });
    }

    if (["move", "ability", "pokeedge"].includes(item.type) && item.system.tutorSlotCost > 0) {
      badges.push({ label: "Tutor Slots", value: item.system.tutorSlotCost });
    }
    if (["feat", "edge"].includes(item.type) && item.system.free) {
      badges.push({ label: "Free", value: "Yes" });
    }

    const prerequisites = item.resolvedPrerequisites ?? item.system.prerequisites;
    if (prerequisites?.length) {
      badges.push({
        label: game.i18n.localize("ITEM.Prerequisites"),
        value: prerequisites.join(", "),
      });
    }

    const usePP = Boolean(game.settings.get("ptu", "variant.usePP"));
    const ppTypes = new Set(["move", "ability", "contestmove", "feat", "spiritaction"]);
    if (usePP && ppTypes.has(item.type) && item.effectivePpCost !== undefined && item.effectivePpCost !== null) {
      badges.push({ label: "PP Cost", value: item.effectivePpCost });
    } else if (item.system.frequency?.type) {
      const freq = CONFIG.PTU.data.frequencies[item.system.frequency.type];
      if (freq) {
        const label = game.i18n.localize(freq.label);
        const max = item.system.frequency.max;
        badges.push({
          label: "Freq",
          value: freq.limited && max > 1 ? `${label} x${max}` : label,
        });
      }
    }

    const actionCostIcons = buildActionCostIcons(item.system.actionCost);
    if (actionCostIcons.length) {
      badges.push({
        label: "Action",
        actionCostIcons,
      });
    }
    return badges;
  }

  _onRender(context, options) {
    super._onRender(context, options);

    if (this.item.type === "move" && this.item.system.type) {
      const typeKey = this.item.system.type.toLowerCase();
      this.element.style.setProperty("--ptu-type-color", `var(--type-color-${typeKey})`);
      this.element.dataset.moveType = typeKey;
    } else {
      this.element.style.removeProperty("--ptu-type-color");
      delete this.element.dataset.moveType;
    }

    if (this._dropZoneElement !== this.element) {
      bindDropZone(this.element, this._onDropBound);
      this._dropZoneElement = this.element;
    }
  }

  async _onDropItemData(event) {
    if (!this.isEditable) return;
    let data;
    try {
      data = JSON.parse(event.dataTransfer?.getData("text/plain") ?? "");
    } catch {
      return;
    }
    if (data?.type === "pokedollar" && ["item", "pokeball"].includes(this.item.type)) {
      const amount = parseInt(data.data?.amount);
      if (amount) await this.item.update({ "system.cost": amount });
    } else if (data?.type === "Item" && data.uuid) {
      const dropped = await fromUuid(data.uuid);
      if (dropped && ["effect", "condition"].includes(dropped.type)) {
        await this.item.update({ "system.referenceEffect": dropped.uuid });
      }
    }
  }

  _onSubmitForm(formConfig, event) {
    normalizeEmptyTagify(this.form ?? this.element);
    return super._onSubmitForm(formConfig, event);
  }

  static async #onSubmitForm(_event, _form, formData) {
    if (!this.isEditable) return;

    const expanded = foundry.utils.expandObject(formData.object);

    for (const field of ["prerequisites", "keywords"]) {
      const value = expanded.system?.[field];
      if (typeof value === "string") {
        expanded.system[field] = parseTagList(value);
      } else if (Array.isArray(value)) {
        expanded.system[field] = value.map(s => s?.value ?? s).filter(Boolean);
      }
    }

    if (expanded.system?.slug !== undefined && expanded.system.slug !== this.item.system.slug) {
      expanded.system.slug = sluggify(expanded.system.slug);
    }

    if (expanded.system?.ingredients && !Array.isArray(expanded.system.ingredients)) {
      const existing = foundry.utils.deepClone(this.item.system.ingredients ?? []);
      expanded.system.ingredients = existing.map((ing, idx) => {
        const patch = expanded.system.ingredients[idx];
        return patch ? { ...ing, ...patch, quantity: Number(patch.quantity ?? ing.quantity) || 0 } : ing;
      });
    }

    if (expanded.system?.frequency?.ppCost === "") expanded.system.frequency.ppCost = null;
    if (expanded.flags?.ptu?.abilityChosen === "") {
      delete expanded.flags.ptu.abilityChosen;
      expanded.flags.ptu["-=abilityChosen"] = null;
    }

    await this.item.update(expanded);
  }

  static async #onUseItem(event, _target) {
    await this.item.use?.({ event });
  }

  static async #onResetEOT(_event, _target) {
    if (this.item.flags?.ptu?.eot) {
      await this.item.update({ "flags.ptu.-=eot": null });
    }
  }

  static async #onClearReferenceEffect(_event, _target) {
    if (!this.isEditing) return;
    await this.item.update({ "system.referenceEffect": "" });
  }

  static async #onAddActivity(_event, _target) {
    const options = Object.entries(ACTIVITY_TYPES)
      .map(([key, cfg]) => `<option value="${key}">${game.i18n.localize(cfg.label)}</option>`)
      .join("");
    const type = await DialogV2.prompt({
      window: { title: game.i18n.localize("PTU.Activity.AddTitle") },
      content: `<div class="form-group"><label>${game.i18n.localize("PTU.Activity.Type")}</label><select name="type">${options}</select></div>`,
      ok: {
        label: game.i18n.localize("ITEM.AddButton"),
        callback: (_event, button) => button.form.elements.type.value,
      },
      rejectClose: false,
    });
    if (!type || !ACTIVITY_TYPES[type]) return;

    const id = foundry.utils.randomID();
    const existing = this.item.system.activities ? [...this.item.system.activities] : [];
    const maxSort = existing.reduce((max, a) => Math.max(max, a.sort ?? 0), 0);
    await this.item.update({
      [`system.activities.${id}`]: {
        _id: id,
        type,
        name: "",
        slug: "",
        sort: maxSort + 100,
        consumption: { targets: [] },
      },
    });
    PTUActivitySheet.open(this.item, id);
  }

  static #onEditActivity(_event, target) {
    const id = target.dataset.activityId;
    if (!id) return;
    PTUActivitySheet.open(this.item, id);
  }

  static async #onUseActivity(event, target) {
    const id = target.dataset.activityId;
    const activity = id ? this.item.system.activities?.get(id) : null;
    if (!activity) return;
    await activity.use({ event });
  }

  static async #onDuplicateActivity(_event, target) {
    const id = target.dataset.activityId;
    const activity = id ? this.item.system.activities?.get(id) : null;
    if (!activity) return;
    const newId = foundry.utils.randomID();
    const clone = activity.toObject(true);
    clone._id = newId;
    clone.name = clone.name ? `${clone.name} (Copy)` : "";
    clone.slug = "";
    clone.sort = (clone.sort ?? 0) + 10;
    await this.item.update({ [`system.activities.${newId}`]: clone });
  }

  static async #onDeleteActivity(_event, target) {
    const id = target.dataset.activityId;
    if (!id) return;
    const ForcedDeletion = foundry.data.operators?.ForcedDeletion;
    await this.item.update(
      ForcedDeletion
        ? { [`system.activities.${id}`]: new ForcedDeletion() }
        : { [`system.activities.-=${id}`]: null }
    );
  }

  static async #onMoveActivityUp(_event, target) {
    await PTUItemSheetV2.#reorderActivity.call(this, target.dataset.activityId, -1);
  }

  static async #onMoveActivityDown(_event, target) {
    await PTUItemSheetV2.#reorderActivity.call(this, target.dataset.activityId, 1);
  }

  static async #reorderActivity(id, delta) {
    if (!id || !this.item.system.activities) return;
    const list = [...this.item.system.activities];
    const index = list.findIndex(a => a.id === id);
    const swapIndex = index + delta;
    if (index < 0 || swapIndex < 0 || swapIndex >= list.length) return;
    const temp = list[index];
    list[index] = list[swapIndex];
    list[swapIndex] = temp;
    const updates = {};
    list.forEach((a, idx) => {
      updates[`system.activities.${a.id}.sort`] = idx * 100;
    });
    await this.item.update(updates);
  }

  static async #onAddIngredient(_event, _target) {
    const ingredients = foundry.utils.deepClone(this.item.system.ingredients ?? []);
    ingredients.push({ name: "", quantity: 1 });
    await this.item.update({ "system.ingredients": ingredients });
  }

  static async #onRemoveIngredient(_event, target) {
    const index = Number(target.dataset.index ?? NaN);
    if (!Number.isInteger(index)) return;
    const ingredients = foundry.utils.deepClone(this.item.system.ingredients ?? []);
    ingredients.splice(index, 1);
    await this.item.update({ "system.ingredients": ingredients });
  }
}
