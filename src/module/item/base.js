import { RuleElements } from "../rules/index.js";
import { processGrantDeletions } from "../rules/rule-element/grant-item/helper.js";
import { dispatchReminders, dispatchRuleHook, dispatchRuleHookAsync } from "../rules/helpers.js";
import { sluggify } from "../../util/misc.js"
import { ActivityChoiceDialog } from "../activity/choice-dialog.js";
import { initializeActivitiesForSource } from "../activity/migration-helper.js";

const IGNORED_CONTENT_KEYS = new Set([
  "_id", "sort", "folder", "ownership", "type", "effects",
  "system.enabled", "system.origin", "system.quantity", "system.free",
  "system.notes", "system.useCount", "system.stab", "system.damageBonus",
  "system.expired", "system.target", "system.context", "system.badge",
  "system.value", "system.active", "system.owned",
]);

function hasContentChange(changed) {
  for (const key of Object.keys(foundry.utils.flattenObject(changed))) {
    if (
      key.startsWith("flags.")
      || key.startsWith("_stats.")
      || key.startsWith("system.schema")
      || key.startsWith("system.start")
    ) {
      continue;
    }
    if (IGNORED_CONTENT_KEYS.has(key)) continue;
    return true;
  }
  return false;
}

class PTUItem extends Item {

  get sourceId() {
    return this.flags?.core?.sourceId ?? undefined;
  }

  get schemaVersion() {
    return Number(this.system.schemaInfo?.version ?? this.system.schema?.version) || null;
  }

  get slug() {
    if (this.system.slug) return this.system.slug;
    const baseName = this.name.replace(/\s*\[[^\]]*\]\s*$/, "").trim();
    const contentSet = this.system.contentSet;
    const suffix = contentSet ? (CONFIG.PTU.contentSets?.[contentSet]?.suffix ?? "") : "";
    return sluggify(baseName) + suffix;
  }

  get grantedBy() {
    // return this.flags.ptu.grantedBy ? this.actor?.items.get(this.flags.ptu.grantedBy.id) : null;
    const id = this.flags.ptu.grantedBy?.id ?? "";
    return ((id === this.id) ? null : (this.actor?.items.get(id) ?? null));
  }

  get grantedBySameType() {
    return this.grantedBy?.type === this.type;
  }

  get isGranted() {
    return Boolean(this.grantedBy);
  }

  get nestedItems() {
    return (this.grants ?? []).filter((g) => g.type === this.type);
  }

  _mergeNestedItems(primary) {
    const seen = new Set();
    const combined = [];
    for (const item of [...primary, ...(this.grants ?? []).filter((g) => g.type === this.type)]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      combined.push(item);
    }
    return combined.sort((a, b) => (a.sort || 0) - (b.sort || 0));
  }

  get isNestedInParent() {
    return this.grantedBySameType && this.type !== "condition";
  }

  prepareSiblingData() {
    const itemGrants = this.flags?.ptu?.itemGrants;
    if (!itemGrants || !this.actor) {
      this.grants = [];
      return;
    }
    this.grants = Object.values(itemGrants)
      .flatMap((grant) => {
        if (!grant?.id || grant.id === this.id) return [];
        const granted = this.actor.items.get(grant.id);
        return granted ? [granted] : [];
      })
      .sort((a, b) => (a.sort || 0) - (b.sort || 0));
  }

  get isWeatherEffect() {
    return !!this.flags?.ptu?.weatherEffect;
  }

  get isMassApplyEffect() {
    return !!this.flags?.ptu?.massApplyEffect;
  }

  get hasAutomation() {
    return this.rules.length > 0 && this.rules.some((rule) => !rule.ignored);
  }

  get notAutomated() {
    return ![undefined, "completed", "no-automation-needed"].includes(this.flags?.ptu?.automationStatus);
  }

  get realId() {
    return this.id;
  }

  get rollOptions() {
    return this.flags.ptu?.rollOptions;
  }

  static migrateData(source) {
    initializeActivitiesForSource(source);
    return super.migrateData(source);
  }

  get hasActivities() {
    return Boolean(this.system?.activities);
  }

  get visibleActivities() {
    if (!this.system?.activities) return [];
    return this.system.activities.visible;
  }

  get rollable() {
    return this.visibleActivities.some(a => ["attack", "statusAttack", "capture"].includes(a.type));
  }

  get hasOwnCooldown() {
    const usePP = game.settings.get("ptu", "variant.usePP");
    const freq = this.system.frequency?.type ? CONFIG.PTU.data.frequencies[this.system.frequency.type] : null;
    if (!freq) return false;
    if (freq.eot && (this.flags.ptu?.eot ?? 0) > 0) return true;
    if (!usePP && freq.limited && (this.flags.ptu?.used ?? 0) >= Math.max(1, this.system.frequency.max ?? 1)) return true;
    if (usePP && this.effectivePpCost > (this.actor?.system?.pp?.value ?? 0)) return true;
    return false;
  }

  get onCooldown() {
    if (this.hasOwnCooldown) return true;

    if (this.hasActivities) {
      const visible = this.visibleActivities;
      if (visible.length > 0 && visible.every(a => a.onCooldown)) return true;
    }
    return false;
  }

  /** Effective PP cost for this item under the PP Variant rule. */
  get effectivePpCost() {
    if (!this.system.frequency) return 0;
    if (this.system.frequency.ppCost !== null && this.system.frequency.ppCost !== undefined) return Number(this.system.frequency.ppCost);
    // Auto-calculate from frequency
    const freqType = this.system.frequency?.type;
    const maxUses = Math.max(1, this.system.frequency?.max || 1);
    if (this.system.isStruggle) return 0;
    switch (freqType) {
      case "daily": return Math.floor(24 / maxUses);
      case "scene": return Math.floor(12 / maxUses);
      case "at-will": return this.type === "move" ? 1 : 0;
      default: return 0;
    }
  }

  get usable() {
    if (!this.actor) return false;
    if (["effect", "condition", "species", "recipe"].includes(this.type)) return false;
    if (this.hasActivities) return this.visibleActivities.length > 0;
    return this.system.frequency?.type !== "static";
  }

  get canStack() {
    return false;
  }

  get showInTokenPanel() {
    return this.flags.ptu?.showInTokenPanel ?? false;
  }

  get range() {
    return this.system.range?.split(",").map(r => r.trim()) ?? [];
  }

  get referenceEffect() {
    return this.system.referenceEffect ?? null;
  }

  get isClass() {
    return this.img.includes("class");
  }

  get enabled() {
    return !!(this.system.enabled ?? true)
  }

  get frequency() {
    if (!this.system.frequency?.type) return null;
    const freq = CONFIG.PTU.data.frequencies[this.system.frequency.type];
    let fq = game.i18n.localize(freq?.label ?? "");
    if (freq?.limited && (this.system.frequency.max ?? 1) > 1) fq += ` ×${this.system.frequency.max}`;
    if (this.system.actionCost.rapid || this.system.actionCost.shift || this.system.actionCost.free || this.system.actionCost.extended) {
      fq += " - " + ["standard", "rapid", "shift", "free", "extended"].filter(at=>this.system.actionCost[at]).map(at => game.i18n.localize(CONFIG.PTU.data.actionCosts[at]?.label)).join(" + ")
    }
    return fq || null;
  }

  get linkHtml() {
    return this.toAnchor({ name: this.name })?.outerHTML ?? "";
  }

  canStackWith(otherItem) {
    if (!otherItem) return false;
    if (this.type !== otherItem.type) return false;
    if (this.slug !== otherItem.slug) return false;
    if (!this.canStack || !otherItem.canStack) return false;
    const thisCopy = foundry.utils.flattenObject(foundry.utils.deepClone(this.toObject()));
    const otherCopy = foundry.utils.flattenObject(foundry.utils.deepClone(otherItem.toObject()));
    // remove fields not in consideration
    const ignoredKeys = [
      "_id",
      "sort",
      "folder",
      "ownership",
      "_stats",
      "system.quantity",
      "system.category",
      "flags.core.sourceId",
      "flags.ptu.automationStatus",
      "flags.ptu.devNote",
      "flags.ptu.showInTokenPanel"
    ];
    const ignoreObjects = [
      "_stats.",
      "ownership.",
      "system.schema.",
      "system.schemaInfo.",
      "system.source."
    ]
    for (const copy of [thisCopy, otherCopy]) {
      for (const key of ignoredKeys) {
        delete copy[key];
      }
      for (const key of Object.keys(copy)) {
        if (ignoreObjects.some(prefix => key.startsWith(prefix))) {
          delete copy[key];
        }
      }
    }
    console.log("comparing", { thisCopy, otherCopy })
    return foundry.utils.equals(thisCopy, otherCopy);
  }

  /**
     * Render a rich tooltip for this item.
     * @param {EnrichmentOptions} [enrichmentOptions={}]  Options for text enrichment.
     * @returns {Promise<{content: string, classes: string[]}>|null}
     */
  async richTooltip(enrichmentOptions={}) {
    return {
      content: (await this._buildEmbedHTML(this, enrichmentOptions))?.outerHTML ?? "",
      classes: ["ptu-tooltip"]
    };
  }

  /** Change state of whether items automation should be enabled or disabled. If called
     *  without argument, toggles between on and off.
     * @param newState
     * @return {Promise<abstract.Document|*>}
     */
  async toggleEnableState(newState = !this.enabled) {
    await this.update({ "system.enabled": newState })
    // Reevaluation of GrantItem rules is handled in _onUpdate.
  }

  /** @override */
  prepareBaseData() {
    this.flags.ptu = foundry.utils.mergeObject({ rulesSelections: {} }, this.flags.ptu ?? {});

    const itemRollOptions = {
      [`item:id:${this._id}`]: true,
      [`item:slug:${this.slug}`]: true,
      [`item:type:${this.type}`]: true,
      [`${this.type}:${this.slug}`]: true,
    }

    if (this.enabled) itemRollOptions[`item:enabled`] = true;

    // Reset transient keyword data each preparation to prevent accumulation
    this._keywordRuleSources = [];
    this._keywordEffectTexts = [];

    for (const kw of this.system.keywords ?? []) {
      itemRollOptions[`item:keyword:${sluggify(kw)}`] = true;

      for (const page of CONFIG.PTU.keywordPages?.get(sluggify(kw)) ?? []) {
        if (page.system.rules?.length > 0) {
          this._keywordRuleSources.push(...page.system.rules);
        }
        if (page.text.content) {
          this._keywordEffectTexts.push(page.text.content);
        }
      }
    }

    this.flags.ptu = foundry.utils.mergeObject(this.flags.ptu ?? {}, {
      rollOptions: {
        all: {...itemRollOptions},
        item: {...itemRollOptions},
      }
    });
  }

  /** @override */
  _initialize() {
    this.rules = [];
    super._initialize();
  }

  /** @override */
  async delete(context) {
    if (this.actor) {
      await this.actor.deleteEmbeddedDocuments("Item", [this._id], context);
      return this;
    }
    return super.delete(context);
  }

  get fullEffectText() {
    const keywordTexts = this._keywordEffectTexts ?? [];
    let effect = this.system?.effect ?? "";
    if (keywordTexts.length > 0) {
      if (effect) effect += "\n<hr/>\n";
      effect += keywordTexts.join("\n<hr/>\n");
    }
    return effect;
  }

  /** @override */
  async _buildEmbedHTML(config, options = {}) {
    options = { ...options, _embedDepth: options._embedDepth + 1, relativeTo: this };
    const _keywordTexts = this._keywordEffectTexts ?? [];
    const effect = this.fullEffectText;
    if (!effect) return document.createElement("div");
    const {
      secrets = options.secrets,
      documents = options.documents,
      links = options.links,
      rolls = options.rolls,
      embeds = options.embeds
    } = config;
    foundry.utils.mergeObject(options, { secrets, documents, links, rolls, embeds });
    const enrichedPage = await foundry.applications.ux.TextEditor.implementation.enrichHTML(effect, options);
    const container = document.createElement("div");
    container.innerHTML = enrichedPage;
    return container;
  }

  /**
     * Retrieve all roll option from the requested domains. Micro-optimized in an excessively verbose for-loop.
     * @param domains The domains of discourse from which to pull options. Always includes the "all" domain.
     */
  getRollOptions(domains = []) {
    if (!Array.isArray(domains)) domains = [domains];
    const withAll = Array.from(new Set(["all", ...domains]));
    const { rollOptions } = this;
    const toReturn = new Set();

    for (const domain of withAll) {
      for (const [option, value] of Object.entries(rollOptions[domain] ?? {})) {
        if (value) toReturn.add(option);
      }
    }

    return Array.from(toReturn).sort();
  }

  /**
     * Retrieve additional roll options that are based on the interaction between this item and a target.
     * For example, a move which is super effective against the target would want to include an additional
     * "super-effective" roll option when calculating damage.
     * 
     * These should be VERY minimal, since we don't want to constantly have to recalculate things if they
     * don't actually depend on the target or affect a roll.
     */
  getRollOptionsWithTarget(target, _domains = []) {
    return [];
  }

  /** @override */
  getRollData() {
    return { actor: this.actor, item: this };
  }

  _updateIcon({ source, update } = { source: undefined, update: false }) {
    source ??= foundry.utils.duplicate(this);

    let required = false;
    source.img ||= `/systems/ptu/static/css/images/icons/${source.type}_icon.png`
    if (source.img == "icons/svg/item-bag.svg" || source.img == "icons/svg/mystery-man.svg") {
      if (source.type == "move") {
        source.img = CONFIG.PTU.data.typeEffectiveness[source.system.type.titleCase()].images.icon;
      }
      else if (source.type == "contestmove") {
        source.img = `/systems/ptu/static/css/images/types2/${source.system.type}IC_Icon.png`;
      }
      else {
        source.img = `/systems/ptu/static/css/images/icons/${source.type}_icon.png`;
      }
      required = true;
    }

    if (update && required) return this.update(source);
    return source;
  }

  /** @override */
  prepareActorData() {
    const { actor } = this;
    if (!actor) return;
    const slug = this.slug;
    actor.rollOptions.all[`${this.type}:${slug}`] = true;
  }

  /** @override */
  static async createDocuments(data = [], context = {}) {
    const sources = data.map((d) => (d instanceof PTUItem ? d.toObject() : d));

    const actor = context.parent;
    if (!actor) return super.createDocuments(sources, context);

    const validTypes = actor.allowedItemTypes;
    const items = [];
    const outputSources = [];

    for (const source of sources) {
      if (!validTypes.includes(source.type)) {
        ui.notifications.error(`PTU | ${source.type.capitalize()}s cannot be added to ${actor.name}`);
        return [];
      }

      if (!(context.keepId || context.keepEmbeddedIds)) {
        source._id = foundry.utils.randomID();
      }

      if (source.system.stackSlugs) source.system.slug = sluggify(source.name + foundry.utils.randomID());

      const item = new CONFIG.Item.documentClass(source, { parent: actor });

      if (item.type === "condition") {
        const existing = actor.itemTypes.condition.find(c => c.slug === sluggify(item.name.replaceAll(/\d/g, '')));
        if (existing) {
          if (existing.system.value.isValued) existing.increase();
          continue;
        }
      }

      items.push(item);
      outputSources.push(item._source);
    }

    if (!context.keepId) context.keepId = true;

    const getSimpleGrants = async (item) => {
      const granted = (await item.createGrantedItems?.({ size: context.parent?.size })) ?? [];
      if (!granted.length) return [];
      const reparented = granted.map(
        (i) =>
          (i.parent
            ? i
            : new CONFIG.Item.documentClass(i._source, { parent: actor }))
      );
      return [...reparented, ...(await Promise.all(reparented.map(getSimpleGrants))).flat()];
    };

    const promiseOutput = await Promise.all(items.map(async item => {
      const grants = await getSimpleGrants(item);
      if (grants.length) return grants;
      return [];
    }))
    items.push(...promiseOutput.flat());

    for (const item of items) {
      item.prepareActorData?.();

      const itemSource = (() => {
        if (item.type !== "condition") return item._source;

        const existing = actor.itemTypes.condition.find(c => c.slug === sluggify(item.name));
        if (existing) {
          return existing._source;
        }
        return item._source
      })();

      const rules = item.prepareRuleElements();
      for (let i = 0; i < rules.length; i++) {
        const ruleSource = itemSource.system.rules[i];
        await rules[i].preCreate?.({ itemSource, ruleSource, pendingItems: outputSources, context });
      }
    }

    if (game.combat && outputSources.some(i => i.type === "condition" && sluggify(i.name) === "fainted")) {
      const combatant = game.combat.getCombatantByActor(actor)
      if (combatant && !combatant.defeated) await combatant.update({ defeated: true })
    }

    return super.createDocuments(outputSources, context);
  }

  /** @override */
  static async deleteDocuments(ids = [], context = {}) {
    ids = Array.from(new Set(ids));
    const actor = context.parent;
    if (actor) {
      const items = ids.flatMap((id) => actor.items.get(id) ?? []);

      // Prevent UI deletion of items applied by the Weather system
      if (!context.weatherEffect) {
        for (const item of [...items]) {
          if (item.flags?.ptu?.weatherEffect) {
            ui.notifications.warn(`${item.name} cannot be deleted because it is applied by the Weather system.`);
            items.splice(items.indexOf(item), 1);
          }
        }
      }

      // Prevent UI deletion of items applied by a MassApplyEffect rule element
      if (!context.massApplyEffect) {
        for (const item of [...items]) {
          if (item.flags?.ptu?.massApplyEffect) {
            ui.notifications.warn(`${item.name} cannot be deleted because it is applied by a Mass Apply Effect.`);
            items.splice(items.indexOf(item), 1);
          }
        }
      }

      for (const item of [...items]) {
        for (const rule of item.rules) {
          await rule.preDelete?.({ pendingItems: items, context });
        }

        await processGrantDeletions(item, items);
      }
      if (game.combat && items.some(i => i.type === "condition" && i.slug === "fainted")) {
        const combatant = game.combat.getCombatantByActor(actor)
        if (combatant && combatant.defeated) await combatant.update({ defeated: false })
      }

      ids = Array.from(new Set(items.map((i) => i._id)).filter((id) => actor.items.has(id)));
    }
    return super.deleteDocuments(ids, context);
  }

  /** @override */
  async _preCreate(data, options, user) {
    await super._preCreate(data, options, user);

    this._source.system.rules = this._source.system.rules.filter((r) => !r.removeUponCreate);

    if (game.settings.get("ptu", "devMode")) {
      this.updateSource({ "system.contentSet": CONFIG.PTU.LATEST_CONTENT_SET, "system.source.value": "PTR Compendiums" });
    }
  }

  /** @override */
  async _preUpdate(changed, options, user) {
    // Track non-flag edits separately from _stats.modifiedTime so routine flag
    // writes (used, eot, grants, exclusions) do not flag items as customized.
    if (
      !this.pack
      && !options?.skipContentModified
      && (this._stats?.compendiumSource || this.flags?.core?.sourceId)?.startsWith("Compendium.")
      && hasContentChange(changed)
    ) {
      foundry.utils.setProperty(changed, "flags.ptu.lastContentModified", Date.now());
    }

    await dispatchRuleHookAsync(this.rules, "preUpdate", changed);

    await super._preUpdate(changed, options, user);
  }

  /** @override */
  _onUpdate(changed, options, userId) {
    super._onUpdate(changed, options, userId);
    if (!(this.actor && game.user.id === userId)) return;

    // When system.enabled changes on an item that has reevaluateOnUpdate GrantItem rules,
    // trigger an actor update so processPreUpdateActorHooks can retract or re-grant.
    if (foundry.utils.hasProperty(changed, "system.enabled")) {
      const hasReevaluatingGrant = this.rules.some(
        (r) => r instanceof RuleElements.builtin.GrantItem && r.reevaluateOnUpdate
      );
      if (hasReevaluatingGrant) {
        this.actor.update({ "system.timestamp": Date.now() });
      }
    }
  }

  /** @override */
  _onCreate(data, options, userId) {
    super._onCreate(data, options, userId);
    if (!(this.actor && game.user.id === userId)) return;

    this.actor.reset();
    const actorUpdates = {};
    dispatchRuleHook(this.rules, "onCreate", actorUpdates);

    const updateKeys = Object.keys(actorUpdates);
    if (updateKeys.length > 0 && !updateKeys.every(k => k === "_id")) this.actor.update(actorUpdates);

    // Reminders for newly-created items (e.g., gaining a condition)
    if (this.type === "condition") {
      const domains = ["gained", `condition:${this.slug}`, `condition:${this.id}`];
      dispatchReminders({
        affects: "target",
        origin: this.actor,
        target: this.actor,
        item: this,
        domains,
        options: [],
        roll: null,
      });
    }
  }

  /** @override */
  _onDelete(options, userId) {
    super._onDelete(options, userId);
    if (!(this.actor && game.user.id === userId)) return;

    const actorUpdates = {};
    dispatchRuleHook(this.rules, "onDelete", actorUpdates);

    const updateKeys = Object.keys(actorUpdates);
    if (updateKeys.length > 0 && !updateKeys.every(k => k === "_id")) this.actor.update(actorUpdates);
  }

  prepareRuleElements(options = {}) {
    if (!this.actor) throw new Error("PTU | Item must have an actor to prepare rule elements");
    if (!this.actor.canHostRuleElements) return (this.rules = []);

    const baseRules = RuleElements.fromOwnedItem(this, options);

    // Instantiate rule elements sourced from matched keyword pages
    const keywordSources = this._keywordRuleSources ?? [];
    const keywordStartIndex = this.system.rules.length;
    const keywordRules = [];
    for (const [i, source] of keywordSources.entries()) {
      const rule = RuleElements.fromSource(source, this, { ...options, sourceIndex: keywordStartIndex + i });
      if (!rule) continue;
      keywordRules.push(rule);
    }

    this.rules = [...baseRules, ...keywordRules];

    // If an unresolved ChoiceSet requires a selection, suppress sibling rule instances without mutating source data
    if (this.rules.some((r) => r.suppressSiblingRules)) {
      for (const rule of this.rules) {
        rule.ignored = true;
      }
    }

    return this.rules;
  }

  /**
     * If this item has a bind/drain AP cost and at least one ApplyEffect rule element,
     * register a synthetic origin-side construct so the pipeline automatically creates
     * the AP Effect alongside any apply-effects when they fire.
     */
  _prepareAPSynthetics() {
    if (!this.actor?.synthetics?.applyEffects) return;

    const apEntries = [];
    const seen = new Set();
    const addEntry = (cost, type) => {
      if (!cost || !["bind", "drain"].includes(type)) return;
      const key = `${type}:${cost}`;
      if (seen.has(key)) return;
      seen.add(key);
      apEntries.push({ cost, type });
    };

    if (this.system.ap?.cost) {
      addEntry(Number(this.system.ap.cost), this.system.ap.type);
    }
    if (this.system.activities) {
      for (const activity of this.system.activities) {
        for (const target of activity.consumption?.targets ?? []) {
          if (target.type === "ap") {
            addEntry(target.resolveCost(activity.getRollData()), target.target || "use");
          }
        }
      }
    }
    if (apEntries.length === 0) return;

    const { ApplyEffect } = RuleElements.builtin;
    const selectors = [];
    let anyLinked = false;
    for (const rule of this.rules) {
      if (!(rule instanceof ApplyEffect)) continue;
      if (rule.ignored) continue;
      const resolvedSelectors = (rule.selectors ?? [])
        .map(s => rule.resolveInjectedProperties(s))
        .filter(s => !!s);
      selectors.push(...resolvedSelectors);
      if (rule.linked) anyLinked = true;
    }
    if (selectors.length === 0) return;

    const item = this;
    const uniqueSelectors = [...new Set(selectors)];
    for (const { cost, type } of apEntries) {
      const linked = anyLinked && type === "bind";
      const construct = async () => {
        const effectData = {
          name: `${type === "bind" ? "Bind" : "Drain"} ${cost} AP: ${item.name}`,
          type: "effect",
          img: "systems/ptu/static/css/images/icons/effect_debuff_icon.png",
          system: {
            rules: [{
              key: "ActionPoint",
              drainedValue: type === "drain" ? cost : 0,
              boundValue: type === "bind" ? cost : 0,
            }],
          },
        };
        if (linked) foundry.utils.setProperty(effectData, "flags.ptu.linked", true);
        return effectData;
      };

      for (const selector of uniqueSelectors) {
        const synthetics = (this.actor.synthetics.applyEffects[selector] ??= {});
        (synthetics.origin ??= []).push(construct);
      }
    }
  }

  async refreshFromCompendium() {
    if (!this.isOwned) return ui.notifications.error("PTU | Item must be owned to refresh from compendium");

    if (!this.sourceId?.startsWith("Compendium.")) {
      console.warn("PTU | Item must be from a compendium to refresh from compendium");
      return;
    }

    const currentSource = this.toObject();
    const latestSource = (await fromUuid(this.sourceId))?.toObject();
    if (!latestSource) return ui.notifications.error("PTU | Could not find latest source for item");
    else if (latestSource.type !== this.type) return ui.notifications.error("PTU | Item type must match latest source type");

    const updatedImage = currentSource.img.endsWith(".svg") ? latestSource.img : currentSource.img;
    const updates = {
      img: updatedImage,
      system: latestSource.system,
    }

    if (this.type === "item") {
      // Preserve the current quantity
      const { quantity } = currentSource.data;
      updates.system.quantity = quantity;
    }

    await this.update(updates, { diff: false, recursive: false, skipContentModified: true });
    ui.notifications.info(`PTU | Item ${this.name} updated from compendium`);
  }

  isUsageProhibited({ notify = true, skipAP = false } = {}) {
    if (!this.actor) return false;
    if (this.actor.isUsageProhibited({ notify })) return true;
    const rollOptions = new Set(Object.keys(this.actor?.flags?.ptu?.rollOptions?.all ?? {}));
    if (rollOptions.has("condition:disabled") && rollOptions.has(`condition:disabled:${this.slug}`)) {
      if (notify) ui.notifications.warn("PTU.Action.DisabledMove", { localize: true });
      return true;
    }

    if (!skipAP) {
      const ap = this.system.ap;
      if (ap?.cost > 0) {
        const actorAP = this.actor.system.ap;
        if (actorAP !== undefined && actorAP !== null) {
          const available = Number(actorAP.value) || 0;
          if (ap.cost > available) {
            if (notify) ui.notifications.warn(game.i18n.format("PTU.Action.InsufficientAP", { cost: ap.cost, available }));
            return true;
          }
        }
      }
    }

    return false;
  }

  async use(options = {}) {
    if (!this.actor) return;

    if (options.activityId) {
      const activity = this.system.activities?.get(options.activityId);
      if (!activity) return;
      return await activity.use(options);
    }

    if (this.hasActivities) {
      const visible = this.visibleActivities;
      if (visible.length === 0) {
        if (this.system.frequency?.type === "static" && (this.system.activities?.size ?? 0) === 0) {
          return undefined;
        }
        if ((this.system.activities?.size ?? 0) > 0) {
          if (options.notify !== false) {
            ui.notifications.warn("PTU.Activity.Warning.NotAvailable", { localize: true });
          }
          return undefined;
        }
        return await this.sendToChat();
      }
      if (visible.length === 1) {
        return await visible[0].use(options);
      }
      const chosen = await ActivityChoiceDialog.create(this);
      if (!chosen) return undefined;
      return await chosen.use(options);
    }

    if (this.isUsageProhibited()) return;
    return await this.sendToChat();
  }

  /**
     * For bind/drain AP costs on items with no ApplyEffect rule elements, create the
     * AP Effect directly on the actor (the pipeline cannot do it without a selector).
     */
  async _applyAPEffectIfNeeded() {
    const ap = this.system.ap;
    if (!ap?.cost || !["bind", "drain"].includes(ap?.type)) return;

    const { ApplyEffect } = RuleElements.builtin;
    if (this.rules.some(r => r instanceof ApplyEffect)) return; // handled via synthetics

    await this.actor.createEmbeddedDocuments("Item", [{
      name: `AP: ${this.name}`,
      type: "effect",
      img: this.img,
      system: {
        rules: [{
          key: "ActionPoint",
          drainedValue: ap.type === "drain" ? ap.cost : 0,
          boundValue: ap.type === "bind" ? ap.cost : 0,
        }],
      },
    }]);
  }

  async consume() {
    // if the user is in combat, and the item has a frequency of EOT, Scene, or Daily, then we want to mark the item as used for the current turn
    // and increment the number of uses if the frequency is Scene or Daily
    const updates = {};
    const freq = CONFIG.PTU.data.frequencies[this.system.frequency?.type];
    if (game.combat?.active && freq?.eot) {
      updates["flags.ptu.eot"] = 2;
    }

    // PP deduction (PP Variant rule)
    if (game.settings.get("ptu", "variant.usePP") && this.actor) {
      const ppCost = this.effectivePpCost;
      if (ppCost > 0) {
        const currentPP = this.actor.system.pp?.value ?? this.actor.system.pp?.max ?? 0;
        await this.actor.update({ "system.pp.value": Math.max(0, currentPP - ppCost) });
      }
    } else if (freq?.limited) {
      updates["flags.ptu.used"] = (this.flags.ptu.used ?? 0) + 1;
    }

    if (Object.keys(updates).length > 0 && !this.flags?.ptu?.phantom) await this.update(updates);

    // AP deduction for "use" mode (immediate spend, no persistent effect needed)
    const ap = this.system.ap;
    if (ap?.cost > 0 && ap?.type === "use" && this.actor?.system?.ap !== undefined) {
      const current = Number(this.actor.system.ap.value) || 0;
      await this.actor.update({ "system.ap.value": Math.max(0, current - ap.cost) });
    }
  }

  async sendToChat() {
    const tags = await (async () => {
      const tags = [];
      if (this.system.frequency?.type) tags.push({ slug: "frequency", label: game.i18n.localize("PTU.Tags.Frequency"), value: this.system.frequency.type });
      if (this.system.range) tags.push({ slug: "range", label: game.i18n.localize("PTU.Tags.Range"), value: this.system.range });
      if (this.system.damageBase) tags.push({ slug: "db", label: game.i18n.localize("PTU.Tags.DB"), value: this.system.damageBase + " DB" });
      return tags;
    })();

    const flavor = await (async () => {
      const typeAndCategoryHeader = (() => {
        if (this.type !== "move") return null;

        const header = document.createElement("div");
        header.classList.add("header-bar");
        header.classList.add("type-category");

        const type = document.createElement("div");
        type.classList.add("type-img");

        const typeImg = document.createElement("img");
        typeImg.src = CONFIG.PTU.data.typeEffectiveness[this.system.type].images.bar;
        type.append(typeImg);

        const category = document.createElement("div");
        category.classList.add("type-img");

        const categoryImg = document.createElement("img");
        categoryImg.src = `/systems/ptu/static/images/svg/types/${this.system.category.toLowerCase()}_bar.svg`;
        category.append(categoryImg);

        header.append(category, type);
        return [header]
      })();

      const header = document.createElement("div");
      header.classList.add("header-bar");
      if (this.img) {
        header.append((() => {
          const img = document.createElement("img");
          img.classList.add("item-img", "item-icon");
          img.src = this.img;
          return img;
        })());
      }
      header.append((() => {
        const h3 = document.createElement("h3");
        h3.classList.add("action");
        h3.innerHTML = this.name;
        return h3;
      })());
      return [header, typeAndCategoryHeader ?? []]
        .flat()
        .map(e => (typeof e === "string" ? e : e.outerHTML))
        .join("");
    })();

    const effect = this.system.effect ? await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.system.effect, { async: true, relativeTo: this }) : null;
    const referenceEffect = this.referenceEffect ? await foundry.applications.ux.TextEditor.implementation.enrichHTML(`@UUID[${foundry.utils.duplicate(this.referenceEffect)}]`, { async: true, relativeTo: this }) : null;

    const chatData = {
      user: game.user._id,
      item: this,
      tags,
      effect,
      referenceEffect
    }

    ChatMessage.create({ content: await foundry.applications.handlebars.renderTemplate(`/systems/ptu/static/templates/chat/chat-items.hbs`, chatData), flavor, flags: { ptu: { origin: { item: this.uuid } } } })
  }

  async onTurnEnd() {
    const updates = {};
    const freq = CONFIG.PTU.data.frequencies[this.system.frequency?.type];
    if ((freq?.eot ?? 0) > 0 && this.flags.ptu?.eot > 0) {
      updates["flags.ptu.eot"] = this.flags.ptu.eot - 1;
    }
    if (this.system.activities) {
      for (const activity of this.system.activities) {
        const aFreq = CONFIG.PTU.data.frequencies[activity.frequency?.type];
        const eot = activity.runtimeFlags?.eot ?? 0;
        if ((aFreq?.eot ?? 0) > 0 && eot > 0) {
          updates[`flags.ptu.activities.${activity.id}.eot`] = eot - 1;
        }
      }
    }
    if (Object.keys(updates).length > 0) await this.update(updates);
  }

  /**
     * Called at the end of a scene, handling end-of-scene cleanup and restoration.
     * 
     * @param {object} config 
     * @param {boolean} config.doUpdates - Whether to apply the updates or just return them.
     */
  async onSceneEnd({ doUpdates = true, actorUpdates = {} } = {}) {
    const update = {};

    if (["eot", "scene"].includes(this.system.frequency?.type)) {
      if (this.flags.ptu?.used > 0) {
        update["flags.ptu.used"] = 0;
      }
      if (this.flags.ptu?.eot) {
        update["flags.ptu.-=eot"] = null;
      }
    }

    if (this.system.activities) {
      for (const activity of this.system.activities) {
        if (!["eot", "scene"].includes(activity.frequency?.type)) continue;
        const flags = activity.runtimeFlags;
        if (flags.used > 0) update[`flags.ptu.activities.${activity.id}.used`] = 0;
        if (flags.eot) update[`flags.ptu.activities.${activity.id}.-=eot`] = null;
      }
    }

    // do end-of-scene rules updates
    for (const rule of this.rules) {
      if (rule.ignored) continue;
      const ruleUpdate = {};
      try {
        rule.onSceneEnd?.(actorUpdates, update, ruleUpdate);
      } catch (error) {
        console.error(`PTU | Failed to execute onSceneEnd on rule element ${rule.key} (${this.name}):`, error);
        continue;
      }
      if (
        Object.keys(ruleUpdate).length > 0 &&
                rule.sourceIndex !== null &&
                rule.sourceIndex < this._source.system.rules.length
      ) {
        update["system.rules"] ??= foundry.utils.deepClone(this._source.system.rules);
        Object.assign(update["system.rules"][rule.sourceIndex], ruleUpdate);
      }
    }

    // apply the updates if there are any
    if (Object.keys(update).length === 0) return;
    if (doUpdates) {
      return this.update(update, { skipContentModified: true });
    }
    return {
      "_id": this.id,
      ...update
    }
  }

  /**
     * Called at the end of a day, handling end-of-day cleanup and restoration.
     * 
     * @param {object} config 
     * @param {boolean} config.doUpdates - Whether to apply the updates or just return them.
     * @param {object} [config.actorUpdates] - Shared actor update accumulator when invoked from PTUActor.
     */
  async onDayEnd({ doUpdates = true, actorUpdates = {} } = {}) {
    const update = {};

    if (["eot", "scene", "daily"].includes(this.system.frequency?.type)) {
      if (this.flags.ptu?.used > 0) {
        update["flags.ptu.used"] = 0;
      }
      if (this.flags.ptu?.eot) {
        update["flags.ptu.-=eot"] = null;
      }
    }

    if (this.system.activities) {
      for (const activity of this.system.activities) {
        if (!["eot", "scene", "daily"].includes(activity.frequency?.type)) continue;
        const flags = activity.runtimeFlags;
        if (flags.used > 0) update[`flags.ptu.activities.${activity.id}.used`] = 0;
        if (flags.eot) update[`flags.ptu.activities.${activity.id}.-=eot`] = null;
      }
    }

    // do end-of-day rules updates
    for (const rule of this.rules) {
      if (rule.ignored) continue;
      const ruleUpdate = {};
      try {
        rule.onDayEnd?.(actorUpdates, update, ruleUpdate);
      } catch (error) {
        console.error(`PTU | Failed to execute onDayEnd on rule element ${rule.key} (${this.name}):`, error);
        continue;
      }
      if (
        Object.keys(ruleUpdate).length > 0 &&
                rule.sourceIndex !== null &&
                rule.sourceIndex < this._source.system.rules.length
      ) {
        update["system.rules"] ??= foundry.utils.deepClone(this._source.system.rules);
        Object.assign(update["system.rules"][rule.sourceIndex], ruleUpdate);
      }
    }

    // apply the updates if there are any
    if (Object.keys(update).length === 0) return;
    if (doUpdates) {
      return this.update(update, { skipContentModified: true });
    }
    return {
      "_id": this.id,
      ...update
    }
  }
}

const PTUItemProxy = new Proxy(PTUItem, {
  construct(_target, args) {
    const subType = args[0]?.system?.subtype;
    if (subType && subType != "item") {
      return new CONFIG.PTU.Item.documentClasses[subType](...args);
    }

    return new CONFIG.PTU.Item.documentClasses[args[0].type](...args);
  }
})

export { PTUItem, PTUItemProxy }