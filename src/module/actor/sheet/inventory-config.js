import { bindDropZone, getDropData } from "../../../util/misc.js";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const DEFAULT_COLUMNS = {
  one: ["Key", "Medical", "Misc"],
  two: ["Money", "Pokemon Items", "PokeBalls", "TMs"],
};

const DEFAULT_CATEGORIES = [
  "Key",
  "Medical",
  "Food",
  "Equipment",
  "Pokemon Items",
  "PokeBalls",
  "TMs",
  "Misc",
  "Money",
];

function resolveItemColumns(actor) {
  const saved = actor.getFlag("ptu", "itemColumns");
  const counts = new Map();
  for (const cat of DEFAULT_CATEGORIES) counts.set(cat, 0);

  for (const item of [...(actor.itemTypes.item ?? []), ...(actor.itemTypes.pokeball ?? [])]) {
    const defaultCat = item.type === "pokeball" ? "PokeBalls" : "Misc";
    const cat = item.system.category || defaultCat;
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }

  const columns = { one: [], two: [] };
  const placed = new Set();

  const source = saved ?? DEFAULT_COLUMNS;
  for (const key of ["one", "two"]) {
    for (const cat of source[key] ?? []) {
      if (placed.has(cat)) continue;
      columns[key].push(cat);
      placed.add(cat);
    }
  }

  // Also include legacy `available` entries so previously hidden categories remain visible.
  const unassigned = new Set([
    ...(saved?.available ?? []),
    ...counts.keys(),
  ]);

  let countOne = columns.one.reduce((sum, cat) => sum + (counts.get(cat) ?? 0), 0);
  let countTwo = columns.two.reduce((sum, cat) => sum + (counts.get(cat) ?? 0), 0);

  for (const cat of [...unassigned].sort((a, b) => a.localeCompare(b))) {
    if (placed.has(cat)) continue;
    const catCount = counts.get(cat) ?? 0;
    const placeInOne = countOne < countTwo || (countOne === countTwo && columns.one.length <= columns.two.length);
    if (placeInOne) {
      columns.one.push(cat);
      countOne += catCount;
    } else {
      columns.two.push(cat);
      countTwo += catCount;
    }
    placed.add(cat);
  }

  return columns;
}

class InventoryConfigSheet extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ptu", "sheet", "actor", "gen8", "inventory", "config"],
    position: {
      width: 500,
      height: 300,
    },
    window: {
      title: "Inventory Configuration",
      resizable: true,
    },
    actions: {
      moveCategory: InventoryConfigSheet.#onMoveCategory,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/config/inventory-config-sheet.hbs",
    },
  };

  constructor(sheet, options = {}) {
    const id = `inventory-config-${sheet.actor.id}`;
    const existing = foundry.applications.instances.get(id);
    if (existing instanceof InventoryConfigSheet) {
      existing.bringToFront();
      return existing;
    }
    super({ ...options, id });
    this.object = sheet;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return {
      ...context,
      object: this.object,
      columns: resolveItemColumns(this.object.actor),
      ballStyle: this.object.ballStyle,
    };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;

    for (const li of html.querySelectorAll('li.item[draggable="true"]')) {
      li.addEventListener("dragstart", (event) => this._dragStart(event));
      bindDropZone(li, (event) => this._onDrop(event));
    }

    for (const box of html.querySelectorAll(".swsh-box")) {
      bindDropZone(box, (event) => this._onDrop(event));
    }
  }

  static #onMoveCategory(_event, target) {
    this._moveCategory(target, target.dataset.destination);
  }

  _moveCategory(target, destination) {
    if (destination !== "one" && destination !== "two") return;
    const item = target.closest("li.item");
    const column = item?.dataset.column;
    const category = item?.dataset.category;
    if ((column !== "one" && column !== "two") || !category || column === destination) return;

    const columns = resolveItemColumns(this.object.actor);
    columns[column] = columns[column].filter(c => c !== category);
    columns[destination].push(category);
    this.object.actor.setFlag("ptu", "itemColumns", columns).then(() => this.render());
  }

  _dragStart(event) {
    const li = event.currentTarget;
    event.dataTransfer.setData("text/plain", JSON.stringify({
      type: "category",
      source: this.id,
      category: li.dataset.category,
      column: li.dataset.column,
    }));
  }

  _onDrop(event) {
    event.preventDefault();
    event.stopPropagation();
    const data = getDropData(event);
    if (!data || data.type !== "category" || this._dropBlock) return;

    const column = event.currentTarget.dataset.column;
    const category = event.currentTarget.dataset.category;
    if ((column !== "one" && column !== "two") || (data.column !== "one" && data.column !== "two")) return;
    if (data.column === column && data.category === category) return;

    const columns = resolveItemColumns(this.object.actor);
    columns[data.column] = columns[data.column].filter(c => c !== data.category);

    const targetIndex = category ? columns[column].indexOf(category) : -1;
    if (targetIndex >= 0) columns[column].splice(targetIndex, 0, data.category);
    else columns[column].push(data.category);

    this._dropBlock = true;
    this.object.actor.setFlag("ptu", "itemColumns", columns)
      .then(() => this.render())
      .finally(() => {
        this._dropBlock = false;
      });
  }
}

export { InventoryConfigSheet, resolveItemColumns };
