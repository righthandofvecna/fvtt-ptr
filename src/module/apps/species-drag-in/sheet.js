import { PokemonGenerator } from "../../actor/pokemon/generator.js";
import { PTUSpecies } from "../../item/index.js";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

export class PTUSpeciesDragOptionsPrompt extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["ptu", "pokemon", "drag-in"],
    position: {
      width: 250,
      height: "auto",
    },
    window: {
      title: "Species Drag-In",
    },
    form: {
      handler: PTUSpeciesDragOptionsPrompt.#onSubmitForm,
      closeOnSubmit: true,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/apps/species-drag-prompt.hbs",
    },
  };

  #autoSubmitted = false;

  constructor(species, options = {}) {
    if (!(species instanceof PTUSpecies)) throw new Error("Species must be a valid PTUSPecies instance");
    super(options);

    this.species = species;
    this.x = options.x;
    this.y = options.y;
    this.skip = options.skip ?? false;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return {
      ...context,
      levelMinDefault: game.settings.get("ptu", "generation.defaultDexDragInLevelMin"),
      levelMaxDefault: game.settings.get("ptu", "generation.defaultDexDragInLevelMax"),
      shinyChanceDefault: Number(game.settings.get("ptu", "generation.defaultDexDragInShinyChance")),
      statRandomnessDefault: Number(game.settings.get("ptu", "generation.defaultDexDragInStatRandomness")),
      alphaChanceDefault: Number(game.settings.get("ptu", "generation.defaultDexDragInAlphaChance")),
      preventDefault: game.settings.get("ptu", "generation.defaultDexDragInPreventEvolution"),
      generateHeldItemDefault: game.settings.get("ptu", "generation.defaultDexDragInGenerateHeldItem"),
      species: this.species.name,
    };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    if (this.skip && !this.#autoSubmitted) {
      this.#autoSubmitted = true;
      this.element.requestSubmit();
    }
  }

  static async #onSubmitForm(event, form, formData) {
    const data = formData.object;
    await Promise.all([
      game.settings.set("ptu", "generation.defaultDexDragInLevelMin", data["level.min"]),
      game.settings.set("ptu", "generation.defaultDexDragInLevelMax", data["level.max"]),
      game.settings.set("ptu", "generation.defaultDexDragInShinyChance", data["shiny-chance"]),
      game.settings.set("ptu", "generation.defaultDexDragInStatRandomness", data["stat-randomness"]),
      game.settings.set("ptu", "generation.defaultDexDragInPreventEvolution", data["prevent-evolution"]),
      game.settings.set("ptu", "generation.defaultDexDragInAlphaChance", data["alpha-chance"]),
      game.settings.set("ptu", "generation.defaultDexDragInGenerateHeldItem", data["generate-held-item"] ?? false),
    ]);

    const generator = new PokemonGenerator(this.species, { x: this.x, y: this.y });
    await generator.prepare({
      minLevel: data["level.min"],
      maxLevel: data["level.max"],
      shinyChance: data["shiny-chance"],
      statRandomness: data["stat-randomness"],
      preventEvolution: data["prevent-evolution"],
      alphaChance: data["alpha-chance"],
      generateHeldItem: data["generate-held-item"] ?? false,
      saveDefault: false,
    });
    await generator.create();
  }
}
