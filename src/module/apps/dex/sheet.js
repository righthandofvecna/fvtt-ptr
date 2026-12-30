import { PokemonGenerator } from "../../actor/pokemon/generator.js";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

class PTUDexSheet extends HandlebarsApplicationMixin(ApplicationV2) {
  static speciesArtCache = new Map();
  static speciesMap = new Map();
  #searchTimeoutId = null;

  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["ptu", "sheet", "gen8", "dex"],
    position: {
      width: 625,
      height: 775,
    },
    window: {
      title: "PTU.DexSheet.Title",
      resizable: false,
    },
    form: {
      handler: PTUDexSheet.#onSubmitForm,
      submitOnChange: true,
      closeOnSubmit: false,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/apps/dex-sheet.hbs",
      scrollable: [".dex-grid"],
    },
  };

  constructor(actor, ballStyle, options = {}) {
    super(options);
    this.actor = actor;
    this.ballStyle = ballStyle;

    if (!this.allowedTypes.includes(this.actor.type)) {
      throw Error(`Actor type ${this.actor.type} is not allowed for this sheet.`);
    }

    this.hideSeen = false;
    this.hideOwned = false;
    this.hideUnknown = false;
    this.filter = "";
    this.speciesDocs = [];

    if (PTUDexSheet.speciesMap.size === 0) {
      this.#loadSpeciesDocs();
    } else {
      this.speciesDocs = Array.from(PTUDexSheet.speciesMap.values());
    }
  }

  get allowedTypes() {
    return ["character"];
  }

  async #loadSpeciesDocs() {
    const packs = Object.entries(game.settings.get("ptu", "compendiumBrowserPacks").species).reduce((acc, [id, value]) => {
      if (id === "ptu.species") {
        if (value.load === false) return acc.filter(packId => packId !== "ptu.species");
        return acc;
      }
      if (value?.load) acc.push(id);
      return acc;
    }, ["ptu.species"]);

    if (packs.length === 0) {
      ui.notifications.error("Please enable at least one species compendium from the Compendium Browser settings.");
      return;
    }

    const docs = [];
    for (const packId of packs) {
      const pack = game.packs.get(packId);
      if (!pack) continue;
      docs.push(...(await pack.getDocuments()));
    }

    this.speciesDocs = docs;
    PTUDexSheet.speciesMap = docs.reduce((map, s) => {
      map.set(s.slug, s);
      return map;
    }, new Map());

    if (this.rendered) this.render();
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const dex = foundry.utils.duplicate(this.actor.system.dex);
    const seen = new Set(dex.seen);
    const owned = new Set(dex.owned);

    const total = (this.speciesDocs ?? [])
      .map((species) => ({
        img: PTUDexSheet.speciesArtCache.get(species.slug) ?? "/systems/ptu/static/css/images/icons/dex_icon.png",
        id: species.slug,
        name: Handlebars.helpers.formatSlug(species.slug),
        number: species.system.number,
        seen: seen.has(species.slug),
        owned: owned.has(species.slug),
      }))
      .sort((a, b) => a.number - b.number);

    let selected = total;
    if (this.hideSeen) selected = selected.filter(s => !s.seen);
    if (this.hideOwned) selected = selected.filter(s => !s.owned);
    if (this.hideUnknown) selected = selected.filter(s => s.seen || s.owned);
    if (this.filter) {
      const query = this.filter.toLowerCase();
      selected = selected.filter(s => s.name.toLowerCase().includes(query));
    }

    return {
      ...context,
      ballStyle: this.ballStyle,
      dex: {
        total,
        selected,
      },
      hideSeen: this.hideSeen,
      hideOwned: this.hideOwned,
      hideUnknown: this.hideUnknown,
      search: this.filter,
    };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;

    for (const item of html.querySelectorAll(".dex-item")) {
      item.addEventListener("click", (event) => this._onClickDexItem(event));
      item.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        this._onClickDexItem(event);
      });
    }

    const search = html.querySelector("input[name='search']");
    if (search) {
      search.addEventListener("keyup", () => {
        clearTimeout(this.#searchTimeoutId);
        this.#searchTimeoutId = setTimeout(() => {
          this.#searchTimeoutId = null;
          this.submit();
        }, 300);
      });
      search.focus();
      // Resetting value moves the caret to the end after re-render.
      search.value = "";
      search.value = this.filter;
    }

    if (PTUDexSheet.speciesMap.size > 0 && PTUDexSheet.speciesArtCache.size === 0) {
      this._lazyLoadImages();
    }
  }

  _onClickDexItem(event) {
    const target = event.currentTarget;
    const id = target.dataset.id;
    if (!id) return;

    const current = target.classList.contains("owned") ? "owned"
      : target.classList.contains("seen") ? "seen"
        : "unknown";
    const states = ["unknown", "seen", "owned"];
    const nextIndex = states.indexOf(current) + (event.button === 0 ? 1 : -1);
    const next = states[nextIndex];
    if (!next) return;

    const update = {};
    if (current !== "unknown") {
      update[`system.dex.${current}`] = this.actor.system.dex[current].filter(s => s !== id);
    }
    if (next !== "unknown") {
      update[`system.dex.${next}`] = this.actor.system.dex[next].concat(id);
    }
    this.actor.update(update);

    target.classList.remove("seen", "owned");
    if (next !== "unknown") target.classList.add(next);

    const nameEl = target.querySelector(".dex-item-name");
    if (nameEl && (current === "unknown" || next === "unknown")) {
      nameEl.textContent = next === "unknown" ? "???" : Handlebars.helpers.formatSlug(id);
    }
  }

  async _lazyLoadImages() {
    if (!PTUDexSheet.speciesMap) return;

    const promises = [];
    const elements = this.element.querySelectorAll(".dex-item-img");

    for (let i = 0; i < elements.length; i++) {
      const element = elements[i];
      const slug = element.dataset.id ?? element.parentElement?.dataset.id;
      if (!slug) continue;

      const species = PTUDexSheet.speciesMap.get(slug);
      if (!species) continue;

      const imgPromise = PokemonGenerator.getImage(species)
        .then(img => PTUDexSheet.speciesArtCache.set(slug, img ?? "/systems/ptu/static/css/images/icons/dex_icon.png"))
        .then(() => {
          const imgEl = this.element?.querySelector(`.dex-item[data-id="${slug}"] .dex-item-img img`);
          if (imgEl) imgEl.src = PTUDexSheet.speciesArtCache.get(slug);
        });

      promises.push(imgPromise);

      if (promises.length >= 50 || i === elements.length - 1) {
        await Promise.all(promises);
        promises.length = 0;
      }
    }
  }

  /** @override */
  async close(options = {}) {
    clearTimeout(this.#searchTimeoutId);
    this.#searchTimeoutId = null;
    return super.close(options);
  }

  static async #onSubmitForm(event, form, formData) {
    const data = formData.object;
    this.hideUnknown = Boolean(data.hideUnknown);
    this.hideSeen = Boolean(data.hideSeen);
    this.hideOwned = Boolean(data.hideOwned);
    this.filter = data.search ?? "";
    if (this.rendered) this.render();
  }
}

export { PTUDexSheet };
