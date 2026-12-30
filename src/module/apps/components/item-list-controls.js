import PTUFilterMenu from "./filter-menu.js";

const FILTER_DEBOUNCE_MS = 200;

export default class PTUItemListControlsElement extends HTMLElement {
  static tagName = "ptu-item-list-controls";

  #controller = null;
  #filterMenu = null;
  #filterOptions = [];
  #sortModes = [];
  #groupModes = [];
  #debouncedFilter = null;
  #searchInput = null;
  #clearButton = null;
  #filterButton = null;
  #sortButton = null;
  #groupButton = null;
  #app = null;

  static partitionFilters(filters) {
    const included = new Set();
    const excluded = new Set();
    for (const key of filters ?? []) {
      if (key.startsWith("!")) excluded.add(key.slice(1));
      else included.add(key);
    }
    return { included, excluded };
  }

  static passesFilter(included, excluded, key, matches) {
    if (included.has(key) && !matches) return false;
    if (excluded.has(key) && matches) return false;
    return true;
  }

  get listName() {
    return this.getAttribute("for") ?? "";
  }

  get keepEmpty() {
    return this.hasAttribute("keep-empty");
  }

  get state() {
    this.#app._filters ??= {};
    return (this.#app._filters[this.listName] ??= { name: "", properties: new Set() });
  }

  attachApp(app) {
    this.#app = app;
    if (this.#searchInput) this.#searchInput.value = this.state.name ?? "";
    this.updateFilterButton();
    this.updateSortButton();
    this.updateGroupButton();
    this.applyAll();
  }

  connectedCallback() {
    // Capture declarative datalist options before replacing children with the rendered toolbar.
    if (this.querySelector("datalist")) {
      this.#filterOptions = this.#parseOptions("filters");
      this.#sortModes = this.#parseOptions("sort");
      this.#groupModes = this.#parseOptions("group");
    }

    this.#debouncedFilter = foundry.utils.debounce(() => {
      if (!this.#app || !this.#searchInput) return;
      this.state.name = this.#searchInput.value.trim();
      this.#clearButton.hidden = !this.state.name && this.state.properties.size === 0;
      this.applyFilters();
    }, FILTER_DEBOUNCE_MS);

    this.replaceChildren(this.#buildToolbar());
    this.#activateListeners();
  }

  disconnectedCallback() {
    this.#controller?.abort();
    this.#filterMenu?.close();
    this.#filterMenu = null;
    this.#app = null;
  }

  #parseOptions(listType) {
    const datalist = this.querySelector(`datalist[data-list="${listType}"]`);
    if (!datalist) return [];
    return Array.from(datalist.querySelectorAll("option")).map((opt) => ({
      key: opt.value,
      label: opt.textContent.trim(),
      group: opt.dataset.group ?? "default",
      groupLabel: opt.dataset.groupLabel ?? "",
      icon: opt.dataset.icon ?? "",
    }));
  }

  #buildToolbar() {
    const search = document.createElement("search");
    search.classList.add("item-list-controls");

    const inputWrap = document.createElement("div");
    inputWrap.classList.add("search-input-wrap");

    const searchIcon = document.createElement("i");
    searchIcon.className = "fa-solid fa-magnifying-glass search-icon";

    const input = document.createElement("input");
    input.type = "search";
    input.classList.add("always-interactive");
    input.placeholder = this.getAttribute("label") || game.i18n.localize("PTU.ActorSheetV2.Search");
    input.value = this.#app ? (this.state.name ?? "") : "";
    this.#searchInput = input;

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "control-btn always-interactive";
    clearBtn.dataset.action = "clear";
    clearBtn.dataset.tooltip = game.i18n.localize("PTU.ActorSheetV2.ClearFilters");
    clearBtn.innerHTML = `<i class="fa-solid fa-xmark"></i>`;
    clearBtn.hidden = !input.value && (!this.#app || this.state.properties.size === 0);
    this.#clearButton = clearBtn;

    inputWrap.append(searchIcon, input, clearBtn);
    search.append(inputWrap);

    if (this.#filterOptions.length > 0) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "control-btn filter-btn always-interactive";
      btn.dataset.action = "filter";
      btn.dataset.tooltip = game.i18n.localize("PTU.ActorSheetV2.FilterHint");
      btn.innerHTML = `<i class="fa-solid fa-filter"></i><span class="filter-count" hidden></span>`;
      this.#filterButton = btn;
      search.append(btn);
    }

    if (this.#sortModes.length > 1) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "control-btn sort-btn always-interactive";
      btn.dataset.action = "sort";
      btn.innerHTML = `<i class="fa-solid fa-arrow-down-short-wide"></i>`;
      this.#sortButton = btn;
      search.append(btn);
    }

    if (this.#groupModes.length > 1) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "control-btn group-btn always-interactive";
      btn.dataset.action = "group";
      btn.innerHTML = `<i class="fa-solid fa-layer-group"></i>`;
      this.#groupButton = btn;
      search.append(btn);
    }

    return search;
  }

  #activateListeners() {
    this.#controller?.abort();
    this.#controller = new AbortController();
    const { signal } = this.#controller;

    this.#searchInput?.addEventListener("input", () => this.#debouncedFilter(), { signal });
    this.#searchInput?.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && this.#searchInput.value) {
        event.stopPropagation();
        this.#searchInput.value = "";
        this.state.name = "";
        this.#clearButton.hidden = this.state.properties.size === 0;
        this.applyFilters();
      }
    }, { signal });

    this.#clearButton?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.clearFilters();
    }, { signal });

    if (this.#filterButton && this.#filterOptions.length > 0) {
      this.#filterMenu = new PTUFilterMenu(
        this,
        this,
        '[data-action="filter"]',
        this.#filterOptions
      );
    }

    this.#sortButton?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.#cyclePref("sort", this.#sortModes);
    }, { signal });

    this.#groupButton?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.#cyclePref("group", this.#groupModes);
    }, { signal });
  }

  #getPrefKey(kind) {
    const type = this.#app?.actor?.type ?? "character";
    return `sheetV2Prefs.${type}.${this.listName}.${kind}`;
  }

  getPref(kind, fallback) {
    return foundry.utils.getProperty(game.user.flags?.ptu, this.#getPrefKey(kind)) ?? fallback;
  }

  async #cyclePref(kind, modes) {
    const current = this.getPref(kind, modes[0]?.key);
    const idx = Math.max(0, modes.findIndex((m) => m.key === current));
    const next = modes[(idx + 1) % modes.length];
    await game.user.setFlag("ptu", this.#getPrefKey(kind), next.key);
    if (kind === "sort") {
      this.updateSortButton();
      this.applySorting();
    } else {
      this.updateGroupButton();
      this.#app?.render({ parts: [this.listName] });
    }
  }

  updateFilterButton() {
    if (!this.#filterButton) return;
    const count = this.state.properties.size;
    this.#filterButton.classList.toggle("active", count > 0);
    const badge = this.#filterButton.querySelector(".filter-count");
    if (badge) {
      badge.textContent = String(count);
      badge.hidden = count === 0;
    }
    if (this.#clearButton) {
      this.#clearButton.hidden = !this.state.name && count === 0;
    }
  }

  updateSortButton() {
    if (!this.#sortButton || this.#sortModes.length === 0) return;
    const key = this.getPref("sort", this.#sortModes[0].key);
    const mode = this.#sortModes.find((m) => m.key === key) ?? this.#sortModes[0];
    this.#sortButton.dataset.tooltip = `${game.i18n.localize("PTU.ActorSheetV2.Sort")}: ${mode.label}`;
    const icon = this.#sortButton.querySelector("i");
    if (icon && mode.icon) icon.className = mode.icon;
  }

  updateGroupButton() {
    if (!this.#groupButton || this.#groupModes.length === 0) return;
    const key = this.getPref("group", this.#groupModes[0].key);
    const mode = this.#groupModes.find((m) => m.key === key) ?? this.#groupModes[0];
    this.#groupButton.dataset.tooltip = `${game.i18n.localize("PTU.ActorSheetV2.Group")}: ${mode.label}`;
    const icon = this.#groupButton.querySelector("i");
    if (icon && mode.icon) icon.className = mode.icon;
  }

  clearFilters() {
    this.state.name = "";
    this.state.properties.clear();
    if (this.#searchInput) this.#searchInput.value = "";
    this.updateFilterButton();
    this.applyFilters();
  }

  applyAll() {
    this.applyFilters();
    this.applySorting();
  }

  #getContainer() {
    return this.closest(".tab")?.querySelector(`[data-item-list="${this.listName}"]`)
      ?? this.#app?.element?.querySelector(`[data-item-list="${this.listName}"]`);
  }

  applyFilters() {
    const container = this.#getContainer();
    if (!container) return;

    const query = (this.state.name ?? "").toLocaleLowerCase(game.i18n.lang);
    const matchingIds = this.#app?._filterListItems?.(this.listName, this.state.properties) ?? null;

    for (const row of container.querySelectorAll(".item-row[data-item-id]")) {
      const id = row.dataset.itemId;
      let textOk = !query;
      if (query) {
        const searchIndex = this.#app?._getItemSearchText?.(this.listName, id);
        if (searchIndex !== undefined) {
          textOk = searchIndex.includes(query);
        } else {
          const nameText = (row.dataset.itemName ?? row.querySelector(".item-name")?.textContent ?? "").toLocaleLowerCase(game.i18n.lang);
          textOk = nameText.includes(query);
        }
      }
      const filterOk = matchingIds === null || matchingIds.has(id);
      row.hidden = !(textOk && filterOk);
    }

    for (const row of container.querySelectorAll(".item-row[data-item-id]")) {
      if (!row.hidden) continue;
      if (row.querySelector(".container-contents .item-row:not([hidden])")) {
        row.hidden = false;
      }
    }

    if (!this.keepEmpty) {
      for (const section of container.querySelectorAll(".item-section")) {
        const hasVisible = section.querySelector(".item-row:not([hidden])") !== null;
        section.hidden = !hasVisible && (Boolean(query) || this.state.properties.size > 0);
      }
    }
  }

  applySorting() {
    const container = this.#getContainer();
    if (!container || this.#sortModes.length === 0) return;

    const mode = this.getPref("sort", this.#sortModes[0].key);
    const sortedIds = this.#app?._sortListItems?.(this.listName, mode);
    if (!sortedIds) return;

    const orderMap = new Map(sortedIds.map((id, idx) => [id, idx]));
    for (const list of container.querySelectorAll(".item-rows")) {
      const rows = Array.from(list.querySelectorAll(":scope > .item-row[data-item-id]"));
      if (rows.length < 2) continue;
      rows.sort((a, b) => (orderMap.get(a.dataset.itemId) ?? Infinity) - (orderMap.get(b.dataset.itemId) ?? Infinity));
      for (const row of rows) list.append(row);
    }
  }
}
