export default class PTUFilterMenu {
  #controls;
  #trigger;
  #items;
  #element = null;
  #closeController = null;

  constructor(controls, container, selector, items) {
    this.#controls = controls;
    this.#items = items;
    this.#trigger = container.querySelector(selector);
    this.#trigger?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (this.#element) this.close();
      else this.open();
    });
  }

  open() {
    this.close();
    if (!this.#trigger) return;

    const { properties } = this.#controls.state;
    const groups = new Map();
    for (const item of this.#items) {
      const groupId = item.group ?? "default";
      if (!groups.has(groupId)) groups.set(groupId, { label: item.groupLabel ?? "", items: [] });
      groups.get(groupId).items.push(item);
    }

    const menu = document.createElement("nav");
    menu.classList.add("ptu-filter-menu");

    const list = document.createElement("menu");
    list.classList.add("context-items");

    for (const [groupId, group] of groups.entries()) {
      const groupEl = document.createElement("li");
      groupEl.classList.add("context-group");
      groupEl.dataset.groupId = groupId;

      if (group.label) {
        const heading = document.createElement("div");
        heading.classList.add("context-group-label");
        heading.textContent = group.label;
        groupEl.append(heading);
      }

      const subList = document.createElement("ol");
      for (const item of group.items) {
        const li = document.createElement("li");
        const stateClass = properties.has(item.key)
          ? "active"
          : properties.has(`!${item.key}`)
            ? "excluded"
            : "";
        li.className = `context-item filter-item ${stateClass}`.trim();
        li.dataset.filterKey = item.key;

        const icon = document.createElement("i");
        icon.className = "filter-indicator";
        const span = document.createElement("span");
        span.textContent = item.label;
        li.append(icon, span);

        li.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.#toggle(item.key, false, li);
        });
        li.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.#toggle(item.key, true, li);
        });

        subList.append(li);
      }

      groupEl.append(subList);
      list.append(groupEl);
    }

    if (properties.size > 0) {
      const footer = document.createElement("li");
      footer.classList.add("context-item", "filter-reset");
      const icon = document.createElement("i");
      icon.classList.add("fa-solid", "fa-rotate-left");
      const label = document.createElement("span");
      label.textContent = game.i18n.localize("PTU.ActorSheetV2.ClearFilters");
      footer.append(icon, label);
      footer.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this._controlsClear();
      });
      list.append(footer);
    }

    menu.append(list);
    document.body.append(menu);
    this.#element = menu;
    this.#position(menu, this.#trigger);

    this.#closeController = new AbortController();
    const { signal } = this.#closeController;
    document.addEventListener("pointerdown", (event) => {
      if (menu.contains(event.target) || this.#trigger.contains(event.target)) return;
      this.close();
    }, { signal, capture: true });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        this.close();
      }
    }, { signal });
    window.addEventListener("scroll", (event) => {
      if (menu.contains(event.target)) return;
      this.close();
    }, { signal, capture: true });
  }

  close() {
    this.#closeController?.abort();
    this.#closeController = null;
    this.#element?.remove();
    this.#element = null;
  }

  _controlsClear() {
    this.#controls.clearFilters();
    this.close();
  }

  #position(menu, trigger) {
    const rect = trigger.getBoundingClientRect();
    menu.style.position = "fixed";
    menu.style.zIndex = "var(--z-index-tooltip, 9999)";
    const menuRect = menu.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - menuRect.width - 8);
    const left = Math.clamp(rect.right - menuRect.width, 8, maxLeft);
    const fitsBelow = rect.bottom + 4 + menuRect.height <= window.innerHeight - 8;
    const top = fitsBelow
      ? rect.bottom + 4
      : Math.max(8, rect.top - menuRect.height - 4);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }

  #toggle(key, exclude, li) {
    const props = this.#controls.state.properties;
    const negated = `!${key}`;
    if (exclude) {
      props.delete(key);
      if (props.has(negated)) props.delete(negated);
      else props.add(negated);
    } else {
      props.delete(negated);
      if (props.has(key)) props.delete(key);
      else props.add(key);
    }

    li.classList.toggle("active", props.has(key));
    li.classList.toggle("excluded", props.has(negated));
    this.#controls.updateFilterButton();
    this.#controls.applyFilters();
  }
}
