import { getAvailableTypes, sluggify } from "../../../util/misc.js";
import { parseTagList } from "../../../util/tags.js";
import { prepareRulesListContext } from "../../apps/rule-element-dialog.js";
import { PTUItemSheetBaseV2 } from "../sheet/base-v2.js";

const { DialogV2 } = foundry.applications.api;

const STAT_LABELS = {
  hp: "HP",
  atk: "Atk",
  def: "Def",
  spatk: "Sp. Atk",
  spdef: "Sp. Def",
  spd: "Speed",
};

const ABILITY_SUBTYPES = [
  { subtype: "basic", labelKey: "SPECIES.AbilitiesBasic" },
  { subtype: "advanced", labelKey: "SPECIES.AbilitiesAdvanced" },
  { subtype: "high", labelKey: "SPECIES.AbilitiesHigh" },
];

const MOVE_SUBTYPES = [
  { subtype: "level", labelKey: "SPECIES.MovesLevel" },
  { subtype: "machine", labelKey: "SPECIES.MovesMachine" },
  { subtype: "tutor", labelKey: "SPECIES.MovesTutor" },
  { subtype: "egg", labelKey: "SPECIES.MovesEgg" },
];

export class PTUSpeciesSheet extends PTUItemSheetBaseV2 {
  static DEFAULT_OPTIONS = {
    classes: ["ptu-species-sheet-v2"],
    position: { width: 680, height: 620 },
    form: {
      handler: PTUSpeciesSheet.#onSubmitForm,
    },
    actions: {
      openLinkedItem: PTUSpeciesSheet.#onOpenLinkedItem,
      toggleEvoPredicate: PTUSpeciesSheet.#onToggleEvoPredicate,
      deleteCapability: PTUSpeciesSheet.#onDeleteCapability,
      deleteAbility: PTUSpeciesSheet.#onDeleteAbility,
      deleteMove: PTUSpeciesSheet.#onDeleteMove,
      deleteEvolution: PTUSpeciesSheet.#onDeleteEvolution,
      deleteHeldItem: PTUSpeciesSheet.#onDeleteHeldItem,
    },
  };

  static PARTS = {
    header: {
      template: "systems/ptu/static/templates/species-v2/header.hbs",
    },
    tabs: {
      template: "templates/generic/tab-navigation.hbs",
    },
    overview: {
      template: "systems/ptu/static/templates/species-v2/overview.hbs",
      scrollable: [""],
    },
    capabilities: {
      template: "systems/ptu/static/templates/species-v2/capabilities.hbs",
      scrollable: [""],
    },
    evolutions: {
      template: "systems/ptu/static/templates/species-v2/evolutions.hbs",
      scrollable: [""],
    },
    moves: {
      template: "systems/ptu/static/templates/species-v2/moves.hbs",
      scrollable: [""],
    },
    abilities: {
      template: "systems/ptu/static/templates/species-v2/abilities.hbs",
      scrollable: [""],
    },
    "held-items": {
      template: "systems/ptu/static/templates/species-v2/held-items.hbs",
      scrollable: [""],
    },
    rules: {
      template: "systems/ptu/static/templates/item-v2/rules.hbs",
      scrollable: [""],
    },
  };

  constructor(options = {}) {
    super(options);
    this._viewMode = null;
    this._complexPredicateEvolutions = new Set();
    this._onDropBound = this._onDrop.bind(this);
    this._onDragStartBound = this._onDragStart.bind(this);
    this._onDragOverBound = this._onDragOver.bind(this);
    this._onDragLeaveBound = this._onDragLeave.bind(this);
    this._onHeldItemChanceChangeBound = this._onHeldItemChanceChange.bind(this);
  }

  get isEditable() {
    if (!game.settings.get("ptu", "metagame.allowPlayersToEditSpecies")) {
      return game.user.isGM ? super.isEditable : false;
    }
    return super.isEditable;
  }

  get allowedDropTypes() {
    return ["capability", "ability", "move", "item", "species"];
  }

  _computeViewMode() {
    if (game.user.isGM) return "full";

    const permission = game.settings.get("ptu", "metagame.dexPermissions");
    switch (permission) {
      case 1: throw new Error("Players may not open species sheets");
      case 2: return "entry";
      case 3: return this.item.actor?.isOwner ? "full" : "entry";
      case 4: {
        if (!game.user.character) ui.notifications.warn("PTU.UserNeedsToOwnCharacter", { localize: true });
        if (!game.user.character?.system.dex?.owned?.length) return "entry";
        return game.user.character.system.dex.owned.includes(this.item.slug) ? "full" : "entry";
      }
      case 5: {
        ui.notifications.warn("GM Prompt is not implemented, showing basic view.");
        return "entry";
      }
      case 6: return "full";
      default: return "entry";
    }
  }

  _getViewMode() {
    if (!this._viewMode) {
      this._viewMode = this._computeViewMode();
    }
    return this._viewMode;
  }

  _configureRenderParts(options) {
    this._viewMode = this._computeViewMode();
    const parts = super._configureRenderParts(options);
    if (this._viewMode !== "full") {
      delete parts.tabs;
      delete parts.capabilities;
      delete parts.evolutions;
      delete parts.moves;
      delete parts.abilities;
      delete parts["held-items"];
      delete parts.rules;
    }
    return parts;
  }

  _getTabs() {
    if (this._getViewMode() !== "full") return {};
    const tabs = {
      overview: { id: "overview", group: "primary", label: "Overview", icon: "fas fa-house" },
      capabilities: { id: "capabilities", group: "primary", label: "Capabilities", icon: "fas fa-transporter" },
      evolutions: { id: "evolutions", group: "primary", label: "Evolutions", icon: "fas fa-up" },
      moves: { id: "moves", group: "primary", label: "Moves", icon: "fas fa-burst" },
      abilities: { id: "abilities", group: "primary", label: "Abilities", icon: "fas fa-star" },
      "held-items": { id: "held-items", group: "primary", label: "Held Items", icon: "fas fa-hand-holding" },
      rules: { id: "rules", group: "primary", label: "Rules", icon: "fas fa-toolbox" },
    };

    const current = this.tabGroups.primary;
    const activeId = current && tabs[current] ? current : "overview";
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
    const view = this._getViewMode();
    const isFullView = view === "full";

    const availableTypes = getAvailableTypes().filter(t => t !== "Untyped");
    const typeOptions = ["", ...availableTypes];
    const currentTypes = item.system.types?.length ? item.system.types : ["Untyped"];

    const typeVisuals = currentTypes.map(type => {
      const images = CONFIG.PTU.data.typeEffectiveness[type]?.images;
      return {
        label: type,
        barImg: images?.bar ?? null,
        iconImg: images?.icon ?? null,
        color: `var(--type-color-${type.toLowerCase()})`,
      };
    });

    const typeSlots = currentTypes.map((type, index) => ({
      index,
      value: type === "Untyped" ? "" : type,
      barImg: CONFIG.PTU.data.typeEffectiveness[type]?.images?.bar ?? null,
    }));
    if (currentTypes.at(-1) !== "Untyped") {
      typeSlots.push({
        index: currentTypes.length,
        value: "",
        barImg: CONFIG.PTU.data.typeEffectiveness.Untyped?.images?.bar ?? null,
      });
    }

    const stats = item.system.stats ?? {};
    const baseStats = Object.entries(STAT_LABELS).map(([key, label]) => {
      const value = Number(stats[key] ?? 0);
      return {
        key,
        label,
        value,
        percent: Math.min(100, Math.round((value / 20) * 100)),
      };
    });
    const baseStatTotal = baseStats.reduce((sum, s) => sum + s.value, 0);

    const skills = Object.entries(item.system.skills ?? {}).map(([key, skill]) => {
      const value = Number(skill?.value ?? 1);
      const modifier = Number(skill?.modifier ?? 0);
      return {
        key,
        label: game.i18n.localize(`SKILL.${key}`),
        value,
        modifier,
        rankText: modifier ? `${value}d6+${modifier}` : `${value}d6`,
      };
    });

    const capabilityFields = Object.entries(item.system.capabilities ?? {})
      .filter(([key]) => key !== "other" && key !== "naturewalk")
      .map(([key, value]) => ({
        key,
        label: game.i18n.localize(`SPECIES.${key.charAt(0).toUpperCase()}${key.slice(1)}`),
        value,
      }));

    // Auto-detect evolutions that already have complex (non-string-array) predicates.
    const storedEvolutions = item.system.evolutions ?? [];
    for (let i = 0; i < storedEvolutions.length; i++) {
      const pred = storedEvolutions[i].predicate;
      if (pred !== null && pred !== undefined && (!Array.isArray(pred) || pred.some(p => typeof p !== "string"))) {
        this._complexPredicateEvolutions.add(i);
      }
    }
    const evolutions = storedEvolutions.map((evo, index) => ({
      ...evo,
      index,
      isComplex: this._complexPredicateEvolutions.has(index),
    }));

    const moveMetadata = (!editing && isFullView)
      ? await this._loadMoveMetadata()
      : new Map();

    const moveSections = MOVE_SUBTYPES.map(({ subtype, labelKey }) => ({
      subtype,
      title: game.i18n.localize(labelKey),
      isLevel: subtype === "level",
      items: (item.system.moves?.[subtype] ?? []).map(move => ({
        ...move,
        ...moveMetadata.get(move.uuid),
      })),
    }));

    const abilitySections = ABILITY_SUBTYPES.map(({ subtype, labelKey }) => ({
      subtype,
      title: game.i18n.localize(labelKey),
      items: item.system.abilities?.[subtype] ?? [],
    }));

    const heldItemChances = {
      ...CONFIG.PTU.data.defaultHeldItemChances,
      ...game.settings.get("ptu", "heldItemChances"),
    };
    const rawHeldItems = heldItemChances[item.slug] ?? [];
    const heldItems = isFullView
      ? await Promise.all(rawHeldItems.map(async entry => {
        const heldItemDoc = entry.uuid ? await fromUuid(entry.uuid) : null;
        return {
          slug: entry.slug,
          uuid: entry.uuid,
          chance: entry.chance,
          name: heldItemDoc?.name ?? entry.slug,
          img: heldItemDoc?.img ?? "icons/svg/item-bag.svg",
        };
      }))
      : [];

    const rules = isFullView
      ? await prepareRulesListContext(item, this.selectedRuleElementType)
      : { cards: [], selection: { selected: null, types: {} } };

    const dexNum = Number(item.system.number);
    const dexNumberLabel = Number.isFinite(dexNum) && dexNum >= 0
      ? String(dexNum).padStart(3, "0")
      : "---";

    const summaryBadges = [];
    summaryBadges.push({ label: "BST", value: baseStatTotal });
    if (item.system.size?.sizeClass) summaryBadges.push({ label: "Size", value: item.system.size.sizeClass });
    if (item.system.size?.weightClass !== undefined && item.system.size?.weightClass !== "") {
      summaryBadges.push({ label: "WC", value: item.system.size.weightClass });
    }
    if (item.system.breeding?.eggGroups?.length) {
      summaryBadges.push({ label: "Egg Group", value: item.system.breeding.eggGroups.join(", ") });
    }
    const habitatsValue = parseTagList(item.system.habitats).join(", ");
    const dietValue = parseTagList(item.system.diet).join(", ");
    if (habitatsValue) {
      summaryBadges.push({ label: "Habitat", value: habitatsValue });
    }
    if (dietValue) {
      summaryBadges.push({ label: "Diet", value: dietValue });
    }

    return {
      ...context,
      item,
      editing,
      editable: editing,
      canEdit: this.isEditable,
      isGM: game.user.isGM,
      view,
      isFullView,
      tabs: this._getTabs(),
      dexNumberLabel,
      types: typeOptions,
      typeVisuals,
      typeSlots,
      summaryBadges,
      baseStats,
      baseStatTotal,
      skills,
      capabilityFields,
      habitatsValue,
      dietValue,
      eggGroupsValue: parseTagList(item.system.breeding?.eggGroups).join(", "),
      naturewalkValue: parseTagList(item.system.capabilities?.naturewalk).join(", "),
      evolutions,
      moveSections,
      abilitySections,
      heldItems,
      rules,
      contentSets: CONFIG.PTU.contentSets,
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);

    const primaryType = this.item.system.types?.[0];
    if (primaryType && primaryType !== "Untyped" && this._getViewMode() === "full") {
      this.element.style.setProperty("--ptu-type-color", `var(--type-color-${primaryType.toLowerCase()})`);
    } else {
      this.element.style.removeProperty("--ptu-type-color");
    }

    if (this.isEditing) {
      for (const el of this.element.querySelectorAll(".species-entry-card.draggable")) {
        el.removeEventListener("dragstart", this._onDragStartBound);
        el.addEventListener("dragstart", this._onDragStartBound);
      }

      for (const zone of this.element.querySelectorAll(".species-drop-zone")) {
        zone.removeEventListener("dragover", this._onDragOverBound);
        zone.removeEventListener("dragleave", this._onDragLeaveBound);
        zone.addEventListener("dragover", this._onDragOverBound);
        zone.addEventListener("dragleave", this._onDragLeaveBound);
      }

      if (game.user.isGM) {
        for (const input of this.element.querySelectorAll(".held-item-chance")) {
          input.removeEventListener("change", this._onHeldItemChanceChangeBound);
          input.addEventListener("change", this._onHeldItemChanceChangeBound);
        }
      }
    }

    this.element.removeEventListener("drop", this._onDropBound);
    this.element.addEventListener("drop", this._onDropBound);
  }

  _onDragOver(event) {
    event.preventDefault();
    event.currentTarget.classList.add("dragover");
  }

  _onDragLeave(event) {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      event.currentTarget.classList.remove("dragover");
    }
  }

  _onDragStart(event) {
    const card = event.currentTarget;
    const { uuid, type, itemSlug, itemSubtype, itemIndex, itemLevel } = card.dataset;
    event.dataTransfer.setData("text/plain", JSON.stringify({
      type: "Item",
      uuid,
      _category: type,
      _sourceItemId: this.item.id,
      slug: itemSlug,
      subtype: itemSubtype,
      index: Number(itemIndex),
      level: itemLevel,
    }));
  }

  async _onDrop(event) {
    if (!this.isEditing) return;

    let data;
    try {
      data = JSON.parse(event.dataTransfer?.getData("text/plain") ?? "");
    } catch {
      return;
    }

    for (const el of this.element.querySelectorAll(".species-drop-zone.dragover")) {
      el.classList.remove("dragover");
    }

    const dropItemEl = event.target.closest("[data-item-subtype]");
    const dropZoneEl = event.target.closest("[data-zone]");
    const targetSubtype = dropItemEl?.dataset.itemSubtype ?? dropZoneEl?.dataset.subZone;
    const targetZone = dropItemEl?.dataset.type ?? dropZoneEl?.dataset.zone;
    const targetIndex = (dropItemEl?.dataset.itemIndex !== undefined && dropItemEl?.dataset.itemIndex !== "")
      ? Number(dropItemEl.dataset.itemIndex)
      : undefined;

    if (data._category && data._sourceItemId === this.item.id) {
      const { _category: category, subtype, index } = data;
      const itemSubtype = targetSubtype;

      if (category === "ability") {
        if (targetZone !== "ability" && !["basic", "advanced", "high"].includes(targetSubtype)) return;
        if (!itemSubtype) return;
        const abilities = foundry.utils.deepClone(this.item.system.abilities);
        const ability = abilities[subtype]?.[index];
        if (!ability) return;

        if (itemSubtype === subtype) {
          abilities[subtype].splice(index, 1);
          abilities[subtype].splice(targetIndex ?? abilities[subtype].length, 0, ability);
          return this.item.update({ "system.abilities": abilities });
        }
        if (abilities[itemSubtype]?.find(a => a.slug === ability.slug)) return;
        abilities[subtype].splice(index, 1);
        if (targetIndex !== undefined) abilities[itemSubtype].splice(targetIndex, 0, ability);
        else abilities[itemSubtype].push(ability);
        return this.item.update({ "system.abilities": abilities });
      }

      if (category === "move") {
        if (targetZone !== "move" && !["level", "machine", "tutor", "egg"].includes(targetSubtype)) return;
        if (!itemSubtype) return;
        const moves = foundry.utils.deepClone(this.item.system.moves);
        const move = moves[subtype]?.[index];
        if (!move) return;

        if (itemSubtype === subtype) {
          moves[subtype].splice(index, 1);
          moves[subtype].splice(targetIndex ?? moves[subtype].length, 0, move);
          return this.item.update({ "system.moves": moves });
        }
        if (moves[itemSubtype]?.find(m => m.slug === move.slug)) return;
        if (subtype === "level") delete move.level;
        if (itemSubtype === "level") move.level = 1;
        moves[subtype].splice(index, 1);
        if (targetIndex !== undefined) moves[itemSubtype].splice(targetIndex, 0, move);
        else moves[itemSubtype].push(move);
        return this.item.update({ "system.moves": moves });
      }
      return;
    }

    if (data.type === "Item" && !data.uuid && data?.data?._id) {
      data.uuid = `Item.${data.data._id}`;
    }

    if (data.type !== "Item" || !data.uuid) return;

    const item = await fromUuid(data.uuid);
    if (!item) return;
    if (!this.allowedDropTypes.includes(item.type)) {
      ui.notifications.warn(`Cannot drop item of type ${item.type} onto species sheet.`);
      return;
    }

    if (!item.pack) {
      const confirmation = await DialogV2.confirm({
        window: { title: "Add Non-Compendium Item?" },
        content: "<p>Are you sure you want to reference this non-compendium item?</p>",
      });
      if (!confirmation) return;
    }

    switch (item.type) {
      case "capability": {
        const otherCapabilities = foundry.utils.deepClone(this.item.system.capabilities.other ?? []);
        if (otherCapabilities.find(c => c.slug === item.slug)) return;
        otherCapabilities.push({ slug: item.slug, uuid: item.uuid });
        return this.item.update({ "system.capabilities.other": otherCapabilities });
      }
      case "ability": {
        const abilities = foundry.utils.deepClone(this.item.system.abilities);
        if (abilities.basic?.find(a => a.slug === item.slug)) return;
        if (abilities.advanced?.find(a => a.slug === item.slug)) return;
        if (abilities.high?.find(a => a.slug === item.slug)) return;
        const subtype = (targetZone === "ability" || ["basic", "advanced", "high"].includes(targetSubtype))
          ? (targetSubtype ?? "basic")
          : "basic";
        abilities[subtype].push({ slug: item.slug, uuid: item.uuid });
        return this.item.update({ "system.abilities": abilities });
      }
      case "move": {
        const moves = foundry.utils.deepClone(this.item.system.moves);
        const subtype = (targetZone === "move" || ["machine", "tutor", "egg"].includes(targetSubtype))
          ? (targetSubtype ?? "level")
          : "level";
        if (moves[subtype]?.find(m => m.slug === item.slug)) return;
        if (subtype === "level") {
          moves.level.unshift({ uuid: item.uuid, slug: item.slug, level: Number(data.level) || 1 });
        } else {
          moves[subtype].push({ uuid: item.uuid, slug: item.slug });
        }
        return this.item.update({ "system.moves": moves });
      }
      case "species": {
        const evolutions = foundry.utils.deepClone(this.item.system.evolutions ?? []);
        if (evolutions.find(e => e.slug === item.slug)) return;
        evolutions.push({ slug: item.slug, uuid: item.uuid, predicate: ["self:level:1+"] });
        return this.item.update({ "system.evolutions": evolutions });
      }
      case "item": {
        if (!game.user.isGM) return;
        const heldItemChances = game.settings.get("ptu", "heldItemChances");
        const speciesSlug = this.item.slug;
        const current = PTUSpeciesSheet.#getOrCopyDefaultEntries(heldItemChances, speciesSlug);
        if (current.find(e => e.uuid === item.uuid)) return;
        current.push({ slug: item.slug, uuid: item.uuid, chance: 5 });
        heldItemChances[speciesSlug] = current;
        await game.settings.set("ptu", "heldItemChances", heldItemChances);
        return this.render();
      }
    }
  }

  static async #onSubmitForm(_event, _form, formData) {
    if (!this.isEditable) return;

    const expanded = foundry.utils.expandObject(formData.object);

    if (expanded.system?.type) {
      const types = [...new Set(Object.values(expanded.system.type))].filter(t => t && t !== "Untyped");
      expanded.system.types = types.length ? types : ["Untyped"];
      delete expanded.system.type;
    }

    if (expanded.system?.capabilities?.naturewalk !== undefined) {
      expanded.system.capabilities.naturewalk = parseTagList(expanded.system.capabilities.naturewalk);
    }
    if (expanded.system?.breeding?.eggGroups !== undefined) {
      expanded.system.breeding.eggGroups = parseTagList(expanded.system.breeding.eggGroups);
    }
    if (expanded.system?.habitats !== undefined) {
      expanded.system.habitats = parseTagList(expanded.system.habitats);
    }
    if (expanded.system?.diet !== undefined) {
      expanded.system.diet = parseTagList(expanded.system.diet);
    }

    if (expanded.system?.keywords !== undefined) {
      expanded.system.keywords = parseTagList(expanded.system.keywords);
    }

    if (expanded.system?.slug !== undefined && expanded.system.slug !== this.item.system.slug) {
      expanded.system.slug = sluggify(expanded.system.slug);
    }

    if (expanded.system?.moves?.level) {
      expanded.system.moves.level = Object.values(expanded.system.moves.level)
        .map(move => {
          if (!move.level) move.level = 1;
          else if (!isNaN(Number(move.level))) move.level = Number(move.level);
          else if (String(move.level).toLowerCase() !== "evo") move.level = "Evo";
          return move;
        })
        .sort((a, b) => {
          const aNum = !isNaN(Number(a.level));
          const bNum = !isNaN(Number(b.level));
          if (aNum && bNum) return Number(a.level) - Number(b.level);
          if (String(a.level).toLowerCase() === "evo") return -1;
          if (String(b.level).toLowerCase() === "evo") return 1;
          return 0;
        });
    }

    if (expanded.system?.evolutions) {
      const evolutions = Object.values(expanded.system.evolutions);
      for (const evo of evolutions) {
        const rawPredicate = evo.predicate;
        if (Array.isArray(rawPredicate)) {
          evo.predicate = parseTagList(rawPredicate);
        } else if (rawPredicate && typeof rawPredicate === "object") {
          evo.predicate = rawPredicate;
        } else if (typeof rawPredicate === "string" && rawPredicate.trim()) {
          try {
            evo.predicate = JSON.parse(rawPredicate.trim());
          } catch {
            ui.notifications.error(`PTU | Evolution predicate JSON parse error: ${rawPredicate}`);
            throw new Error("Invalid evolution predicate JSON");
          }
        } else {
          evo.predicate = [];
        }
      }
      expanded.system.evolutions = evolutions;
    }

    await this.item.update(expanded);
  }

  static #getOrCopyDefaultEntries(heldItemChances, speciesSlug) {
    if (speciesSlug in heldItemChances) return heldItemChances[speciesSlug];
    const defaults = CONFIG.PTU.data.defaultHeldItemChances?.[speciesSlug];
    return defaults ? foundry.utils.deepClone(defaults) : [];
  }

  async _loadMoveMetadata() {
    const metadata = new Map();
    const allMoves = MOVE_SUBTYPES.flatMap(({ subtype }) => this.item.system.moves?.[subtype] ?? []);
    const packIds = new Map();

    for (const move of allMoves) {
      if (!move?.uuid || metadata.has(move.uuid)) continue;
      const parsed = foundry.utils.parseUuid(move.uuid);
      if (!parsed) continue;

      if (parsed.collection?.getIndex) {
        const key = parsed.collection.collection;
        if (!packIds.has(key)) packIds.set(key, { pack: parsed.collection, entries: [] });
        packIds.get(key).entries.push({ uuid: move.uuid, id: parsed.id });
      } else {
        const doc = fromUuidSync(move.uuid);
        if (doc?.system) metadata.set(move.uuid, PTUSpeciesSheet.#formatMoveMeta(doc.system));
      }
    }

    const indexFields = ["system.type", "system.category", "system.ac", "system.damageBase"];
    await Promise.all([...packIds.values()].map(async ({ pack, entries }) => {
      const index = await pack.getIndex({ fields: indexFields });
      for (const { uuid, id } of entries) {
        const entry = index.get(id);
        if (entry?.system) metadata.set(uuid, PTUSpeciesSheet.#formatMoveMeta(entry.system));
      }
    }));

    return metadata;
  }

  static #normalizeMoveStat(raw) {
    if (raw === undefined || raw === null) return null;
    const text = String(raw).trim();
    return (text && text !== "--") ? text : null;
  }

  static #formatMoveMeta(system) {
    const type = system.type || "";
    const category = system.category || "";
    const typeIconImg = type ? (CONFIG.PTU.data.typeEffectiveness[type]?.images?.icon ?? null) : null;
    const categoryIconImg = category ? `/systems/ptu/static/images/svg/types/${category.toLowerCase()}_icon.svg` : null;
    const ac = PTUSpeciesSheet.#normalizeMoveStat(system.ac);
    const db = PTUSpeciesSheet.#normalizeMoveStat(system.damageBase);

    return { type, typeIconImg, category, categoryIconImg, ac, db };
  }

  async _onHeldItemChanceChange(event) {
    const input = event.currentTarget;
    const { uuid, slug = "" } = input.dataset;
    if (!uuid) return;
    const chance = Math.clamp(Number(input.value), 0, 100);
    const heldItemChances = game.settings.get("ptu", "heldItemChances");
    const speciesSlug = this.item.slug;
    const entries = PTUSpeciesSheet.#getOrCopyDefaultEntries(heldItemChances, speciesSlug);
    const entry = entries.find(e => e.uuid === uuid);
    if (entry) entry.chance = chance;
    else entries.push({ slug, uuid, chance });
    heldItemChances[speciesSlug] = entries;
    await game.settings.set("ptu", "heldItemChances", heldItemChances);
  }

  static async #onOpenLinkedItem(_event, target) {
    const uuid = target.dataset.uuid;
    if (!uuid) return;
    const item = await fromUuid(uuid);
    if (item) item.sheet.render({ force: true });
  }

  static #onToggleEvoPredicate(_event, target) {
    const idx = Number(target.dataset.idx);
    if (!Number.isInteger(idx)) return;
    if (this._complexPredicateEvolutions.has(idx)) {
      this._complexPredicateEvolutions.delete(idx);
    } else {
      this._complexPredicateEvolutions.add(idx);
    }
    this.render();
  }

  static #onDeleteCapability(_event, target) {
    const uuid = target.dataset.uuid;
    if (!uuid) return;
    const items = this.item.system.capabilities.other?.filter(item => item.uuid !== uuid) ?? [];
    return this.item.update({ "system.capabilities.other": items });
  }

  static #onDeleteAbility(_event, target) {
    const { uuid, subtype } = target.dataset;
    if (!uuid || !subtype) return;
    const abilities = foundry.utils.deepClone(this.item.system.abilities);
    abilities[subtype] = abilities[subtype]?.filter(item => item.uuid !== uuid) ?? [];
    return this.item.update({ "system.abilities": abilities });
  }

  static #onDeleteMove(_event, target) {
    const { uuid, subtype } = target.dataset;
    if (!uuid || !subtype) return;
    const moves = foundry.utils.deepClone(this.item.system.moves);
    moves[subtype] = moves[subtype]?.filter(item => item.uuid !== uuid) ?? [];
    return this.item.update({ "system.moves": moves });
  }

  static #onDeleteEvolution(_event, target) {
    const uuid = target.dataset.uuid;
    if (!uuid) return;
    const evolutions = foundry.utils.deepClone(this.item.system.evolutions ?? []);
    const index = evolutions.findIndex(e => e.uuid === uuid);
    if (index < 0) return;
    evolutions.splice(index, 1);
    return this.item.update({ "system.evolutions": evolutions });
  }

  static async #onDeleteHeldItem(_event, target) {
    if (!game.user.isGM) return;
    const uuid = target.dataset.uuid;
    if (!uuid) return;
    const heldItemChances = game.settings.get("ptu", "heldItemChances");
    const speciesSlug = this.item.slug;
    const entries = PTUSpeciesSheet.#getOrCopyDefaultEntries(heldItemChances, speciesSlug);
    heldItemChances[speciesSlug] = entries.filter(e => e.uuid !== uuid);
    await game.settings.set("ptu", "heldItemChances", heldItemChances);
    return this.render();
  }
}
