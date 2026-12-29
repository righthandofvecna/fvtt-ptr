import { bindDropZone, getDropData } from "../../../util/misc.js";
import { PokemonGenerator } from "../../actor/pokemon/generator.js";
import { SpeciesGeneratorData } from "./document.js";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

export class PTUSpeciesMassGenerator extends HandlebarsApplicationMixin(ApplicationV2) {
  #isGenerating = false;
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["ptu", "pokemon", "generator"],
    position: {
      width: 350,
      height: "auto",
    },
    window: {
      title: "Species Mass-Generator",
    },
    form: {
      handler: PTUSpeciesMassGenerator.#onSubmitForm,
      submitOnChange: true,
      closeOnSubmit: false,
    },
    actions: {
      switchTab: PTUSpeciesMassGenerator.#onSwitchTab,
      generate: PTUSpeciesMassGenerator.#onGenerate,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/apps/species-mass-generator-sheet.hbs",
    },
  };

  constructor(options = {}) {
    super(options);
    this.data = new SpeciesGeneratorData();
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    await this.data.refresh();
    return {
      ...context,
      data: this.data,
    };
  }

  /** @override */
  _onFirstRender(context, options) {
    super._onFirstRender(context, options);
    bindDropZone(this.element, (event) => this._onDrop(event));
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const html = this.element;

    await Promise.all(
      Array.from(html.querySelectorAll(".linked-item"), (element) =>
        CONFIG.PTU.util.Enricher.enrichContentLinks(element)
      )
    );

    const tableSelect = html.querySelector("#tableSelect");
    tableSelect?.addEventListener("change", (event) => {
      event.stopPropagation();
      this.data.tableSelect.value = event.currentTarget.value;
      this.data.tableSelect.updated = true;
      this.render();
    });
  }

  static #onSwitchTab(event, target) {
    event.preventDefault();
    this.data.speciesTab = target.dataset.tab;
    this.render();
  }

  static async #onGenerate(event) {
    event.preventDefault();
    await this.close({ properClose: true });
  }

  static async #onSubmitForm(event, form, formData) {
    const data = formData.object;

    if (data.amount) {
      this.data.amount = Number(data.amount);
    }
    if (data.species && data.species != this.data.speciesField.value) {
      this.data.speciesField.value = data.species;
      this.data.speciesField.updated = true;
    }
    if (data.folder && data.folder != this.data.folderField.value) {
      this.data.folderField.value = data.folder;
      this.data.folderField.updated = true;
    }

    this.data.level.min = data["level.min"];
    this.data.level.max = data["level.max"];
    this.data.preventEvolution = data.preventEvolution || false;
    this.data.shinyChance = Number(data["shiny-chance"]) || 0;
    this.data.alphaChance = Number(data["alpha-chance"]) || 0;
    this.data.generateHeldItem = data.generateHeldItem || false;

    this.render();
  }

  async _onDrop(event) {
    event.preventDefault();
    const data = getDropData(event);
    if (!data) return;

    if (data.type === "Item") {
      const item = await fromUuid(data.uuid);
      if (item?.type !== "species") return;
      this.data.speciesField.value = data.uuid;
      this.data.speciesField.updated = true;
    } else if (data.type === "RollTable") {
      this.data.tableSelect.value = data.uuid;
      this.data.tableSelect.updated = true;
    } else if (data.type === "Folder") {
      this.data.folderField.value = data.uuid;
      this.data.folderField.updated = true;
    } else {
      return;
    }

    this.render();
  }

  /** @override */
  async close(options = {}) {
    if (options.properClose && !this.#isGenerating) {
      this.#isGenerating = true;
      try {
        await Promise.all([
          game.settings.set("ptu", "generation.defaultMassGeneratorLevelMin", this.data.level.min),
          game.settings.set("ptu", "generation.defaultMassGeneratorLevelMax", this.data.level.max),
          game.settings.set("ptu", "generation.defaultMassGeneratorPreventEvolution", this.data.preventEvolution),
          game.settings.set("ptu", "generation.defaultMassGeneratorShinyChance", this.data.shinyChance),
          game.settings.set("ptu", "generation.defaultMassGeneratorAlphaChance", this.data.alphaChance),
          game.settings.set("ptu", "generation.defaultMassGeneratorAmount", this.data.amount),
          game.settings.set("ptu", "generation.defaultMassGeneratorSpeciesTab", this.data.speciesTab),
          game.settings.set("ptu", "generation.defaultMassGeneratorSpeciesUuid", this.data.speciesField.value ?? ""),
          game.settings.set("ptu", "generation.defaultMassGeneratorTableUuid", this.data.tableSelect.value ?? ""),
          game.settings.set("ptu", "generation.defaultMassGeneratorFolderField", this.data.folderField.value ?? ""),
          game.settings.set("ptu", "generation.defaultMassGeneratorGenerateHeldItem", this.data.generateHeldItem ?? false),
        ]);
        await this.generate(await this.data.finalize());
      } catch (err) {
        this.#isGenerating = false;
        throw err;
      }
    }

    return super.close(options);
  }

  async generate(data) {
    const { species, table, amount, level, shinyChance: rawShinyChance, alphaChance: rawAlphaChance } = data;
    const folder = data.folder;
    const monsToGenerate = [];

    const preventEvolution = data.preventEvolution ?? false;
    const shinyChance = (rawShinyChance ?? 0) / 100;
    const alphaChance = (rawAlphaChance ?? 0) / 100;
    const buildMon = (monSpecies) => ({
      species: monSpecies,
      level: level.min == level.max ? level.min : Math.floor(Math.random() * (level.max - level.min + 1)) + level.min,
      shiny: Math.random() < shinyChance,
      alpha: Math.random() < alphaChance,
      folder,
    });

    if (species) {
      for (let i = 0; i < amount; i++) {
        monsToGenerate.push(buildMon(species));
      }
    } else if (table) {
      const { results } = await table.drawMany(amount, { displayChat: false });
      for (const result of results) {
        const drawnSpecies = (result.type === "document" || result.type === "compendium") && result.documentUuid
          ? await fromUuid(result.documentUuid)
          : null;

        if (!drawnSpecies) {
          console.error("Species not found for result:", result);
          continue;
        }

        monsToGenerate.push(buildMon(drawnSpecies));
      }
    }

    const actorsToGenerate = [];
    for (const mon of monsToGenerate) {
      const generator = new PokemonGenerator(mon.species);
      generator.level = mon.level;
      generator.shiny = mon.shiny;
      generator.alpha = mon.alpha;
      await generator.prepare({
        preventEvolution,
        generateHeldItem: data.generateHeldItem ?? false,
      });
      const generatorData = await generator.create({ folder: mon.folder, generate: false });

      actorsToGenerate.push({
        ...generatorData.actor,
        items: generatorData.items,
      });
    }

    await CONFIG.PTU.Actor.documentClasses.pokemon.createDocuments(actorsToGenerate, { keepEmbeddedIds: true });
  }
}
