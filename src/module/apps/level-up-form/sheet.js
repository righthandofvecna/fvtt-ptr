import { bindDropZone, getDropData } from "../../../util/misc.js";
import { LevelUpData } from "./document.js";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

class LevelUpForm extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["ptu", "pokemon", "level-up"],
    position: {
      width: 560,
      height: "auto",
    },
    window: {
      title: "Level-Up Menu!",
      resizable: true,
    },
    form: {
      handler: LevelUpForm.#onSubmitForm,
      submitOnChange: true,
      closeOnSubmit: false,
    },
    actions: {
      finalize: LevelUpForm.#onFinalize,
      clearAbility: LevelUpForm.#onClearAbility,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/apps/level-up-form.hbs",
    },
  };

  #resolved = false;

  constructor(pokemon, options = {}) {
    super(options);

    this.data = pokemon instanceof LevelUpData ? pokemon : new LevelUpData(pokemon, options);
    this.resolve = options.resolve;
    this.#setParentSheetDisabled(true);
  }

  #setParentSheetDisabled(disabled) {
    const el = this.data?.pokemon?.sheet?.element;
    const node = el instanceof HTMLElement ? el : el?.[0];
    if (!node) return;
    node.style.filter = disabled ? "saturate(0.1) opacity(0.95)" : "";
    node.style.pointerEvents = disabled ? "none" : "";
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    await this.data.refresh();
    return {
      ...context,
      data: this.data,
      cssClass: "",
    };
  }

  /** @override */
  async _renderHTML(context, options) {
    const result = await super._renderHTML(context, options);
    if (result.content) {
      await Promise.all(
        Array.from(result.content.querySelectorAll(".linked-item"), async (element) => {
          const parent = element.parentElement;
          await CONFIG.PTU.util.Enricher.enrichContentLinks(element);
          if (parent?.classList.contains("locked")) {
            for (const child of parent.children) child.setAttribute("draggable", "false");
          }
        })
      );
    }
    return result;
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const html = this.element;

    for (const zone of html.querySelectorAll(".moves-dropzone")) {
      bindDropZone(zone, (event) => this.#onDrop(event), { dragoverClass: "dragover" });
    }

    for (const header of html.querySelectorAll(".ability-header")) {
      if (!header.querySelector(".border.select")) continue;
      bindDropZone(header, (event) => this.#onDrop(event));
    }

    for (const link of html.querySelectorAll(".ability .content-link")) {
      link.addEventListener("dragstart", (event) => this.#onDragStart(event));
    }

    const evolveSelect = html.querySelector("#evolve-select");
    evolveSelect?.addEventListener("change", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.currentTarget.value === this.data.evolutions.current.slug) return;
      const evolution = this.data.evolutions.available.find(e => e.slug == event.currentTarget.value);
      this.data.evolutions.current = evolution;
      this.render();
    });
  }

  #onDragStart(event) {
    event.stopPropagation();
    const { category, type, uuid, slug } = event.currentTarget.parentElement.dataset;
    event.dataTransfer.setData("text/plain", JSON.stringify({ uuid, slug, type, category }));
  }

  async #onDrop(event) {
    event.preventDefault();
    const data = getDropData(event);
    if (!data) return;

    if (data.type === "Item" && data.uuid) {
      const zone = event.currentTarget?.dataset?.zone;
      if (zone !== "known" && zone !== "available") return;

      const targetList = this.data.moves[zone];
      const sourceList = this.data.moves[zone === "known" ? "available" : "known"];
      if (targetList.some(m => m.uuid == data.uuid)) return;
      const idx = sourceList.findIndex(m => m.uuid == data.uuid);
      if (idx === -1) return;
      sourceList.splice(idx, 1);
      targetList.push({ uuid: data.uuid });
      this.render();
      return;
    }

    if (data.type === "ability" && data.uuid && data.category) {
      const zone = event.currentTarget?.dataset?.zone;
      if (!zone || event.currentTarget?.classList?.contains("locked")) return;

      this.data.clearAbility(zone);
      this.data.abilities.current[zone] = { uuid: data.uuid, category: data.category, slug: data.slug };
      for (const tier of ["basic", "advanced", "high"]) {
        this.data.abilities[tier] = this.data.abilities[tier].filter(
          a => a.uuid != data.uuid && (!data.slug || a.slug !== data.slug)
        );
      }
      this.render();
    }
  }

  static async #onSubmitForm(event, form, formData) {
    const data = foundry.utils.expandObject(formData.object);
    if (data.stats) {
      for (const [stat, value] of Object.entries(data.stats)) {
        this.data.stats[stat].newLevelUp = value.newLevelUp;
      }
    }
    this.render();
  }

  static async #onFinalize(event) {
    event.preventDefault();
    await this.close({ properClose: true });
  }

  static #onClearAbility(event, target) {
    event.preventDefault();
    const zone = target.dataset.zone;
    if (!zone || !this.data.abilities.current[zone]) return;
    this.data.clearAbility(zone);
    this.render();
  }

  /** @override */
  async close(options = {}) {
    try {
      if (!this.#resolved) {
        this.#resolved = true;
        if (options.properClose) {
          this.resolve?.(await this.data.finalize());
        } else {
          this.resolve?.();
        }
      }
    } finally {
      this.#setParentSheetDisabled(false);
    }
    return super.close(options);
  }
}

export { LevelUpForm };
