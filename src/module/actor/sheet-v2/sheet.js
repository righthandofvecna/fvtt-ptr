import { ItemSummaryRenderer } from "../sheet/item-summary.js";
import { PTUPartySheet } from "../../apps/party/sheet.js";
import { PTUDexSheet } from "../../apps/dex/sheet.js";
import { PTUXpPoolSheet } from "../../apps/xp-pool-sheet/sheet.js";
import { buildActionCostIcons } from "../../activity/choice-dialog.js";
import { Statistic } from "../../system/statistic/index.js";
import {
  buildActiveStages,
  buildClassGroups,
  buildEffectiveness,
  buildSpiritActions,
  buildSearchIndex,
  buildStatChartData,
  buildTypePills,
  buildXpContext,
  collectKeywords,
  collectMoveTypes,
  formatOriginTooltip,
  getNatureEffect,
} from "./context.js";
import {
  filterEffects,
  filterFeatures,
  filterInventory,
  filterMoves,
  filterSimple,
  filterSpirit,
  sortItems,
} from "./filters.js";

const { HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;
const ContextMenuImpl = foundry.applications.ux.ContextMenu.implementation ?? foundry.applications.ux.ContextMenu;
const TextEditorImpl = foundry.applications.ux.TextEditor.implementation;

const BALL_THEME_PREFIX = "ball-theme-";

const TABS = [
  { id: "stats", label: "PTU.ActorSheetV2.Tab.Stats", icon: "fa-solid fa-chart-simple" },
  { id: "moves", label: "PTU.ActorSheetV2.Tab.Moves", icon: "fa-solid fa-burst" },
  { id: "features", label: "PTU.ActorSheetV2.Tab.Features", icon: "fa-solid fa-crown" },
  { id: "inventory", label: "PTU.ActorSheetV2.Tab.Inventory", icon: "fa-solid fa-backpack" },
  { id: "spirit", label: "PTU.ActorSheetV2.Tab.Spirit", icon: "fa-solid fa-user-friends", condition: (s) => s.isPokemon && game.settings.get("ptu", "variant.spiritPlaytest") },
  { id: "contests", label: "PTU.ActorSheetV2.Tab.Contests", icon: "fa-solid fa-award", condition: () => game.settings.get("ptu", "variant.useContestRules") },
  { id: "effects", label: "PTU.ActorSheetV2.Tab.Effects", icon: "fa-solid fa-stars" },
  { id: "details", label: "PTU.ActorSheetV2.Tab.Details", icon: "fa-solid fa-gear" },
];

export class PTUActorSheetV2 extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["ptu", "ptu-actor-sheet-v2"],
    position: { width: 980, height: 700 },
    window: {
      resizable: true,
      controls: [
        { icon: "fa-solid fa-heart", label: "Heal", action: "healActor", visible: PTUActorSheetV2.#canHealControl },
        { icon: "fa-solid fa-book", label: "Notes", action: "openNotes" },
        { icon: "fa-solid fa-users", label: "Party", action: "openParty", visible: PTUActorSheetV2.#isOwnerControl },
        { icon: "fa-solid fa-dumbbell", label: "Training", action: "openTraining", visible: PTUActorSheetV2.#isOwnerControl },
        { icon: "fa-solid fa-tablet-alt", label: "Dex", action: "openDex", visible: PTUActorSheetV2.#isCharacterOwnerControl },
      ],
    },
    form: {
      submitOnChange: true,
      closeOnSubmit: false,
    },
    dragDrop: [{ dragSelector: ".item-row[data-item-id]", dropSelector: null }],
    actions: {
      healActor: PTUActorSheetV2.#onHealActor,
      openNotes: PTUActorSheetV2.#onOpenNotes,
      openParty: PTUActorSheetV2.#onOpenParty,
      openTraining: PTUActorSheetV2.#onOpenTraining,
      openDex: PTUActorSheetV2.#onOpenDex,
      pickImage: PTUActorSheetV2.#onPickImage,
      toggleSidebar: PTUActorSheetV2.#onToggleSidebar,
      switchTab: PTUActorSheetV2.#onSwitchTab,
      adjustInjuries: PTUActorSheetV2.#onAdjustInjuries,
      adjustSpirit: PTUActorSheetV2.#onAdjustSpirit,
      adjustBond: PTUActorSheetV2.#onAdjustBond,
      adjustQuantity: PTUActorSheetV2.#onAdjustQuantity,
      adjustStage: PTUActorSheetV2.#onAdjustStage,
      rollSkill: PTUActorSheetV2.#onRollSkill,
      rollSave: PTUActorSheetV2.#onRollSave,
      useItem: PTUActorSheetV2.#onUseItem,
      useActivity: PTUActorSheetV2.#onUseActivity,
      toggleSummary: PTUActorSheetV2.#onToggleSummary,
      toggleItemEnable: PTUActorSheetV2.#onToggleItemEnable,
      itemToChat: PTUActorSheetV2.#onItemToChat,
      itemEdit: PTUActorSheetV2.#onItemEdit,
      itemDelete: PTUActorSheetV2.#onItemDelete,
      itemCreate: PTUActorSheetV2.#onItemCreate,
      openXpPool: PTUActorSheetV2.#onOpenXpPool,
      openTrainerLevelUp: PTUActorSheetV2.#onOpenTrainerLevelUp,
      applyPendingXp: PTUActorSheetV2.#onApplyPendingXp,
      pokemonLevelUp: PTUActorSheetV2.#onPokemonLevelUp,
      openSpecies: PTUActorSheetV2.#onOpenSpecies,
      openTrainer: PTUActorSheetV2.#onOpenTrainer,
    },
  };

  static PARTS = {
    sidebar: {
      template: "systems/ptu/static/templates/actor-v2/sidebar.hbs",
      scrollable: [""],
    },
    tabs: {
      template: "systems/ptu/static/templates/actor-v2/tabs.hbs",
    },
    stats: {
      template: "systems/ptu/static/templates/actor-v2/tabs/stats.hbs",
      scrollable: [""],
    },
    moves: {
      template: "systems/ptu/static/templates/actor-v2/tabs/moves.hbs",
      scrollable: [""],
    },
    features: {
      template: "systems/ptu/static/templates/actor-v2/tabs/features.hbs",
      scrollable: [""],
    },
    inventory: {
      template: "systems/ptu/static/templates/actor-v2/tabs/inventory.hbs",
      scrollable: [""],
    },
    spirit: {
      template: "systems/ptu/static/templates/actor-v2/tabs/spirit.hbs",
      scrollable: [""],
    },
    contests: {
      template: "systems/ptu/static/templates/actor-v2/tabs/contests.hbs",
      scrollable: [""],
    },
    effects: {
      template: "systems/ptu/static/templates/actor-v2/tabs/effects.hbs",
      scrollable: [""],
    },
    details: {
      template: "systems/ptu/static/templates/actor-v2/tabs/details.hbs",
      scrollable: [""],
    },
  };

  #contextMenu = null;

  constructor(options = {}) {
    super(options);
    this._editing = false;
    this._filters = {};
    this._expandedItems = new Set();
    this._summaryRenderer = new ItemSummaryRenderer(this);
    this._listItems = {};
    this._searchIndex = {};
    this._listenerController = null;
  }

  get actor() {
    return this.document;
  }

  get isCharacter() {
    return this.actor.type === "character";
  }

  get isPokemon() {
    return this.actor.type === "pokemon";
  }

  get isEditing() {
    return this.isEditable && this._editing;
  }

  get ballStyle() {
    if (this.actor.flags?.ptu?.theme) return this.actor.flags.ptu.theme;
    if (this.isPokemon && this.actor.system?.pokeball) {
      const ball = this.actor.system.pokeball.toLowerCase().replace("ball", "").trim();
      if (ball === "basic" || ball === "poke") return "default";
      return ball;
    }
    return "default";
  }

  get isEditable() {
    return super.isEditable && !this.actor.isUsageProhibited({ notify: false });
  }

  static #canHealControl() {
    return this.isEditable;
  }

  static #isOwnerControl() {
    return this.actor.isOwner;
  }

  static #isCharacterOwnerControl() {
    return this.document?.type === "character" && this.actor.isOwner;
  }

  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    for (const tab of TABS) {
      if (tab.condition && !tab.condition(this)) delete parts[tab.id];
    }
    return parts;
  }

  _getTabs() {
    const available = TABS.filter((t) => !t.condition || t.condition(this));
    const current = this.tabGroups.primary;
    const activeId = available.some((t) => t.id === current) ? current : "stats";
    this.tabGroups.primary = activeId;

    const tabs = {};
    for (const tab of available) {
      tabs[tab.id] = {
        id: tab.id,
        group: "primary",
        label: this.isPokemon && tab.id === "features"
          ? game.i18n.localize("PTU.ActorSheetV2.Tab.PokeEdges")
          : game.i18n.localize(tab.label),
        icon: tab.icon,
        active: tab.id === activeId,
        cssClass: tab.id === activeId ? "active" : "",
      };
    }
    return tabs;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.actor;
    const editing = this.isEditing;
    const usePP = Boolean(game.settings.get("ptu", "variant.usePP"));
    const spiritEnabled = Boolean(game.settings.get("ptu", "variant.spiritPlaytest"));

    const sortedItems = actor.items.contents.sort((a, b) => (a.sort || 0) - (b.sort || 0));
    const feats = [];
    const edges = [];
    const pokeedges = [];
    const abilities = [];
    const capabilities = [];
    const effects = [];
    const contestmoves = [];
    const recipes = [];
    const spiritactions = [];
    const inventory = [];
    const itemsCategorized = {
      Key: [],
      Medical: [],
      Food: [],
      Equipment: [],
      "Pokemon Items": [],
      PokeBalls: [],
      TMs: [],
      Misc: [],
    };

    for (const item of sortedItems) {
      switch (item.type) {
        case "feat": feats.push(item); break;
        case "edge": edges.push(item); break;
        case "pokeedge": pokeedges.push(item); break;
        case "ability": abilities.push(item); break;
        case "capability": capabilities.push(item); break;
        case "effect": effects.push(item); break;
        case "contestmove": contestmoves.push(item); break;
        case "recipe": recipes.push(item); break;
        case "spiritaction": spiritactions.push(item); break;
        case "item":
        case "pokeball": {
          inventory.push(item);
          const defaultCat = item.type === "pokeball" ? "PokeBalls" : "Misc";
          const cat = item.system?.category || defaultCat;
          if (!itemsCategorized[cat]) itemsCategorized[cat] = [];
          itemsCategorized[cat].push(item);
          break;
        }
      }
    }

    const moves = [];
    const struggles = [];
    const maneuvers = [];
    for (const move of actor.attacks ?? []) {
      if (move.system?.isStruggle) struggles.push(move);
      else if (move.system?.keywords?.includes("Maneuver")) maneuvers.push(move);
      else moves.push(move);
    }
    moves.sort((a, b) => (a.sort || 0) - (b.sort || 0));

    const spiritData = this.isPokemon
      ? buildSpiritActions(actor, spiritactions)
      : { all: [], onTurn: [], reaction: [], extended: [] };
    const conditions = actor.conditions ?? [];

    this._listItems = {
      moves: [...moves, ...struggles, ...maneuvers],
      features: this.isCharacter ? [...feats, ...edges, ...abilities] : [...abilities, ...pokeedges, ...feats],
      inventory: [...inventory, ...recipes],
      spirit: spiritData.all,
      contests: contestmoves,
      effects: [...conditions, ...effects],
    };
    this._searchIndex = buildSearchIndex(this._listItems);

    const health = actor.system.health ?? {};
    const hpPercent = Math.clamp(Number(health.percent ?? 0), 0, 100);
    const hpValue = Number(health.value ?? 0);
    const total = Number(health.total ?? 0);
    const max = Number(health.max ?? total);
    const hpBarPercent = total > 0 ? Math.clamp(Math.round((hpValue / total) * 100), 0, 100) : 0;
    const injuryPercent = total > 0 ? Math.clamp(Math.round(((total - max) / total) * 100), 0, 100) : 0;
    const hpState = hpPercent <= 25 ? "hp-low" : hpPercent <= 50 ? "hp-mid" : "hp-high";

    const ap = actor.system.ap ?? {};
    const apValue = Number(ap.value ?? 0);
    const apMax = Number(ap.max ?? 0);
    const apBound = Number(ap.bound ?? 0);
    const apDrained = Number(ap.drained ?? 0);
    const apBaseMax = Number(actor.baseMaxAp ?? (apMax + apBound + apDrained));
    const apPercent = apBaseMax > 0 ? Math.clamp(Math.round((apValue / apBaseMax) * 100), 0, 100) : 0;
    const apDepletedPercent = apBaseMax > 0 ? Math.clamp(Math.round(((apBaseMax - apMax) / apBaseMax) * 100), 0, 100) : 0;
    const apTooltipParts = [];
    const apOriginTooltip = formatOriginTooltip(foundry.utils.getProperty(actor.origins, "system.maxAp"));
    if (apOriginTooltip) apTooltipParts.push(apOriginTooltip);
    if (apBound || apDrained) {
      apTooltipParts.push(`Max: ${apMax} / ${apBaseMax}`);
      if (apBound) apTooltipParts.push(`Bound: ${apBound}`);
      if (apDrained) apTooltipParts.push(`Drained: ${apDrained}`);
    }

    const hpTooltipParts = [
      `${game.i18n.localize("PTU.ActorSheetV2.HealthTick")}: ${health.tick ?? 0}`,
      `${game.i18n.localize("PTU.ActorSheetV2.HealthMax")}: ${max} / ${total}`,
    ];
    if (health.injuries) hpTooltipParts.push(`${game.i18n.localize("PTU.Injuries")}: ${health.injuries}`);

    let loafingWarning = "";
    if (this.isPokemon && actor.trainer) {
      const minCommand = Math.clamp(actor.trainer.system?.skills?.command?.value?.total ?? 0, 1, 6)
        + (actor.trainer.system?.skills?.command?.modifier?.total ?? 0);
      if (actor.hasCondition("loafing")) {
        loafingWarning = game.i18n.format("PTU.Action.Loafing");
      } else if (game.settings.get("ptu", "automation.commandChecks") && actor.system.commandDC > minCommand) {
        loafingWarning = game.i18n.format("PTU.Loafing.Warning", { dc: actor.system.commandDC });
      }
    }

    const money = Number(actor.system.money ?? 0);
    const totalWealth = this.isCharacter
      ? inventory.reduce((sum, item) => {
        const cost = Number(item.system?.cost);
        const qty = Number(item.system?.quantity ?? 0);
        return sum + (Number.isFinite(cost) ? cost * qty : 0);
      }, money)
      : 0;
    const numberFormatter = new Intl.NumberFormat();
    const moneyDisplay = numberFormatter.format(money);
    const totalWealthDisplay = numberFormatter.format(totalWealth);

    const statsList = Object.entries(actor.system.stats ?? {}).map(([key, stat]) => ({
      key,
      label: key.toUpperCase(),
      ...stat,
      nature: this.isPokemon ? getNatureEffect(actor, key) : null,
      modTooltip: formatOriginTooltip(foundry.utils.getProperty(actor.origins, `system.stats.${key}.mod.mod`)),
      levelUpTooltip: formatOriginTooltip(foundry.utils.getProperty(actor.origins, `system.stats.${key}.levelUp`)),
      stageTooltip: formatOriginTooltip(foundry.utils.getProperty(actor.origins, `system.stats.${key}.stage.mod`)),
      isHp: key === "hp",
    }));

    const skillsList = Object.entries(actor.system.skills ?? {}).map(([key, skill]) => {
      const diceCount = Math.min(6, Number(skill.value?.total ?? 0));
      const modTotal = Number(skill.modifier?.total ?? 0);
      const formula = `${diceCount}d6${modTotal > 0 ? `+${modTotal}` : modTotal < 0 ? modTotal : ""}`;
      return {
        key,
        ...skill,
        labelKey: `PTU.Skills.${skill.slug ?? key}`,
        rankLabelKey: `PTU.Skill${(skill.rank ?? "untrained").capitalize()}`,
        formula,
        valueTooltip: formatOriginTooltip(foundry.utils.getProperty(actor.origins, `system.skills.${key}.value.mod`)),
        modTooltip: formatOriginTooltip(foundry.utils.getProperty(actor.origins, `system.skills.${key}.modifier.mod`)),
      };
    });

    const coreCapabilities = [];
    for (const [key, value] of Object.entries(actor.system.capabilities ?? {})) {
      if (["other", "naturewalk"].includes(key.toLowerCase())) continue;
      if (!value) continue;
      coreCapabilities.push({ key, label: game.i18n.localize(key), value });
    }

    const groupPref = foundry.utils.getProperty(game.user.flags?.ptu, `sheetV2Prefs.${actor.type}.inventory.group`) ?? "category";
    const categoryOrder = Object.keys(itemsCategorized);
    const inventorySections = groupPref === "flat"
      ? [{ key: "all", label: game.i18n.localize("ITEM.TypeItemPlural"), items: inventory.filter((i) => !i.container) }]
      : categoryOrder
        .map((cat) => ({
          key: cat,
          label: cat,
          items: (itemsCategorized[cat] ?? []).filter((i) => !i.container),
        }))
        .filter((section) => section.items.length > 0 || (this.isCharacter && editing));

    const naturePair = this.isPokemon ? CONFIG.PTU.data.natureData?.[actor.system.nature?.value] : null;
    const flavorPreference = naturePair
      ? (actor.natureLikes === actor.natureDislikes
        ? game.i18n.localize("PTU.ActorSheetV2.NoFlavorPreference")
        : game.i18n.format("PTU.ActorSheetV2.FlavorPreferenceValue", {
          likes: actor.natureLikes,
          dislikes: actor.natureDislikes,
        }))
      : "";
    const natureTooltip = naturePair
      ? `${naturePair[0] === naturePair[1] ? "Neutral" : `+${naturePair[0]} / -${naturePair[1]}`} (${flavorPreference})`
      : "";

    const useTutorPoints = Boolean(game.settings.get("ptu", "variant.useTutorPoints"));
    const classGroups = this.isCharacter ? buildClassGroups(feats) : [];
    const heldItems = this.isPokemon ? inventory.filter((i) => i.enabled) : [];

    const bioFields = this.isCharacter
      ? await this.#prepareBiographyEditors()
      : [];

    const contestStats = Object.entries(actor.system.contests?.stats ?? {}).map(([key, stat]) => ({
      key,
      label: game.i18n.localize(CONFIG.PTU.data.contestTypes?.[key] ?? key),
      statsValue: Number(stat.stats?.value ?? 0),
      statsMod: Number(stat.stats?.mod ?? 0),
      statsTotal: Number(stat.stats?.total ?? 0),
      statsTooltip: formatOriginTooltip(foundry.utils.getProperty(actor.origins, `system.contests.stats.${key}.stats`)),
      poffinsValue: Number(stat.poffins?.value ?? 0),
      poffinsMod: Number(stat.poffins?.mod ?? 0),
      poffinsTotal: Number(stat.poffins?.total ?? 0),
      poffinsTooltip: formatOriginTooltip(foundry.utils.getProperty(actor.origins, `system.contests.stats.${key}.poffins`)),
      reserves: Number(stat.reserves ?? 0),
      dice: Number(stat.dice ?? 0),
    }));
    const contestAppealTooltip = formatOriginTooltip(foundry.utils.getProperty(actor.origins, "system.contests.appeal.value"));

    const injuries = Number(health.injuries ?? 0);
    const hardened = Boolean(actor.system.modifiers?.hardened);
    const injuryEffects = [];
    if (hardened) {
      injuryEffects.push({ text: game.i18n.localize("PTU.HardenedEffect0") });
      if (injuries >= 1) injuryEffects.push({ text: game.i18n.localize("PTU.HardenedEffect1") });
      if (injuries >= 3) injuryEffects.push({ text: game.i18n.localize("PTU.HardenedEffect2") });
    }
    if (injuries >= 5) {
      injuryEffects.push({ text: game.i18n.localize("PTU.InjuryEffect1") });
      injuryEffects.push({
        text: hardened
          ? game.i18n.localize("PTU.HardenedEffect3")
          : game.i18n.format("PTU.InjuryEffect2", { injuries }),
      });
    }
    if (hardened && injuries >= 7) injuryEffects.push({ text: game.i18n.localize("PTU.HardenedEffect4") });
    if (hardened && injuries >= 9) injuryEffects.push({ text: game.i18n.localize("PTU.HardenedEffect5") });
    if (!hardened && injuries >= 10) injuryEffects.push({ text: game.i18n.localize("PTU.InjuryEffect3"), fatal: true });

    const baseStatModifiersList = Object.entries(actor.system.modifiers?.baseStats ?? {}).map(([key, mod]) => ({
      key,
      label: key.toUpperCase(),
      path: `system.modifiers.baseStats.${key}.value`,
      value: mod?.value ?? 0,
      total: mod?.total ?? 0,
      tooltip: formatOriginTooltip(foundry.utils.getProperty(actor.origins, `system.modifiers.baseStats.${key}.mod`)),
    }));

    const xpContext = buildXpContext(actor);
    xpContext.xpToTrainerPool = Boolean(game.settings.get("ptu", "automation.xpToTrainerPool"));
    xpContext.xpPool = Number(actor.system.level?.xpPool ?? 0);

    const ownedClasses = this.isCharacter
      ? classGroups.filter((g) => !g.isGeneral).map((g) => ({ key: g.key, name: g.name }))
      : [];

    const spiritValue = Number(actor.system.spirit?.value ?? 0);
    const spiritEffects = [
      { value: "3", active: spiritValue >= 3 },
      { value: "2", active: spiritValue === 2 },
      { value: "1", active: spiritValue === 1 },
      { value: "0", active: spiritValue === 0 },
      { value: "-1", active: spiritValue === -1 },
      { value: "-2", active: spiritValue === -2 },
      { value: "-3", active: spiritValue <= -3 },
    ].map((row) => ({
      ...row,
      effect: game.i18n.localize(`PTU.Spirit.EffectTable.${row.value}`),
    }));

    const spiritActionSections = [
      { key: "onTurn", labelKey: "PTU.ActorSheetV2.OnTurn", items: spiritData.onTurn },
      { key: "reaction", labelKey: "PTU.ActorSheetV2.Reaction", items: spiritData.reaction },
      { key: "extended", labelKey: "PTU.ActorSheetV2.Extended", items: spiritData.extended },
    ];

    return {
      ...context,
      actor,
      isCharacter: this.isCharacter,
      isPokemon: this.isPokemon,
      editing,
      editable: editing,
      isEditable: this.isEditable,
      isGM: game.user.isGM,
      ballStyle: this.ballStyle,
      usePP,
      spiritEnabled,
      useTutorPoints,
      tabs: this._getTabs(),
      types: buildTypePills(actor.types),
      effectiveness: buildEffectiveness(actor),
      activeStages: buildActiveStages(actor),
      conditions,
      effects,
      hp: {
        ...health,
        percent: hpPercent,
        barPercent: hpBarPercent,
        injuryPercent,
        state: hpState,
        tooltip: hpTooltipParts.join(" | "),
        injuryPenalty: Math.round((hardened ? Math.min(injuries, 5) : injuries) * 10),
        hardened,
        effects: injuryEffects,
      },
      apPercent,
      apDepletedPercent,
      ppPercent: actor.system.pp?.max ? Math.clamp(Math.round((actor.system.pp.value / actor.system.pp.max) * 100), 0, 100) : 0,
      apTooltip: apTooltipParts.join(" | "),
      xp: xpContext,
      loafingWarning,
      natureTooltip,
      flavorPreference,
      natures: CONFIG.PTU.data.natureData,
      bond: {
        key: spiritEnabled ? "friendship" : "loyalty",
        label: game.i18n.localize(spiritEnabled ? "PTU.Spirit.Friendship" : "PTU.Loyalty"),
        value: Number(spiritEnabled ? (actor.system.friendship ?? 0) : (actor.system.loyalty ?? 0)),
      },
      spirit: {
        value: spiritValue,
        min: Number(actor.system.spirit?.min ?? -3),
        max: Number(actor.system.spirit?.max ?? 3),
        weary: Boolean(actor.system.spirit?.weary),
        effects: spiritEffects,
      },
      moneyDisplay,
      totalWealth,
      totalWealthDisplay,
      heldItems,
      statsList,
      statChartData: buildStatChartData(actor),
      skillsList,
      skillOptions: skillsList
        .map((s) => ({ value: s.key, label: game.i18n.localize(s.labelKey) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      coreCapabilities,
      naturewalk: actor.system.capabilities?.naturewalk ?? "",
      weightClass: actor.species?.system?.size?.weightClass ?? null,
      capabilities,
      moves,
      struggles,
      maneuvers,
      movePool: actor.system.movePool,
      moveKeywords: collectKeywords(this._listItems.moves),
      moveTypes: collectMoveTypes(this._listItems.moves),
      classGroups,
      ownedClasses,
      featureKeywords: collectKeywords(this._listItems.features),
      feats,
      edges,
      pokeedges,
      abilities,
      inventory,
      inventorySections,
      inventoryCategories: Object.keys(itemsCategorized),
      spiritActions: spiritData,
      spiritActionSections,
      contestmoves,
      contestStats,
      contestAppealTooltip,
      recipes,
      bioFields,
      modifiersList: this.#prepareModifiersList(),
      baseStatModifiersList,
      alliance: actor._source.system?.alliance === null ? "neutral" : actor._source.system?.alliance ?? "default",
      allianceOptions: {
        default: game.i18n.format("PTU.Alliance.Default", {
          alliance: game.i18n.localize("PTU.Alliance." + (actor.hasPlayerOwner ? "Party" : "Opposition")),
        }),
        party: game.i18n.localize("PTU.Alliance.Party"),
        opposition: game.i18n.localize("PTU.Alliance.Opposition"),
        neutral: game.i18n.localize("PTU.Alliance.Neutral"),
      },
      expandedItems: this._expandedItems,
      sidebarCollapsed: Boolean(foundry.utils.getProperty(game.user.flags?.ptu, `sheetV2Prefs.${actor.type}.sidebarCollapsed`)),
    };
  }

  async #prepareBiographyEditors() {
    const bio = this.actor.system.biography ?? {};
    const fields = [
      ["physicalDescription", "PTU.PhysicalDescription"],
      ["background", "PTU.Background"],
      ["personality", "PTU.Personality"],
      ["goals", "PTU.Goals"],
      ["dreams", "PTU.Dreams"],
      ["obsessions", "PTU.Obsessions"],
    ];
    const out = [];
    for (const [key, label] of fields) {
      const raw = bio[key] ?? "";
      out.push({
        key,
        name: `system.biography.${key}`,
        label,
        value: raw,
        enriched: raw ? await TextEditorImpl.enrichHTML(raw, { async: true, relativeTo: this.actor }) : "",
      });
    }
    return out;
  }

  #prepareModifiersList() {
    const mods = this.actor.system.modifiers ?? {};
    const entries = [
      ["initiative", "PTU.Initiative"],
      ["statPoints", "PTU.StatPoint"],
      ["saveChecks", "PTU.SaveCheckLabel"],
      ["acBonus", "PTU.ActorSheetV2.AcBonus"],
      ["critRange", "PTU.CritRange"],
      ["effectRange", "PTU.EffectRange"],
      ["skillBonus", "PTU.ActorSheetV2.SkillBonus"],
      ["damageReduction.physical", "PTU.ActorSheetV2.DRPhysical"],
      ["damageReduction.special", "PTU.ActorSheetV2.DRSpecial"],
      ["evasion.physical", "PTU.ActorSheetV2.EvasionPhysical"],
      ["evasion.special", "PTU.ActorSheetV2.EvasionSpecial"],
      ["evasion.speed", "PTU.ActorSheetV2.EvasionSpeed"],
    ];
    return entries.map(([path, label]) => {
      const data = foundry.utils.getProperty(mods, path) ?? {};
      return {
        path: `system.modifiers.${path}.value`,
        label,
        value: data.value ?? 0,
        mod: data.mod ?? 0,
        total: data.total ?? 0,
        tooltip: formatOriginTooltip(foundry.utils.getProperty(this.actor.origins, `system.modifiers.${path}.mod`)),
      };
    });
  }

  async _preparePartContext(partId, context, options) {
    const partContext = await super._preparePartContext(partId, context, options);
    if (partContext.tabs?.[partId]) partContext.tab = partContext.tabs[partId];
    return partContext;
  }

  _onRender(context, options) {
    super._onRender(context, options);

    this.#applyBallThemeClass();
    this._renderModeToggle();
    this.element.classList.toggle("editing", this.isEditing);
    this.element.classList.toggle("play-mode", !this.isEditing);
    this.element.classList.toggle("sidebar-collapsed", Boolean(context.sidebarCollapsed));

    if (!this.isEditing) {
      for (const el of this.element.querySelectorAll("input, select, textarea")) {
        if (el.closest("ptu-item-list-controls")) continue;
        if (this.isEditable && (el.classList.contains("always-interactive") || el.closest(".always-interactive"))) continue;
        el.disabled = true;
      }
    }
    if (!this.isEditable) {
      for (const btn of this.element.querySelectorAll(".stepper button, .mini-stepper button, .qty-control button")) {
        btn.disabled = true;
      }
    }

    this._listenerController?.abort();
    this._listenerController = new AbortController();
    const { signal } = this._listenerController;

    this.#bindMeters(signal);
    this.#bindDirectInputs(signal);

    for (const ctrl of this.element.querySelectorAll("ptu-item-list-controls")) {
      ctrl.attachApp(this);
    }

    // Re-open any expanded summaries after re-render.
    for (const itemId of this._expandedItems) {
      const row = this.element.querySelector(`.item-row[data-item-id="${itemId}"]`);
      if (row) this.#renderSummaryIntoRow(row, itemId);
    }

    this.#bindContextMenu();
  }

  #applyBallThemeClass() {
    for (const cls of Array.from(this.element.classList)) {
      if (cls.startsWith(BALL_THEME_PREFIX)) this.element.classList.remove(cls);
    }
    this.element.classList.add(`${BALL_THEME_PREFIX}${this.ballStyle}`);
  }

  _renderModeToggle() {
    const header = this.element.querySelector(".window-header");
    if (!header) return;
    let toggle = header.querySelector(".mode-slider");
    if (!this.isEditable) {
      toggle?.remove();
      return;
    }
    const label = game.i18n.localize(this._editing ? "PTU.SheetModePlay" : "PTU.SheetModeEdit");
    if (!toggle) {
      toggle = document.createElement("slide-toggle");
      toggle.classList.add("mode-slider");
      toggle.addEventListener("change", this._onChangeSheetMode.bind(this));
      toggle.addEventListener("dblclick", (event) => event.stopPropagation());
      toggle.addEventListener("pointerdown", (event) => event.stopPropagation());
      header.prepend(toggle);
    }
    toggle.checked = this._editing;
    toggle.dataset.tooltip = label;
    toggle.setAttribute("aria-label", label);
  }

  async _onChangeSheetMode(event) {
    if (!this.isEditable) return;
    this._editing = event.currentTarget.checked;
    await this.render();
  }

  #bindMeters(signal) {
    for (const meter of this.element.querySelectorAll('.meter > [role="meter"]:has(> input)')) {
      const label = meter.querySelector(":scope > .label");
      const input = meter.querySelector(":scope > input");
      if (!label || !input) continue;

      const setEdit = (edit) => {
        if (edit && (!this.isEditable || input.disabled)) return;
        label.hidden = edit;
        input.hidden = !edit;
        if (edit) {
          input.dataset.original = input.value;
          input.dataset.stepped = "";
          input.focus();
          input.select();
        }
      };

      meter.addEventListener("click", (event) => {
        if (event.target.closest("button") || event.target === input) return;
        setEdit(true);
      }, { signal });

      input.addEventListener("input", () => {
        input.dataset.stepped = "";
      }, { signal });

      input.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          input.value = input.dataset.original ?? input.value;
          input.dataset.stepped = "";
          setEdit(false);
        } else if (event.key === "Enter") {
          event.preventDefault();
          input.blur();
        } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          const raw = input.value.trim();
          const parsed = raw === "" ? 0 : Number(raw.replace(/\s+/g, ""));
          if (!Number.isFinite(parsed)) return;
          let next = Math.trunc(parsed) + (event.key === "ArrowUp" ? 1 : -1);
          if (input.dataset.min !== undefined && input.dataset.min !== "") next = Math.max(Number(input.dataset.min), next);
          if (input.dataset.max !== undefined && input.dataset.max !== "") next = Math.min(Number(input.dataset.max), next);
          input.value = String(next);
          input.dataset.stepped = "true";
        }
      }, { signal });

      input.addEventListener("blur", () => {
        const shouldCommit = input.dataset.stepped === "true" && input.value !== input.dataset.original;
        input.dataset.stepped = "";
        setEdit(false);
        if (shouldCommit) input.dispatchEvent(new Event("change", { bubbles: true }));
      }, { signal });

      // Intercept delta strings like "+5" or "-12" before ActorSheetV2's submitOnChange casts them.
      if (input.dataset.deltaPath) {
        input.addEventListener("change", async (event) => {
          event.stopPropagation();
          const raw = input.value.trim();
          const path = input.dataset.deltaPath;
          const current = Number(foundry.utils.getProperty(this.actor, path) ?? 0);
          let next;
          if (/^[+-]\s*\d+$/.test(raw)) {
            next = current + Number(raw.replace(/\s+/g, ""));
          } else {
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) {
              input.value = String(current);
              return;
            }
            next = parsed;
          }
          if (input.dataset.min !== undefined && input.dataset.min !== "") next = Math.max(Number(input.dataset.min), next);
          if (input.dataset.max !== undefined && input.dataset.max !== "") next = Math.min(Number(input.dataset.max), next);
          await this.actor.update({ [path]: Math.trunc(next) });
        }, { signal });
      }
    }
  }

  #bindDirectInputs(signal) {
    for (const input of this.element.querySelectorAll("input[data-item-field]")) {
      input.addEventListener("change", async (event) => {
        event.stopPropagation();
        const itemId = input.dataset.itemId ?? input.closest("[data-item-id]")?.dataset.itemId;
        const item = this.actor.items.get(itemId);
        if (!item) return;
        const value = input.type === "number" ? Number(input.value) : input.value;
        if (input.type === "number" && (!Number.isFinite(value) || value < 0)) return;
        await item.update({ [input.dataset.itemField]: value });
      }, { signal });
    }
  }

  #bindContextMenu() {
    if (this.#contextMenu) return;
    this.#contextMenu = new ContextMenuImpl(this.element, ".item-row[data-item-id]", [
      {
        name: "Roll",
        icon: '<i class="fa-solid fa-dice-d20"></i>',
        condition: (el) => Boolean(this.#resolveItem(el.dataset.itemId)?.rollable),
        callback: (el) => this.#resolveItem(el.dataset.itemId)?.use?.({}),
      },
      {
        name: "Use",
        icon: '<i class="fa-solid fa-hand-pointer"></i>',
        condition: (el) => {
          const item = this.#resolveItem(el.dataset.itemId);
          return Boolean(item && !item.rollable && item.usable);
        },
        callback: (el) => this.#resolveItem(el.dataset.itemId)?.use?.({}),
      },
      {
        name: "Send to Chat",
        icon: '<i class="fa-solid fa-comment"></i>',
        callback: (el) => this.#resolveItem(el.dataset.itemId)?.sendToChat?.(),
      },
      {
        name: "Edit",
        icon: '<i class="fa-solid fa-edit"></i>',
        condition: (el) => {
          const item = this.#resolveItem(el.dataset.itemId);
          return Boolean(this.isEditable && item && item.type !== "condition");
        },
        callback: async (el) => {
          const item = await this.#getEditableItem(el.dataset.itemId);
          item?.sheet?.render({ force: true });
        },
      },
      {
        name: "Delete",
        icon: '<i class="fa-solid fa-trash"></i>',
        condition: (el) => this.isEditable && Boolean(this.actor.items.get(el.dataset.itemId)),
        callback: (el) => this.#deleteItemWithRestrictCheck(el.dataset.itemId, false),
      },
    ], { jQuery: false, fixed: true });
  }

  _filterListItems(listName, properties) {
    const items = this._listItems[listName] ?? [];
    switch (listName) {
      case "moves": return filterMoves(items, properties, this.actor.types);
      case "features": return filterFeatures(items, properties);
      case "inventory": return filterInventory(items, properties);
      case "effects": return filterEffects(items, properties);
      case "spirit": return filterSpirit(items, properties);
      default: return filterSimple(items, properties);
    }
  }

  _getItemSearchText(listName, itemId) {
    return this._searchIndex[listName]?.get(itemId);
  }

  _sortListItems(listName, mode) {
    return sortItems(this._listItems[listName] ?? [], mode).map((i) => i.flags?.ptu?.phantom ? i.realId : i.id);
  }

  #resolveItem(itemId) {
    return this.actor.items.get(itemId)
      ?? this.actor.phantomItems?.get(itemId)
      ?? this.actor.attacks?.get(itemId)
      ?? null;
  }

  async #getEditableItem(itemId) {
    const owned = this.actor.items.get(itemId);
    if (owned) return owned;
    const phantom = this.actor.phantomItems?.get(itemId);
    if (!phantom) return null;

    let itemData;
    const sourceUuid = phantom.flags?.ptu?.sourceUuid;
    const variantData = phantom.flags?.ptu?.phantomData;
    if (sourceUuid && variantData) {
      const sourceItem = await fromUuid(sourceUuid);
      if (sourceItem) {
        itemData = sourceItem.toObject();
        itemData.name = variantData.name;
        itemData.img = variantData.img;
        itemData.system.type = variantData.type;
        itemData.system.category = variantData.category;
        itemData.system.range = variantData.range;
        itemData.system.ac = variantData.ac;
        itemData.system.damageBase = variantData.damageBase;
        itemData.system.isStruggle = true;
        itemData.system.isRangedStruggle = variantData.isRangedStruggle ?? false;
      }
    }
    itemData ??= phantom.toObject();
    delete itemData._id;
    if (itemData.flags?.ptu) {
      delete itemData.flags.ptu.phantom;
      delete itemData.flags.ptu.sourceUuid;
      delete itemData.flags.ptu.phantomData;
    }
    foundry.utils.setProperty(itemData, "flags.ptu.materializedFrom", itemId);
    const created = await this.actor.createEmbeddedDocuments("Item", [itemData]);
    return created[0] ?? null;
  }

  async #renderActivitiesHtml(item) {
    const activities = item.visibleActivities ?? [];
    if (!activities.length) return "";
    const viewModel = activities.map((activity) => {
      const freq = CONFIG.PTU.data.frequencies[activity.frequency?.type];
      let freqText = "";
      if (freq) {
        const freqLabel = game.i18n.localize(freq.label);
        if (freq.limited) {
          const maxUses = Math.max(1, activity.frequency?.max ?? 1);
          const used = Number(activity.runtimeFlags?.used ?? 0);
          freqText = `${freqLabel} (${Math.max(0, maxUses - used)}/${maxUses})`;
        } else {
          freqText = freqLabel;
        }
      }
      const ac = Number(activity.effectiveAc) > 0 ? activity.effectiveAc : null;
      const damageBase = activity.damageBase;
      let db = null;
      if (damageBase) {
        if (!damageBase.isFormula) db = damageBase.postStab;
        else {
          const preview = activity.dbPreviewNumber;
          db = preview !== null ? `${preview}*` : "?*";
        }
      }
      return {
        id: activity.id,
        img: activity.displayImg,
        name: activity.displayName,
        chatFlavor: activity.description?.chatFlavor ?? "",
        ac,
        db,
        costIcons: buildActionCostIcons(activity.effectiveActionCost),
        freqText,
        showEot: Boolean(freq?.eot && (activity.runtimeFlags?.eot ?? 0) > 0),
        onCooldown: Boolean(activity.onCooldown),
      };
    });
    return foundry.applications.handlebars.renderTemplate(
      "systems/ptu/static/templates/actor-v2/partials/_activities.hbs",
      { activities: viewModel }
    );
  }

  async #renderSummaryIntoRow(row, itemId) {
    const item = this.#resolveItem(itemId);
    if (!item) return;
    let summary = row.querySelector(":scope > .item-summary");
    if (!summary) {
      summary = document.createElement("div");
      summary.classList.add("item-summary");
      await this._summaryRenderer.renderItemSummary(summary, item);
      const activitiesHtml = await this.#renderActivitiesHtml(item);
      if (!summary.innerHTML.trim() && !activitiesHtml) return;
      if (activitiesHtml) summary.insertAdjacentHTML("beforeend", activitiesHtml);
      const existing = row.querySelector(":scope > .item-summary");
      if (existing) {
        summary = existing;
      } else {
        row.append(summary);
      }
    }
    row.classList.add("expanded");
    summary.hidden = false;
  }

  async #deleteItemWithRestrictCheck(itemId, skipConfirm) {
    const item = this.actor.items.get(itemId);
    if (!item) return;

    const granter = this.actor.items.get(item.flags?.ptu?.grantedBy?.id ?? "");
    const parentGrant = Object.values(granter?.flags?.ptu?.itemGrants ?? {}).find((g) => g.id === item.id);
    if (granter && parentGrant?.onDelete === "restrict") {
      await DialogV2.prompt({
        window: { title: game.i18n.localize("PTU.ActorSheetV2.CannotDelete") },
        content: `<p>${game.i18n.format("PTU.ActorSheetV2.DeleteRestrictedByParent", { item: item.name, parent: granter.name })}</p>`,
      });
      return;
    }

    for (const grant of Object.values(item.flags?.ptu?.itemGrants ?? {})) {
      const grantee = this.actor.items.get(grant?.id ?? "");
      if (grantee?.flags?.ptu?.grantedBy?.id === item.id && grantee.flags.ptu.grantedBy.onDelete === "restrict") {
        await DialogV2.prompt({
          window: { title: game.i18n.localize("PTU.ActorSheetV2.CannotDelete") },
          content: `<p>${game.i18n.format("PTU.ActorSheetV2.DeleteRestrictedByChild", { item: item.name, child: grantee.name })}</p>`,
        });
        return;
      }
    }

    if (!skipConfirm) {
      const ok = await DialogV2.confirm({
        window: { title: game.i18n.format("PTU.ActorSheetV2.DeleteItemTitle", { name: item.name }) },
        content: `<p>${game.i18n.format("PTU.ActorSheetV2.DeleteItemPrompt", { name: item.name })}</p>`,
      });
      if (!ok) return;
    }
    await item.delete();
  }

  _onDragStart(event) {
    const row = event.currentTarget.closest("[data-item-id]");
    const item = row ? this.actor.items.get(row.dataset.itemId) : null;
    if (!item) return;
    event.dataTransfer.setData("text/plain", JSON.stringify(item.toDragData()));
  }

  async emulateItemDrop(data) {
    if (!this.isEditable) return;
    if (Hooks.call("dropActorSheetData", this.actor, this, data) === false) return;
    return this.#handleDropData(data);
  }

  async _onDrop(event) {
    if (!this.isEditable) return;
    const data = TextEditorImpl.getDragEventData(event);
    if (Hooks.call("dropActorSheetData", this.actor, this, data) === false) return;
    return this.#handleDropData(data, event.target);
  }

  async #handleDropData(data, target = null) {
    if (data.type === "pokedollar") {
      await this.#handlePokedollarDrop(data);
      return;
    }

    if (data.type !== "Item" || !data.uuid) return;
    const item = await Item.implementation.fromDropData(data);
    if (!item) return;

    if (item.type === "effect" || item.type === "condition") {
      if (typeof item.apply === "function") await item.apply([this.actor]);
      else await this.actor.createEmbeddedDocuments("Item", [item.toObject()]);
      return;
    }

    const classSection = target?.closest(".class-section");
    const invSection = target?.closest(".inventory-section");
    const dropRow = target?.closest(".item-row[data-item-id]");
    const dropTarget = dropRow ? this.actor.items.get(dropRow.dataset.itemId) : null;
    const isSameActor = this.actor.uuid === item.parent?.uuid;

    if (isSameActor) {
      const itemUpdates = {};
      if (item.type === "feat" && !item.isClass && classSection) {
        const nextClass = classSection.dataset.className || null;
        if ((item.system.class || null) !== nextClass) {
          itemUpdates["system.class"] = nextClass;
        }
      }

      if (item.type === "item" || item.type === "pokeball") {
        if (dropTarget?.id !== item.id) {
          let containerTarget = dropTarget;
          if (containerTarget?.isContainer === false && containerTarget.container?.id) {
            containerTarget = containerTarget.container;
          }
          if (containerTarget?.isContainer && containerTarget.id !== item.id) {
            if (item.flags?.ptu?.containerId !== containerTarget.id) {
              itemUpdates["flags.ptu.containerId"] = containerTarget.id;
            }
          } else if (item.flags?.ptu?.containerId) {
            itemUpdates["flags.ptu.-=containerId"] = null;
          }
        }

        const cat = invSection?.dataset.category;
        if (cat && cat !== "all" && item.system.category !== cat) {
          itemUpdates["system.category"] = cat;
        }
      }

      if (Object.keys(itemUpdates).length) {
        await item.update(itemUpdates);
      }

      if (dropTarget && dropTarget.id !== item.id) {
        const siblings = this.actor.items.filter((i) => i.type === item.type && i.id !== item.id);
        const sortUpdates = foundry.utils.performIntegerSort(item, { target: dropTarget, siblings });
        const updates = sortUpdates.map((u) => ({ _id: u.target.id, sort: u.update.sort }));
        if (updates.length) await this.actor.updateEmbeddedDocuments("Item", updates);
      }
      return;
    }

    const itemData = item.toObject();
    if (item.type === "feat" && classSection?.dataset.className) {
      itemData.system.class = classSection.dataset.className;
    }
    if ((item.type === "item" || item.type === "pokeball") && invSection?.dataset.category && invSection.dataset.category !== "all") {
      itemData.system.category = invSection.dataset.category;
    }

    const stackable = this.actor.getStackableItem?.(item);
    if (stackable) {
      const nextQty = Number(stackable.system.quantity ?? 0) + Math.max(1, Number(itemData.system.quantity ?? 1));
      await stackable.update({ "system.quantity": nextQty });
      return;
    }

    await this.actor.createEmbeddedDocuments("Item", [itemData]);
  }

  async #handlePokedollarDrop(data) {
    const amount = Number(data.data?.amount);
    if (!Number.isFinite(amount)) return;

    if (data.data.item) {
      const item = await fromUuid(data.data.item);
      if (!item) return;
      if ((this.actor.system.money ?? 0) < amount) {
        ui.notifications.error(`${this.actor.name} does not have enough money to pay for ${item.name}`);
        return;
      }
      await this.actor.update({ "system.money": this.actor.system.money - amount });
      const existing = this.actor.getStackableItem?.(item);
      if (existing && existing.system.quantity !== undefined) {
        const addQty = item.system.quantity > 0 ? Number(item.system.quantity) : 1;
        await existing.update({ "system.quantity": Math.ceil(Number(existing.system.quantity) || 0) + addQty });
      } else {
        await Item.create(item.toObject(), { parent: this.actor });
      }
      ui.notifications.info(`${this.actor.name} Paid ${amount} Poké for ${item.name} (New Total: ${this.actor.system.money})`);
      return;
    }

    await this.actor.update({ "system.money": (this.actor.system.money ?? 0) + amount });
    ui.notifications.info(`${this.actor.name} Gained ${amount} Poké (New Total: ${this.actor.system.money})`);
  }

  static async #onHealActor() {
    const actor = this.actor;
    const hp = actor.system.health.value;
    const maxHp = actor.system.health.max;
    const totalHp = actor.system.health.total;
    const injuries = actor.system.health.injuries;
    const pp = actor.system.pp.value;
    const maxPp = actor.system.pp.max;
    if (injuries === 0 && hp === maxHp && pp === maxPp) {
      ui.notifications.info(`${actor.name} is already at full health!`);
      return;
    }
    if (injuries <= 3) {
      await actor.update({ "system.health.value": totalHp, "system.health.injuries": 0, "system.pp.value": maxPp });
      await ChatMessage.create({
        speaker: { alias: actor.name },
        content: `${actor.name} was healed to full health! (${hp} -> ${totalHp}) and healed ${injuries} injuries! (${injuries} -> 0) and restored PP! (${pp} -> ${maxPp})`,
      });
      return;
    }
    const nextInjuries = Math.max(0, injuries - 3);
    await actor.update({ "system.health.injuries": nextInjuries });
    const newMax = actor.system.health.max;
    await actor.update({ "system.health.value": newMax, "system.pp.value": maxPp });
    await ChatMessage.create({
      speaker: { alias: actor.name },
      content: `${actor.name} was healed to full health! (${hp} -> ${newMax}) and healed 3 injuries! (${injuries} -> ${nextInjuries}) and restored PP! (${pp} -> ${maxPp})`,
    });
  }

  static async #onOpenNotes() {
    const actor = this.actor;
    let folder = game.settings.get("ptu", "worldNotesFolder");
    if (!folder && game.user.isGM) {
      await game.ptu.macros.initializeWorldNotes();
      folder = game.settings.get("ptu", "worldNotesFolder");
    }
    const journalId = actor.getFlag("ptu", "notesId");
    let entry = journalId ? await fromUuid(`JournalEntry.${journalId}`) : null;
    if (!entry) {
      if (!game.user.isGM) {
        ui.notifications.warn("Ask your GM to initialize notes for this actor.");
        return;
      }
      entry = await JournalEntry.create({
        name: `${actor.name} - Notes`,
        folder: folder && game.folders.get(folder) ? folder : null,
        ownership: foundry.utils.deepClone(actor.ownership),
        pages: [{
          name: "Notes",
          type: "text",
          ownership: foundry.utils.deepClone(actor.ownership),
          text: { content: actor.system.notes || "", format: 1 },
        }],
      });
      await actor.setFlag("ptu", "notesId", entry.id);
    }
    entry.sheet.render(true);
  }

  static #onOpenParty() {
    new PTUPartySheet({ actor: this.actor }).render(true);
  }

  static #onOpenTraining() {
    new CONFIG.PTU.ui.pokemonTraining.sheetClass({ actor: this.actor }).render(true);
  }

  static #onOpenDex() {
    new PTUDexSheet(this.actor, this.ballStyle).render(true);
  }

  _prepareSubmitData(event, form, formData, updateData) {
    const submitData = super._prepareSubmitData(event, form, formData, updateData);
    if (submitData.flags?.ptu?.theme) {
      submitData.flags.ptu.theme = submitData.flags.ptu.theme.toLowerCase().replace("ball", "").trim();
    }
    const alliance = submitData.system?.alliance;
    if (alliance === "default") {
      delete submitData.system.alliance;
      submitData.system["-=alliance"] = null;
    } else if (alliance === "neutral") {
      submitData.system.alliance = null;
    } else if (alliance !== undefined && !["party", "opposition"].includes(alliance)) {
      throw new Error("Invalid Alliance");
    }
    return submitData;
  }

  static #onPickImage() {
    if (!this.isEditing) return;
    new foundry.applications.apps.FilePicker.implementation({
      type: "image",
      current: this.actor.img,
      callback: (path) => this.actor.update({ img: path }),
    }).render({ force: true });
  }

  static async #onToggleSidebar() {
    const key = `sheetV2Prefs.${this.actor.type}.sidebarCollapsed`;
    const current = Boolean(foundry.utils.getProperty(game.user.flags?.ptu, key));
    await game.user.setFlag("ptu", key, !current);
    this.element.classList.toggle("sidebar-collapsed", !current);
  }

  static #onSwitchTab(_event, target) {
    const tabId = target.dataset.tab;
    if (!tabId) return;
    this.changeTab(tabId, "primary");
  }

  static async #onAdjustInjuries(_event, target) {
    if (!this.isEditable) return;
    const delta = Number(target.dataset.delta ?? 0);
    const current = Number(this.actor.system.health?.injuries ?? 0);
    const next = Math.clamp(current + delta, 0, 10);
    if (next !== current) await this.actor.update({ "system.health.injuries": next });
  }

  static async #onAdjustSpirit(_event, target) {
    if (!this.isEditable) return;
    const delta = Number(target.dataset.delta ?? 0);
    const spirit = this.actor.system.spirit ?? {};
    const next = Math.clamp(Number(spirit.value ?? 0) + delta, Number(spirit.min ?? -3), Number(spirit.max ?? 3));
    if (next !== Number(spirit.value ?? 0)) await this.actor.update({ "system.spirit.value": next });
  }

  static async #onAdjustBond(_event, target) {
    if (!game.user.isGM) return;
    const delta = Number(target.dataset.delta ?? 0);
    const field = game.settings.get("ptu", "variant.spiritPlaytest") ? "friendship" : "loyalty";
    const path = `system.${field}`;
    const current = Number(this.actor.system[field] ?? 0);
    const next = Math.clamp(current + delta, 0, 6);
    if (next !== current) await this.actor.update({ [path]: next });
  }

  static async #onAdjustQuantity(_event, target) {
    if (!this.isEditable) return;
    const itemId = target.dataset.itemId ?? target.closest("[data-item-id]")?.dataset.itemId;
    const item = this.actor.items.get(itemId);
    if (!item) return;
    const delta = Number(target.dataset.delta ?? 0);
    const next = Math.max(0, Number(item.system.quantity ?? 0) + delta);
    await item.update({ "system.quantity": next });
  }

  static async #onAdjustStage(_event, target) {
    if (!this.isEditable) return;
    const statKey = target.dataset.stat;
    const delta = Number(target.dataset.delta ?? 0);
    if (!statKey || statKey === "hp") return;
    const current = Number(this.actor.system.stats?.[statKey]?.stage?.value ?? 0);
    const next = Math.clamp(current + delta, -6, 6);
    if (next !== current) await this.actor.update({ [`system.stats.${statKey}.stage.value`]: next });
  }

  static async #onRollSkill(_event, target) {
    const skill = target.dataset.skill;
    if (!skill) return;
    await this.actor.attributes.skills[skill]?.roll();
  }

  static async #onRollSave() {
    await new Statistic(this.actor, {
      slug: "save-check",
      label: game.i18n.localize("PTU.ActorSheetV2.SaveCheck"),
      check: { type: "save-check", domains: ["save-check"], modifiers: [] },
      domains: [],
    }).roll({ skipDialog: false });
  }

  static async #onUseItem(event, target) {
    const itemId = target.closest("[data-item-id]")?.dataset.itemId;
    const item = this.#resolveItem(itemId);
    if (!item) return;
    await item.use?.({ event });
  }

  static async #onUseActivity(event, target) {
    const itemId = target.closest("[data-item-id]")?.dataset.itemId;
    const activityId = target.dataset.activityId;
    const item = this.#resolveItem(itemId);
    if (!item || !activityId) return;
    await item.use?.({ event, activityId });
  }

  static async #onToggleSummary(_event, target) {
    const row = target.closest(".item-row[data-item-id]");
    if (!row) return;
    const itemId = row.dataset.itemId;
    if (this._expandedItems.has(itemId)) {
      this._expandedItems.delete(itemId);
      row.classList.remove("expanded");
      const summary = row.querySelector(":scope > .item-summary");
      if (summary) summary.hidden = true;
      return;
    }
    this._expandedItems.add(itemId);
    await this.#renderSummaryIntoRow(row, itemId);
  }

  static async #onToggleItemEnable(_event, target) {
    if (!this.isEditable) return;
    const itemId = target.closest("[data-item-id]")?.dataset.itemId;
    await this.actor.items.get(itemId)?.toggleEnableState?.();
  }

  static #onItemToChat(_event, target) {
    const itemId = target.closest("[data-item-id]")?.dataset.itemId;
    this.#resolveItem(itemId)?.sendToChat?.();
  }

  static async #onItemEdit(_event, target) {
    if (!this.isEditable) return;
    const itemId = target.closest("[data-item-id]")?.dataset.itemId;
    const item = await this.#getEditableItem(itemId);
    item?.sheet?.render(true);
  }

  static async #onItemDelete(event, target) {
    if (!this.isEditable) return;
    const itemId = target.closest("[data-item-id]")?.dataset.itemId;
    await this.#deleteItemWithRestrictCheck(itemId, event.shiftKey);
  }

  static async #onItemCreate(_event, target) {
    if (!this.isEditable) return;
    const type = target.dataset.type;
    if (!type) return;
    const typeLabel = game.i18n.localize(`TYPES.Item.${type}`);
    const itemData = {
      name: game.i18n.format("DOCUMENT.New", { type: typeLabel }),
      type,
      system: {},
    };
    if (target.dataset.className) itemData.system.class = target.dataset.className;
    if (target.dataset.category && target.dataset.category !== "all") itemData.system.category = target.dataset.category;
    const [created] = await this.actor.createEmbeddedDocuments("Item", [itemData]);
    created?.sheet?.render(true);
  }

  static #onOpenXpPool() {
    new PTUXpPoolSheet({ actor: this.actor }).render(true);
  }

  static #onOpenTrainerLevelUp() {
    new CONFIG.PTU.ui.trainerLevelUp.sheetClass(this.actor).render(true);
  }

  static async #onApplyPendingXp() {
    if (!this.isEditable) return;
    const actor = this.actor;
    const exp = Number(actor.system.level?.exp ?? 0);
    const pendingExp = Number(actor.system.level?.pendingExp ?? 0);
    if (pendingExp <= 0) return;

    const capLevel = actor.attributes?.level?.cap?.current ?? 100;
    const capXp = Number(CONFIG.PTU.data.levelProgression?.[capLevel] ?? Infinity);
    const allowed = Math.max(0, capXp - exp);
    const applyExp = Math.min(pendingExp, allowed);
    const remaining = pendingExp - applyExp;

    if (applyExp === 0 && remaining > 0) {
      const ok = await DialogV2.confirm({
        window: { title: game.i18n.localize("PTU.LevelCapReached.Title") },
        content: `<p>${game.i18n.format("PTU.LevelCapReached.Content", { name: actor.name, levelCap: capLevel })}</p>`,
      });
      if (!ok) return;
      await actor.update({ "system.level.exp": exp + pendingExp, "system.level.pendingExp": 0 });
      return;
    }

    await actor.update({ "system.level.exp": exp + applyExp, "system.level.pendingExp": remaining });
  }

  static async #onPokemonLevelUp() {
    if (!this.isEditable) return;
    if (game.settings.get("ptu", "variant.pokemonAdvancement") !== "level-tied") return;
    const current = Number(this.actor.system.level?.current ?? 1);
    const softCap = Number(this.actor.system.level?.softCap ?? current);
    if (current >= softCap) return;
    const targetXp = CONFIG.PTU.data.levelProgression?.[softCap];
    if (targetXp === undefined || targetXp <= Number(this.actor.system.level?.exp ?? 0)) return;
    await this.actor.update({ "system.level.exp": targetXp, "system.level.pendingExp": 0 });
  }

  static #onOpenSpecies() {
    this.actor.species?.sheet?.render(true);
  }

  static #onOpenTrainer() {
    this.actor.trainer?.sheet?.render(true);
  }
}
