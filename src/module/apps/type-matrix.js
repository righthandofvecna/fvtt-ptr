const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

function prepareTypeMatrixContext(cacheTypes) {
  const effectiveness = foundry.utils.duplicate(cacheTypes);
  delete effectiveness.Untyped;

  let typeLength = Object.keys(effectiveness).length + 1;
  if (!game.settings.get("ptu", "homebrew.nuclearType") && effectiveness.Nuclear) typeLength--;
  if (!game.settings.get("ptu", "homebrew.shadowType") && effectiveness.Shadow) typeLength--;

  return {
    typeEffectiveness: effectiveness,
    types: Object.keys(cacheTypes.Untyped.effectiveness),
    typeLength,
  };
}

function attachTypeMatrixHighlights(html) {
  const grid = html.querySelector(".type-grid");
  if (!grid) return;
  const toggle = (active) => (event) => {
    const cell = event.target.closest(".type");
    if (!cell || !grid.contains(cell)) return;
    const { offensive, defensive } = cell.dataset;
    if (!offensive || !defensive) return;
    for (const el of grid.querySelectorAll(`.type[data-offensive="${offensive}"]`)) {
      el.classList.toggle("highlight-x", active);
    }
    for (const el of grid.querySelectorAll(`.type[data-defensive="${defensive}"]`)) {
      el.classList.toggle("highlight-y", active);
    }
  };
  grid.addEventListener("mouseover", toggle(true));
  grid.addEventListener("mouseout", toggle(false));
}

class TypeMatrix extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "type-matrix",
    classes: ["ptu-settings-menu"],
    position: {
      width: "auto",
      height: "auto",
    },
    window: {
      title: "PTU.TypeMatrix.Title",
      resizable: true,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/config/settings/types.hbs",
    },
  };

  constructor(options = {}) {
    super(options);
    this.cache = {};
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);

    if (this.cache.types === undefined) {
      this.cache.types = game.settings.get("ptu", "type.typeEffectiveness");
    }

    return {
      ...context,
      ...prepareTypeMatrixContext(this.cache.types),
      readOnly: true,
    };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    attachTypeMatrixHighlights(this.element);
  }
}

export { TypeMatrix, prepareTypeMatrixContext, attachTypeMatrixHighlights };
