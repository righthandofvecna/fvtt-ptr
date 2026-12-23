import { copyToClipboard, sluggify } from "../../../util/misc.js";
import { normalizeEmptyTagify, tagify } from "../../../util/tags.js";
import { GithubSyncManager } from "../../apps/github-sync/manager.js";
import { PTURuleElementDialog } from "../../apps/rule-element-dialog.js";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

export class PTUItemSheetBaseV2 extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["ptu", "ptu-item-sheet-v2"],
    window: {
      resizable: true,
      controls: [
        {
          icon: "fas fa-comment",
          label: "Send to Chat",
          action: "sendToChat",
        },
        {
          icon: "fa-solid fa-upload",
          label: "Commit to GitHub",
          action: "commitToGithub",
          visible: PTUItemSheetBaseV2.#canCommitToGithub,
        },
      ],
    },
    form: {
      submitOnChange: true,
      closeOnSubmit: false,
    },
    actions: {
      pickImage: PTUItemSheetBaseV2.#onPickImage,
      sendToChat: PTUItemSheetBaseV2.#onSendToChat,
      commitToGithub: PTUItemSheetBaseV2.#onCommitToGithub,
      copyClipboard: PTUItemSheetBaseV2.#onCopyClipboard,
      regenerateSlug: PTUItemSheetBaseV2.#onRegenerateSlug,
      addRule: PTUItemSheetBaseV2.#onAddRule,
      editRule: PTUItemSheetBaseV2.#onEditRule,
      removeRule: PTUItemSheetBaseV2.#onRemoveRule,
    },
  };

  constructor(options = {}) {
    super(options);
    this._editing = false;
    this.selectedRuleElementType = "ActiveEffectLike";
    this._onRuleTypeChangeBound = (event) => {
      this.selectedRuleElementType = event.target.value;
    };
  }

  get item() {
    return this.document;
  }

  get isEditing() {
    return this.isEditable && this._editing;
  }

  static #canCommitToGithub() {
    return game.settings.get("ptu", "devMode") && GithubSyncManager.isCommittableItem(this.document);
  }

  async _preparePartContext(partId, context, options) {
    const partContext = await super._preparePartContext(partId, context, options);
    if (partContext.tabs?.[partId]) {
      partContext.tab = partContext.tabs[partId];
    }
    return partContext;
  }

  _onRender(context, options) {
    super._onRender(context, options);

    this._renderModeToggle();
    this.element.classList.toggle("editable", this.isEditing);
    this.element.classList.toggle("locked", !this.isEditing);

    if (this.isEditing) {
      for (const input of this.element.querySelectorAll(".ptu-tagify")) {
        tagify(input);
      }
    }

    const ruleSelect = this.element.querySelector('select[data-action="selectRuleType"]');
    if (ruleSelect) {
      ruleSelect.removeEventListener("change", this._onRuleTypeChangeBound);
      ruleSelect.addEventListener("change", this._onRuleTypeChangeBound);
    }
  }

  _onSubmitForm(formConfig, event) {
    normalizeEmptyTagify(this.form ?? this.element);
    return super._onSubmitForm(formConfig, event);
  }

  _renderModeToggle() {
    const header = this.element.querySelector(".window-header");
    if (!header) return;
    let toggle = header.querySelector(".mode-slider");
    if (!this.isEditable) {
      toggle?.remove();
      return;
    }
    const label = game.i18n.localize(this._editing ? "PTU.SheetModePlay" : "PTU.SheetModeEdit");
    if (!toggle) {
      toggle = document.createElement("slide-toggle");
      toggle.classList.add("mode-slider");
      toggle.addEventListener("change", this._onChangeSheetMode.bind(this));
      toggle.addEventListener("dblclick", event => event.stopPropagation());
      toggle.addEventListener("pointerdown", event => event.stopPropagation());
      header.prepend(toggle);
    }
    toggle.checked = this._editing;
    toggle.dataset.tooltip = label;
    toggle.setAttribute("aria-label", label);
  }

  async _onChangeSheetMode(event) {
    if (!this.isEditable) return;
    this._editing = event.currentTarget.checked;
    this.element.querySelector(".window-content")?.replaceChildren();
    await this.render({ force: true });
  }

  static #onPickImage(_event, _target) {
    if (!this.isEditing) return;
    new foundry.applications.apps.FilePicker.implementation({
      type: "image",
      current: this.item.img,
      callback: (path) => this.item.update({ img: path }),
    }).render({ force: true });
  }

  static #onSendToChat(_event, _target) {
    this.item.sendToChat?.();
  }

  static #onCommitToGithub(event, _target) {
    GithubSyncManager.commitItemToGithub(this.item, event.currentTarget);
  }

  static #onCopyClipboard(_event, target) {
    copyToClipboard(target.dataset.clipboard);
  }

  static async #onRegenerateSlug(_event, _target) {
    const baseName = this.item.name.replace(/\s*\[[^\]]*\]\s*$/, "").trim();
    const contentSet = this.item.system.contentSet;
    const suffix = contentSet ? (CONFIG.PTU.contentSets?.[contentSet]?.suffix ?? "") : "";
    await this.item.update({ "system.slug": sluggify(baseName) + suffix });
  }

  static async #onAddRule(_event, _target) {
    const rulesData = this.item.toObject().system.rules ?? [];
    const key = this.selectedRuleElementType ?? "ActiveEffectLike";
    await this.item.update({ "system.rules": rulesData.concat({ key }) });
    new PTURuleElementDialog(this.item, rulesData.length).render({ force: true });
  }

  static #onEditRule(_event, target) {
    const index = Number(target.dataset.ruleIndex ?? NaN);
    if (!Number.isInteger(index)) return;
    new PTURuleElementDialog(this.item, index).render({ force: true });
  }

  static async #onRemoveRule(_event, target) {
    const index = Number(target.dataset.ruleIndex ?? NaN);
    const rulesData = this.item.toObject().system.rules ?? [];
    if (!Number.isInteger(index) || index >= rulesData.length) return;
    rulesData.splice(index, 1);
    await this.item.update({ "system.rules": rulesData });
  }
}
