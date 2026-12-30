import { bindDropZone, getDropData, sluggify } from "../../../../util/misc.js";
import { PTUPredicate } from "../../../system/predication.js";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

export class ChoiceSetPrompt extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ptu", "choice-set-prompt"],
    position: {
      width: "auto",
      height: "auto",
    },
    window: {
      resizable: false,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/apps/choice-set-prompt.hbs",
    },
  };

  constructor(data) {
    const slug = data.item.slug ?? sluggify(data.item.name);
    super({ id: `pick-a-${slug}` });
    this.item = data.item;
    this.predicate = data.predicate ?? new PTUPredicate();
    this._title = data.title ?? this.item.name;
    this.allowNoSelection = data.allowNoSelection ?? false;

    this.prompt = data.prompt;
    this.choices = data.choices ?? [];
    this.containsUUIDs = data.containsUUIDs;
    this.allowedDrops = this.containsUUIDs ? data.allowedDrops : null;
    this.selection = null;
  }

  /** @override */
  get title() {
    return game.i18n.localize(this._title);
  }

  get selectMenu() {
    return this.choices.length > 9;
  }

  get actor() {
    return this.item.actor;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return {
      ...context,
      selectMenu: this.choices.length > 9,
      choices: this.choices.map((c, index) => ({ ...c, value: index })),
      prompt: this.prompt,
      includeDropZone: Boolean(this.allowedDrops),
      allowNoSelection: this.allowNoSelection,
    };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;

    for (const btn of html.querySelectorAll("button[type='button']:not([data-action='close'])")) {
      btn.addEventListener("click", (event) => {
        this.selection = this.getSelection(event) ?? null;
        this.close();
      });
    }

    if (this.actor?.isOwner) {
      for (const zone of html.querySelectorAll(".drop-zone")) {
        bindDropZone(zone, (event) => this._onDrop(event));
      }
    }
  }

  getChoices() {
    return this.choices;
  }

  getSelection(event) {
    if (!(event.currentTarget instanceof HTMLElement)) throw new Error("Invalid event target");

    const element = event.currentTarget.closest(".content")?.querySelector("tag") ?? event.currentTarget;
    const selectIndex = element.getAttribute("value");

    if (selectIndex === "select") {
      const select = element.parentElement?.querySelector("select");
      if (!select) throw new Error("Select element not found");
      return this.choices.at(select.selectedIndex) ?? null;
    }

    return ["", null].includes(selectIndex) || !Number.isInteger(Number(selectIndex))
      ? null
      : this.choices.at(Number(selectIndex)) ?? null;
  }

  async resolveSelection() {
    const firstChoice = this.choices.at(0);
    if (firstChoice && this.choices.length === 1) {
      return (this.selection = firstChoice);
    }

    if (this.choices.length === 0) {
      return (this.selection = null);
    }

    this.choices = this.getChoices();
    this.render({ force: true });

    return new Promise((resolve) => {
      this.resolve = resolve;
    });
  }

  async _onDrop(event) {
    event.preventDefault();
    if (this.selectMenu) return;
    const dropData = getDropData(event);
    if (!dropData) return;
    if (dropData.type !== "Item") {
      ui.notifications.error("Only items can be dropped here");
      return;
    }

    const item = await CONFIG.PTU.Item.documentClass.fromDropData(dropData);
    if (!item) throw new Error("Invalid drop data");

    const isDropAllowed = Boolean(this.allowedDrops?.predicate.test(item.getRollOptions("item")));
    if (this.allowedDrops && !isDropAllowed) {
      ui.notifications.error(game.i18n.format("PTU.RuleElement.Prompt.DropNotAllowed", {
        badType: item.name,
        goodType: game.i18n.localize(this.allowedDrops.label ?? ""),
      }));
      return;
    }

    const newChoice = { value: item.uuid, label: item.name };
    const choicesLength = this.choices.push(newChoice);

    const dropZone = this.element?.querySelector(".drop-zone");
    if (!dropZone) return;
    this.element.style.height = "unset";

    const newButton = document.createElement("button");
    newButton.type = "button";
    newButton.classList.add("with-image");
    newButton.value = String(choicesLength - 1);

    const img = document.createElement("img");
    img.src = item.img;
    const label = document.createElement("span");
    label.textContent = item.name;
    newButton.append(img, label);

    newButton.addEventListener("click", (clickEvent) => {
      this.selection = this.getSelection(clickEvent) ?? null;
      this.close();
    });

    dropZone.replaceWith(newButton);
  }

  /** @override */
  async close(options = {}) {
    if (this.element) {
      for (const el of this.element.querySelectorAll("button, select")) {
        el.style.pointerEvents = "none";
      }
    }
    if (!this.selection && options.force) {
      ui.notifications.warn(game.i18n.format("PTU.RuleElement.Prompt.NoValidOptions", {
        actor: this.actor.name,
        item: this.item.name,
      }));
    }
    this.resolve?.(this.selection ?? null);
    return super.close(options);
  }
}
