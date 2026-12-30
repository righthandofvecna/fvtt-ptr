import { sluggify } from "../../util/misc.js";

const ACTION_COST_ICONS = {
  standard: "systems/ptu/static/images/icons/StandardAction.svg",
  rapid:    "systems/ptu/static/images/icons/RapidAction.svg",
  shift:    "systems/ptu/static/images/icons/ShiftAction.svg",
  free:     "systems/ptu/static/images/icons/FreeAction.svg",
};

function buildActionCostIcons(actionCost) {
  if (!actionCost) return [];
  return Object.entries(ACTION_COST_ICONS)
    .filter(([key]) => actionCost[key])
    .map(([key, src]) => ({ src, label: key.charAt(0).toUpperCase() + key.slice(1) + " Action" }));
}

async function enrichEffect(item, text) {
  if (!text) return "";
  return foundry.applications.ux.TextEditor.implementation.enrichHTML(
    foundry.utils.duplicate(text),
    { async: true, relativeTo: item }
  );
}

function getBallStyle(actor) {
  if (actor.flags?.ptu?.theme) return actor.flags.ptu.theme;
  if (actor.type === "pokemon" && actor.system?.pokeball) {
    const ball = actor.system.pokeball.toLowerCase().replace("ball", "").trim();
    if (ball === "basic" || ball === "poke") return "default";
    return ball;
  }
  return "default";
}

function getUsageDisplay(item) {
  const freq = item.system.frequency?.type ? CONFIG.PTU.data.frequencies[item.system.frequency.type] : null;
  if (!freq) return null;
  const ud = {};
  if (freq.limited) {
    ud.limited = true;
    ud.remaining = Math.max(0, (item.system.frequency?.max ?? 1) - (item.flags?.ptu?.used ?? 0));
    ud.max = item.system.frequency?.max ?? 1;
  }
  if (freq.eot && item.flags?.ptu?.eot > 0) {
    ud.eot = true;
  }
  return Object.keys(ud).length > 0 ? ud : null;
}

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

export class TokenPanel extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "ptu-token-panel",
    window: {
      frame: false,
      positioned: false,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/apps/token-panel.hbs",
    },
  };

  #scrollPositions = new Map();

  get token() {
    return canvas.tokens.controlled.at(0)?.document ?? null;
  }

  get actor() {
    return this.token?.actor ?? game.user?.character ?? null;
  }

  get shouldShow() {
    return Boolean(this.actor) && game.user.settings.showTokenPanel;
  }

  /**
   * Debounce and slightly delayed request to re-render this panel. Necessary for situations where it is not possible
   * to properly wait for promises to resolve before refreshing the UI.
   */
  refresh = foundry.utils.debounce(this.render, 100);

  async _getItemData(item, { enrich = false } = {}) {
    const effectText = item.system.snippet || item.system.effect || "";
    return {
      name: item.name,
      img: item.img,
      id: item.id,
      effect: enrich ? await enrichEffect(item, effectText) : "",
      frequency: item.system.frequency ?? null,
      actionCost: item.system.actionCost ?? null,
      ap: item.system.ap ?? null,
      rollable: !!item.roll,
      onCooldown: item.onCooldown ?? false,
      usageDisplay: getUsageDisplay(item),
      actionCostIcons: buildActionCostIcons(item.system.actionCost ?? null),
    };
  }

  /** @override */
  async _prepareContext(options = {}) {
    const context = await super._prepareContext(options);
    const { actor } = this;
    if (!actor || !game.user.settings.showTokenPanel) return {
      ...context,
      user: { isGM: false },
      actor: null,
    };

    const show = {
      party: true, // Default to expanded
      ...game.user.getFlag("ptu", "TokenPanel.show") ?? {}
    };
    const undocked = game.user.getFlag("ptu", "settings.tokenPanelUndocked") ?? false;

    const showEffectiveness = game.settings.get("ptu", "metagame.showTypeEffectiveness");
    const targetActors = showEffectiveness
      ? [...game.user.targets].map(t => t.actor).filter(Boolean)
      : [];

    const getEffectivenessData = (type) => {
      if (!targetActors.length || !type) return null;
      const getTier = (val) => {
        if (val === 0) return { key: "immune", label: "Immune (0x)" };
        if (val < 1) return { key: "resist", label: "Not Very Effective (<1x)" };
        if (val === 1) return { key: "normal", label: "Normal (1x)" };
        if (val === 1.5) return { key: "super", label: "Supereffective (1.5x)" };
        return { key: "ultra", label: "Ultraeffective (2x+)" };
      };
      const tiers = targetActors.map(a => getTier(a.iwr?.getRealValue(type) ?? 1));
      if (tiers.some(t => t.key !== tiers[0].key)) return null;
      return tiers[0];
    };

    const attacks = [];
    const struggles = [];
    const maneuvers = [];
    const moveEnrichTasks = [];
    for (const [id, move] of actor.attacks.entries()) {
      if (!move.showInTokenPanel) continue;
      const isStruggle = Boolean(move.system.isStruggle);
      const isManeuver = !isStruggle && Boolean(move.system.keywords?.includes("Maneuver"));
      const data = {
        name: move.name,
        img: move.img,
        db: (() => {
          const db = move.damageBase;
          if (!db) return null;
          if (!db.isFormula) return db.postStab;
          const preview = move.dbPreviewNumber;
          return preview !== null ? `${preview}*` : "?*";
        })(),
        ac: move.system.ac > 0 ? move.system.ac : null,
        frequency: move.system.frequency ?? { type: "at-will", max: 0 },
        actionCost: move.system.actionCost ?? null,
        ap: move.system.ap ?? null,
        id,
        rollable: move.rollable,
        onCooldown: move.onCooldown ?? false,
        effect: "",
        range: move.system.range ?? "",
        keywords: move.system.keywords ?? [],
        hasAllyKeyword: (move.system.keywords ?? []).some(k => typeof k === "string" && k.toLowerCase() === "ally"),
        sort: move.sort ?? 0,
        effectiveness: getEffectivenessData(move.system.type),
        usageDisplay: getUsageDisplay(move),
        typeClass: move.system.type ? `type-${move.system.type.toLowerCase()}` : "",
      };
      if (move.system.category) data.category = `/systems/ptu/static/images/svg/types/${move.system.category.toLowerCase()}_bkg.svg`;
      if (move.system.type) data.type = { icon: CONFIG.PTU.data.typeEffectiveness[move.system.type]?.images.icon ?? CONFIG.PTU.data.typeEffectiveness["Untyped"].images.icon, name: move.system.type };
      data.actionCostIcons = buildActionCostIcons(move.system.actionCost ?? null);

      const shouldEnrichMove = !isStruggle && (isManeuver ? show.maneuvers : show.actions);
      if (shouldEnrichMove && move.system.effect) {
        moveEnrichTasks.push(enrichEffect(move, move.system.effect).then(html => { data.effect = html; }));
      }

      if (isStruggle) struggles.push(data);
      else if (isManeuver) maneuvers.push(data);
      else attacks.push(data);
    }

    const items = [...(actor.itemTypes.item ?? []), ...(actor.itemTypes.pokeball ?? [])].sort((a, b) => a.sort - b.sort).reduce((acc, item) => {
      if (!item.showInTokenPanel) return acc;
      if (item instanceof CONFIG.PTU.Item.documentClasses.pokeball) acc.balls.push(item);
      else acc.other.push(item);
      return acc;
    }, { balls: [], other: [] });

    const isCharacter = actor.type === "character";
    const visibleItems = (type) => (actor.itemTypes[type] ?? []).filter(i => i.showInTokenPanel).sort((a, b) => a.sort - b.sort);

    const featsPromise = Promise.all(
      visibleItems("feat").map(feat => this._getItemData(feat, { enrich: isCharacter && show.feats }))
    );
    const abilitiesPromise = Promise.all(
      visibleItems("ability").map(ability => this._getItemData(ability, { enrich: show.abilities }))
    );
    const edgesPromise = Promise.all([
      ...visibleItems("edge").map(edge => this._getItemData(edge, { enrich: show.edges })),
      ...visibleItems("pokeedge").map(async pokeedge => {
        const edgeData = await this._getItemData(pokeedge, { enrich: show.edges });
        edgeData.pokeedge = true;
        return edgeData;
      }),
    ]);
    const capabilitiesPromise = Promise.all(
      visibleItems("capability").map(capability => this._getItemData(capability, { enrich: show.capabilities }))
    );
    const effectsPromise = Promise.all(
      visibleItems("effect").map(async effect => ({
        parent: effect.parent.id,
        ...await this._getItemData(effect, { enrich: show.party }),
      }))
    );

    const heldItemPromise = (async () => {
      if (!undocked || !actor.system.heldItem || actor.system.heldItem === "None") return null;
      const heldName = actor.system.heldItem;
      const pack = game.packs.get("ptu.items");
      if (pack) {
        const slug = sluggify(heldName);
        const loaded = pack.contents.find(i => i.slug === slug || i.name === heldName);
        if (loaded) return { name: loaded.name, img: loaded.img || "icons/svg/item-bag.svg" };
        if (pack.indexed) {
          const entry = pack.index.find(i => i.name === heldName || sluggify(i.name) === slug);
          return { name: entry?.name || heldName, img: entry?.img || "icons/svg/item-bag.svg" };
        }
      }
      const item = await game.ptu.item.get(heldName, "item");
      return {
        name: item?.name || heldName,
        img: item?.img || "icons/svg/item-bag.svg",
      };
    })();

    const [, feats, abilities, edges, capabilities, effects, heldItem] = await Promise.all([
      Promise.all(moveEnrichTasks),
      featsPromise,
      abilitiesPromise,
      edgesPromise,
      capabilitiesPromise,
      effectsPromise,
      heldItemPromise,
    ]);

    let movement = [];
    movement.push(
      {name: "Overland", value: actor.system.capabilities?.overland ?? 0, icon: "fas fa-shoe-prints"},
      {name: "Swim", value: actor.system.capabilities?.swim ?? 0, icon: "fas fa-swimmer"},
      {name: "Burrow", value: actor.system.capabilities?.burrow ?? 0, icon: "fas fa-mountain"},
      {name: "Levitate", value: actor.system.capabilities?.levitate ?? 0, icon: "fas fa-feather"},
      {name: "Sky", value: actor.system.capabilities?.sky ?? 0, icon: "fab fa-fly"},
      {name: "Teleporter", value: actor.system.capabilities?.teleporter ?? 0, icon: "fas fa-people-arrows"},
      {name: "Throwing", value: actor.system.capabilities?.throwingRange ?? 0, icon: "fas fa-baseball-ball"},
    );

    movement = movement.filter(item => item.value !== 0);

    return {
      ...context,
      user: { isGM: game.user.isGM },
      actor,
      ballStyle: getBallStyle(actor),
      attacks: attacks.sort((a, b) => a.sort - b.sort),
      struggles,
      maneuvers: maneuvers.sort((a, b) => a.sort - b.sort),
      items,
      show,
      party: this.#getPartyInfo(),
      conditions: actor.itemTypes.condition || [],
      effects,
      feats,
      edges,
      capabilities,
      abilities,
      heldItem,
      movement,
      minimized: game.user.settings.tokenPanelMinimized ?? false,
    }
  }

  /** @override */
  async _preRender(context, options) {
    this.#scrollPositions.clear();
    if (this.element) {
      for (const el of this.element.querySelectorAll("[data-scroll-key]")) {
        this.#scrollPositions.set(el.dataset.scrollKey, el.scrollTop);
      }
    }
    return super._preRender(context, options);
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    for (const el of this.element.querySelectorAll("[data-scroll-key]")) {
      const saved = this.#scrollPositions.get(el.dataset.scrollKey);
      if (saved !== undefined) el.scrollTop = saved;
    }
    this._activateContentListeners(this.element);
  }

  _activateContentListeners(html) {
    for (const toggle of html.querySelectorAll(".tab-strip-tab, .top-panel-toggle")) {
      toggle.addEventListener("click", (event) => {
        const target = event.currentTarget.dataset.target;
        const isShown = game.user.getFlag("ptu", `TokenPanel.show.${target}`);
        game.user.setFlag("ptu", `TokenPanel.show.${target}`, !isShown);
        this.refresh();
      });
    }

    const minimizeBtn = html.querySelector(".tab-strip-minimize");
    if (minimizeBtn) {
      minimizeBtn.addEventListener("click", () => {
        const isMinimized = game.user.settings.tokenPanelMinimized ?? false;
        game.user.setFlag("ptu", "settings.tokenPanelMinimized", !isMinimized);
      });
    }

    for (const action of html.querySelectorAll(".action")) {
      action.addEventListener("click", (event) => {
        const itemId = event.currentTarget.dataset.id;
        const item = this.actor.items.get(itemId) ?? this.actor.phantomItems?.get(itemId) ?? this.actor.attacks?.get(itemId);
        if (!item) return;
        item.use({ event });
      });
      action.addEventListener("contextmenu", (event) => {
        const itemId = event.currentTarget.dataset.id;
        const item = this.actor.items.get(itemId) ?? this.actor.phantomItems?.get(itemId) ?? this.actor.attacks?.get(itemId);
        return item?.sheet?.render?.({force: true});
      });
    }

    const dexBtn = html.querySelector(".tab-strip-dex");
    if (dexBtn) {
      dexBtn.addEventListener("click", () => game.ptu.macros.pokedex());
    }

    const undockBtn = html.querySelector(".tab-strip-undock");
    if (undockBtn) {
      undockBtn.addEventListener("click", () => {
        game.user.setFlag("ptu", "settings.tokenPanelUndocked", true);
      });
    }

    for (const actor of html.querySelectorAll(".trainer, .pokemon")) {
      actor.addEventListener("click", (event) => {
        const target = event.currentTarget;
        clearTimeout(this._clickActorTimeout);
        this._clickActorTimeout = setTimeout(() => {
          const id = target.dataset.id;
          const actor = game.actors.get(id);
          if (!actor) return;

          const token = actor?.getActiveTokens(true)[0];
          if (!token) return;

          token.control({ releaseOthers: true });
          canvas.animatePan({ x: token.document.x, y: token.document.y });
        }, 200);
      });
      actor.addEventListener("dblclick", (event) => {
        clearTimeout(this._clickActorTimeout);
        const id = event.currentTarget.dataset.id;
        const actor = game.actors.get(id);
        if (!actor) return;

        actor.sheet.render(true);
      });
      actor.addEventListener("mouseover", (event) => {
        event.preventDefault();
        if (!canvas.ready) return;

        const id = event.currentTarget.dataset.id;
        const actor = game.actors.get(id);
        if (!actor) return;

        const tokens = actor?.getActiveTokens(true);
        if (tokens?.length == 0) return;

        if (tokens.every(token => token.isVisible)) {
          tokens.forEach(token => token._onHoverIn(event));
          this.highlights = tokens;
        }
      });
      actor.addEventListener("mouseout", (event) => {
        event.preventDefault();
        if (!canvas.ready) return;

        if (this.highlights?.length > 0) {
          this.highlights.forEach(token => token._onHoverOut(event));
          this.highlights = [];
        }
      });
      actor.addEventListener("dragstart", (event) => {
        const id = event.currentTarget.dataset.id;
        const actor = game.actors.get(id);
        if (!actor) return;

        event.dataTransfer.setData("text/plain", JSON.stringify({
          type: "Actor",
          uuid: actor.uuid,
        }));
      });
    }

    for (const item of html.querySelectorAll(".condition, .effect")) {
      item.addEventListener("click", (event) => {
        const target = event.currentTarget;
        clearTimeout(this._clickEffectTimeout);
        this._clickEffectTimeout = setTimeout(() => {
          const id = target.dataset.actorId;
          const actor = game.actors.get(id);
          if (!actor) return;

          const itemId = target.dataset.itemId;
          const item = actor.items.get(itemId);
          if (!item) return;

          item.increase();
        }, 200);
      });
      item.addEventListener("dblclick", (event) => {
        clearTimeout(this._clickEffectTimeout);
        const id = event.currentTarget.dataset.actorId;
        const actor = game.actors.get(id);
        if (!actor) return;

        const itemId = event.currentTarget.dataset.itemId;
        const item = actor.items.get(itemId);
        if (!item) return;

        item.sheet.render(true);
      });
      item.addEventListener("contextmenu", (event) => {
        const id = event.currentTarget.dataset.actorId;
        const actor = game.actors.get(id);
        if (!actor) return;

        const itemId = event.currentTarget.dataset.itemId;
        const item = actor.items.get(itemId);
        if (!item) return;

        if (event.shiftKey) return item.decrease();
        const action = item.system.value?.value > 1 ? "Decrease" : "Delete";
        foundry.applications.api.DialogV2.confirm({
          window: { title: `${action} ${item.name}?` },
          content: `<p>Are you sure you want to ${action.toLowerCase()} ${item.name}?</p>`,
          yes: { callback: () => item.decrease(), default: false },
          no: { default: true },
          rejectClose: false,
        });
      });
    }
  }

  #getPartyInfo() {
    const party = {
      trainer: null,
      pokemon: [],
      isTrainer: false,
    };
    if (this.actor.type == "pokemon") {
      (() => {
        // if a trainer is set, get the actor
        if (this.actor.flags?.ptu?.party?.trainer) {
          party.trainer = game.actors.get(this.actor.flags.ptu.party.trainer);

          return;
        }

        // Otherwise, try find the trainer from the user
        if (game.user.character && game.user.character.type == "trainer") {
          this.trainer = game.user.character;
          return;
        }

        // Otherwise, attempt to find the trainer from ownership permissions
        const pool = [];
        for (const [owner, value] of Object.entries(this.actor.ownership)) {
          if (owner == "default" || value < 3) continue;

          const user = game.users.get(owner);
          if (!user) continue;

          if (user.character && user.character.type == "character") {
            pool.push(user.character);
          }
        }
        if (pool.length == 1) {
          this.trainer = pool[0];
        }
      })()
    }
    else {
      party.trainer = this.actor;
      party.isTrainer = true;
    }

    if (!party.trainer) return party;

    const folder = party.trainer.folder;
    if (!folder) return party;

    const partyFolder = folder.children.find(folder => folder.folder.name == "Party")?.folder;
    if (!partyFolder) return party;

    const pokemon = partyFolder.contents.filter(actor => actor.type == "pokemon" &&
            actor.flags?.ptu?.party?.trainer == party.trainer.id &&
            !actor.flags?.ptu?.party?.boxed);

    if (pokemon.length > 0) party.pokemon = pokemon;
    return party;
  }

  /** @override */
  async render() {
    const undocked = game.user.getFlag("ptu", "settings.tokenPanelUndocked") ?? false;
    if (undocked && this.shouldShow) {
      // Remove the docked element from the DOM if it is currently rendered
      if (this.rendered) await super.close({ force: true, animate: false });
      document.querySelector("body").classList.remove("token-panel-open");
      document.querySelector("body").classList.remove("token-panel-minimized");
      // Create window lazily once; keep the instance alive so its position survives close/re-open cycles
      if (!this._window) this._window = new TokenPanelWindow();
      return this._window.render({ force: true, focus: false });
    }
    // Docked mode: close floating window if rendered, but keep the instance for position memory
    if (this._window?.rendered) this._window.close({ force: true, animate: false });
    if (!this.shouldShow) {
      document.querySelector("body").classList.remove("token-panel-open");
      document.querySelector("body").classList.remove("token-panel-minimized");
    } else {
      document.querySelector("body").classList.add("token-panel-open");
      if (game.user.settings.tokenPanelMinimized) {
        document.querySelector("body").classList.add("token-panel-minimized");
      } else {
        document.querySelector("body").classList.remove("token-panel-minimized");
      }
    }
    return super.render(...arguments);
  }
}

class TokenPanelWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "ptu-token-panel-window",
    classes: ["ptu", "token-panel-window"],
    position: {
      width: 560,
      height: 520,
    },
    window: {
      title: "Token Panel",
      resizable: true,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/apps/token-panel-window.hbs",
    },
  };

  #scrollPositions = new Map();

  /** @override */
  async _prepareContext(options = {}) {
    return game.ptu.tokenPanel._prepareContext(options);
  }

  /** @override */
  async _preRender(context, options) {
    this.#scrollPositions.clear();
    if (this.element) {
      for (const el of this.element.querySelectorAll("[data-scroll-key]")) {
        this.#scrollPositions.set(el.dataset.scrollKey, el.scrollTop);
      }
    }
    return super._preRender(context, options);
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    for (const el of this.element.querySelectorAll("[data-scroll-key]")) {
      const saved = this.#scrollPositions.get(el.dataset.scrollKey);
      if (saved !== undefined) el.scrollTop = saved;
    }
    game.ptu.tokenPanel._activateContentListeners(this.element);
    const dockBtn = this.element.querySelector(".tab-strip-dock");
    if (dockBtn) {
      dockBtn.addEventListener("click", async () => {
        await game.user.setFlag("ptu", "settings.tokenPanelUndocked", false);
        game.ptu.tokenPanel.render({ force: true });
      });
    }
  }

  /** @override */
  async close(options = {}) {
    const result = await super.close(options);
    // When user closes the window manually (not a forced close from docking), revert to docked
    if (!options.force) {
      await game.user.setFlag("ptu", "settings.tokenPanelUndocked", false);
      game.ptu.tokenPanel.render({ force: true });
    }
    return result;
  }
}