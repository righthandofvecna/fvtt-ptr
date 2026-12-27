const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

class PTUXpPoolSheet extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ptu", "sheet", "party", "xp-pool"],
    position: {
      width: 580,
      height: 600,
    },
    window: {
      title: "PTU.XPPoolSheet.Title",
      resizable: true,
    },
    actions: {
      levelUp: PTUXpPoolSheet.#onLevelUp,
      openActor: PTUXpPoolSheet.#onOpenActor,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/apps/xp-pool-sheet.hbs",
      scrollable: [""],
    },
  };

  constructor({ actor, ...options } = {}) {
    if (!actor) throw new Error("PTUXpPoolSheet requires an actor");
    super(options);
    this.trainer = actor.type === "pokemon" ? (actor.trainer ?? null) : actor;
    if (!this.trainer) throw new Error("PTUXpPoolSheet: could not resolve trainer");
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const trainer = this.trainer;
    const pool = trainer.system.level.xpPool ?? 0;
    const levelProgression = CONFIG.PTU.data.levelProgression;
    const maxLevel = Math.max(...Object.keys(levelProgression).map(Number));

    const buildRows = (actors) => actors.map(pokemon => {
      const exp = pokemon.system.level.exp ?? 0;
      const pendingExp = pokemon.system.level.pendingExp ?? 0;
      const totalEffective = exp + pendingExp;
      const effectiveLevel = pokemon._calculateLevel({ exp: totalEffective });
      const isMaxLevel = effectiveLevel >= maxLevel;

      const xpForNextLevel = isMaxLevel
        ? null
        : Math.max(0, levelProgression[effectiveLevel + 1] - totalEffective);

      const currentLevelFloor = levelProgression[effectiveLevel] ?? 0;
      const nextLevelXp = isMaxLevel ? totalEffective : levelProgression[effectiveLevel + 1];
      const progressInLevel = totalEffective - currentLevelFloor;
      const levelSize = nextLevelXp - currentLevelFloor;
      const progressPercent = isMaxLevel ? 100 : Math.round((progressInLevel / levelSize) * 100);

      return {
        actorId: pokemon.id,
        actorUuid: pokemon.uuid,
        name: pokemon.name,
        img: pokemon.img,
        currentLevel: pokemon.system.level.current,
        effectiveLevel,
        pendingExp,
        xpForNextLevel,
        isMaxLevel,
        canLevelUp: !isMaxLevel && pool >= xpForNextLevel,
        progressPercent: Math.min(Math.max(progressPercent, 0), 100),
        hasPending: pendingExp > 0,
      };
    });

    const party = [];
    const boxed = [];
    for (const actor of game.actors) {
      if (actor.type !== "pokemon" || actor.flags?.ptu?.party?.trainer !== trainer.id) continue;
      if (actor.flags?.ptu?.party?.boxed) boxed.push(actor);
      else party.push(actor);
    }

    return {
      ...context,
      trainer,
      pool,
      party: buildRows(party),
      boxed: buildRows(boxed),
    };
  }

  static async #onLevelUp(event, target) {
    event.preventDefault();
    const actorId = target.dataset.actorId;
    const cost = parseInt(target.dataset.cost);
    if (!actorId || isNaN(cost) || cost <= 0) return;

    const pokemon = game.actors.get(actorId);
    if (!pokemon) return;

    const currentPool = this.trainer.system.level.xpPool ?? 0;
    if (currentPool < cost) {
      ui.notifications.warn(game.i18n.localize("PTU.XPPoolSheet.InsufficientPool"));
      return;
    }

    await Promise.all([
      this.trainer.update({ "system.level.xpPool": currentPool - cost }),
      pokemon.update({ "system.level.pendingExp": (pokemon.system.level.pendingExp ?? 0) + cost }),
    ]);

    this.render();
  }

  static async #onOpenActor(event, target) {
    event.preventDefault();
    const uuid = target.dataset.actorUuid;
    const actor = await fromUuid(uuid);
    actor?.sheet?.render(true);
  }
}

export { PTUXpPoolSheet };
