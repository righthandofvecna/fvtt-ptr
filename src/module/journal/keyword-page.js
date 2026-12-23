import { PTURuleElementDialog, prepareRulesListContext } from "../apps/rule-element-dialog.js";

class PTUKeywordJournalPage extends JournalEntryPage {
  get rules() {
    return this.system.rules;
  }
}

class PTUKeywordJournalPageSheet extends foundry.appv1.sheets.JournalTextPageSheet {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      classes: [...super.defaultOptions.classes, "ptu-sheet"],
      scrollY: [".ptu-rules-list"],
    });
  }

  get template() {
    return this.isEditable
      ? "systems/ptu/static/templates/apps/journal/keyword-page-edit.hbs"
      : "systems/ptu/static/templates/apps/journal/keyword-page-view.hbs";
  }

  async getData(options = {}) {
    const data = await super.getData(options);

    // Disable collaborative editing; keyword pages are GM-authored content
    // and the collaboration ProseMirror plugin requires DOM layout that our
    // custom template doesn't provide.
    if (data.editor) data.editor.collaborate = false;

    data.rules = await prepareRulesListContext(this.object, this.selectedRuleElementType);
    data.editable = this.isEditable;
    return data;
  }

  activateListeners(html) {
    super.activateListeners(html);

    html.find('select[data-action="selectRuleType"]').on("change", (event) => {
      this.selectedRuleElementType = event.target.value;
    });

    html.find('[data-action="addRule"]').on("click", async () => {
      await this.saveEditor("text.content", { preventRender: true }).catch(() => {});
      const rulesData = this.object.toObject().system.rules ?? [];
      const key = this.selectedRuleElementType ?? "ActiveEffectLike";
      await this.object.update({ "system.rules": rulesData.concat({ key }) });
      this.render(false, { resync: true });
    });

    html.find('[data-action="removeRule"]').on("click", async (event) => {
      await this.saveEditor("text.content", { preventRender: true }).catch(() => {});
      const rulesData = this.object.toObject().system.rules ?? [];
      const index = Number(event.currentTarget.dataset.ruleIndex ?? NaN);
      if (Number.isInteger(index) && rulesData.length > index) {
        rulesData.splice(index, 1);
        await this.object.update({ "system.rules": rulesData });
        this.render(false, { resync: true });
      }
    });

    html.find('[data-action="editRule"]').on("click", (event) => {
      const index = Number(event.currentTarget.dataset.ruleIndex ?? NaN);
      if (!Number.isInteger(index)) return;
      new PTURuleElementDialog(this.object, index).render({ force: true });
    });
  }
}

export { PTUKeywordJournalPage, PTUKeywordJournalPageSheet };
