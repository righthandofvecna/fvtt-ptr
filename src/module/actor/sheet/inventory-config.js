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

class InventoryConfigSheet extends FormApplication {

  /** @override */
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      title: "Inventory Configuration",
      classes: ['ptu', 'sheet', 'actor', 'gen8', "inventory", "config"],
      template: 'systems/ptu/static/templates/config/inventory-config-sheet.hbs',
      width: 500,
      height: 300,
      resizable: true,
      dragDrop: [{dragSelector: ".item-list .item", dropSelector: ".swsh-box, .item-list .item"}]
    });
  }

  /** @override */
  getData() {
    const data = super.getData();
    data.columns = resolveItemColumns(this.object.actor);
    data.ballStyle = this.object.ballStyle;

    return data;
  }

  /** @override */
  render(force = false, options = {}) {
    if ($(`.inventory.config form#${this.object.id}`).length > 0 && options.source !== this.id) {
      const appId = $(`.inventory.config form#${this.object.id}`).parents('[data-appid]').data('appid');
      ui.windows[appId].bringToTop();
      return;
    }

    super.render(force, options);

    return this;
  }

  activateListeners(html) {
    super.activateListeners(html);

    html.find('.move-one').click((ev) => this._moveCategory(ev, "one"));
    html.find('.move-two').click((ev) => this._moveCategory(ev, "two"));

    html.find('li.item[draggable="true"]').each((i, li) => {
      li.addEventListener('dragstart', this._dragStart.bind(this), false);
    });
  }

  _moveCategory(event, destination) {
    if (destination !== "one" && destination !== "two") return;
    const item = event.currentTarget.closest("li.item");
    const column = item?.dataset.column;
    const category = item?.dataset.category;
    if ((column !== "one" && column !== "two") || !category || column === destination) return;

    const columns = resolveItemColumns(this.object.actor);
    columns[column] = columns[column].filter(c => c !== category);
    columns[destination].push(category);
    this.object.actor.setFlag("ptu", "itemColumns", columns).then(() => this.render(true, {source: this.id}));
  }

  _dragStart(event) {
    const li = event.currentTarget;
    const category = li.dataset.category;
    const column = li.dataset.column;

    event.dataTransfer.setData('text/plain', JSON.stringify({
      type: "category",
      source: this.id,
      category,
      column
    }));
  }

  /** @override */
  _onDrop(event) {
    const data = JSON.parse(event.dataTransfer.getData('text/plain'));
    if (data.type !== "category" || this._dropBlock) return;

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
    this.object.actor.setFlag("ptu", "itemColumns", columns).then(() => {
      this.render(true, {source: this.id});
      this._dropBlock = false;
    });
  }

  /** @override */
  async _updateObject() { }
}

export { InventoryConfigSheet, resolveItemColumns }