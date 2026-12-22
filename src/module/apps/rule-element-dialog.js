import { RuleElements } from "../rules/index.js";
import { RULE_ELEMENT_FORMS, RuleElementForm } from "../item/sheet/rule-elements/index.js";
import { copyToClipboard, sortStringRecord } from "../../util/misc.js";
import { normalizeEmptyTagify, tagify } from "../../util/tags.js";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

// Compact card-list context for documents with system.rules (PTUItem or PTUKeywordJournalPage).
export async function prepareRulesListContext(document, selectedType = null) {
  const rules = document.toObject().system?.rules ?? [];
  const cards = await Promise.all(rules.map(async (rule, index) => {
    const key = String(rule?.key ?? "");
    const ruleClass = RuleElements.all[key];
    const typeKey = `RULES.Types.${key}`;
    const typeLabel = game.i18n.localize(typeKey);
    const recognized = Boolean(ruleClass) || typeLabel !== typeKey;
    const sublabel = ruleClass?.description
      ? await ruleClass.description(rule)
      : (rule?.label ?? "");
    return {
      index,
      rule,
      label: recognized ? (typeLabel !== typeKey ? typeLabel : key) : game.i18n.localize("PTU.RuleElement.Unrecognized.Label"),
      sublabel,
      recognized,
    };
  }));

  return {
    cards,
    selection: {
      selected: selectedType,
      types: sortStringRecord(
        Object.keys(RuleElements.all).reduce(
          (result, key) => foundry.utils.mergeObject(result, { [key]: `RULES.Types.${key}` }),
          {}
        )
      ),
    },
  };
}

export class PTURuleElementDialog extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ptu", "ptu-rule-dialog"],
    position: { width: 540, height: "auto" },
    window: {
      title: "PTU.RuleElementDialog.Title",
      resizable: true,
    },
    actions: {
      saveRule: PTURuleElementDialog.#onSaveRule,
      copySelector: PTURuleElementDialog.#onCopySelector,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/apps/rule-element-dialog.hbs",
    },
  };

  constructor(document, index, options = {}) {
    super({ ...options, id: `ptu-rule-dialog-${document.documentName}-${document.id}-${index}` });
    this.document = document;
    this.index = index;
    this._updateHookName = document.documentName === "Item" ? "updateItem" : "updateJournalEntryPage";
    this._isSaving = false;
  }

  get title() {
    const rule = (this.document.toObject().system?.rules ?? [])[this.index];
    const key = rule?.key ?? "Rule";
    return `${this.document.name} - ${key}`;
  }

  async _prepareContext(_options) {
    const rules = this.document.toObject().system?.rules ?? [];
    const rule = rules[this.index] ?? {};
    const FormClass = RULE_ELEMENT_FORMS[String(rule.key)] ?? RuleElementForm;
    const ruleObject = this.document.rules?.find?.(r => r?.sourceIndex === this.index) ?? null;

    this._ruleForm = new FormClass({
      item: this.document,
      index: this.index,
      rule,
      object: ruleObject,
    });

    const activityHints = this.document.documentName === "Item" && this.document.system?.activities
      ? [...this.document.system.activities].map(a => ({
        name: a.displayName,
        slug: a.activitySlug,
        selectors: a.selectorHints,
      }))
      : [];

    return {
      ruleTemplate: await this._ruleForm.render(),
      rule,
      index: this.index,
      activityHints,
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);

    const ruleBody = this.element.querySelector(".rule-body");
    if (ruleBody) {
      for (const input of ruleBody.querySelectorAll(".ptu-tagify")) {
        tagify(input);
      }
      this._ruleForm?.activateListeners(ruleBody);
    }

    if (this._updateHookId !== undefined) {
      Hooks.off(this._updateHookName, this._updateHookId);
    }
    this._updateHookId = Hooks.on(this._updateHookName, (doc) => {
      if (doc.id === this.document.id && !this._isSaving) {
        this.document = doc;
        const rules = doc.toObject().system?.rules ?? [];
        if (this.index >= rules.length) {
          this.close();
          return;
        }
        this.render();
      }
    });
  }

  async close(options = {}) {
    if (this._updateHookId !== undefined) {
      Hooks.off(this._updateHookName, this._updateHookId);
      this._updateHookId = undefined;
    }
    return super.close(options);
  }

  static #onCopySelector(_event, target) {
    copyToClipboard(target.dataset.selector);
  }

  static async #onSaveRule(_event, _target) {
    await this._saveRule();
  }

  async _saveRule() {
    const form = this.element.querySelector("form");
    if (!form) return;

    // Empty tagify inputs break JSON.parse
    normalizeEmptyTagify(form);

    const prefix = `system.rules.${this.index}.`;
    const wholeRuleKey = `system.rules.${this.index}`;
    const ruleData = {};
    let wholeRuleValue = null;

    for (const el of form.elements) {
      if (!el.name) continue;
      if (el.type === "radio" && !el.checked) continue;

      let value = el.type === "checkbox" ? el.checked : el.value;
      if (el.dataset?.dtype === "JSON" && typeof value === "string" && value.trim()) {
        try {
          value = JSON.parse(value);
        } catch {
          // Keep raw string so the check below shows the syntax error
        }
      }

      if (el.name === wholeRuleKey) {
        wholeRuleValue = value;
      } else if (el.name.startsWith(prefix)) {
        foundry.utils.setProperty(ruleData, el.name.slice(prefix.length), value);
      }
    }

    const rules = this.document.toObject().system?.rules ?? [];

    this._isSaving = true;
    try {
      if (wholeRuleValue !== null) {
        try {
          rules[this.index] = JSON.parse(wholeRuleValue);
        } catch (err) {
          ui.notifications.error(game.i18n.format("PTU.RuleParseSyntaxError", { message: err?.message }));
          return;
        }
      } else {
        const merged = foundry.utils.mergeObject(rules[this.index] ?? {}, ruleData);
        this._ruleForm?._updateObject(merged);

        const predicate = merged.predicate;
        if (typeof predicate === "string" && predicate.trim() === "") {
          delete merged.predicate;
        } else if (typeof predicate === "string") {
          try {
            merged.predicate = JSON.parse(predicate);
          } catch (err) {
            ui.notifications.error(game.i18n.format("PTU.RuleParseSyntaxError", { message: err?.message }));
            return;
          }
        }
        rules[this.index] = merged;
      }

      await this.document.update({ "system.rules": rules });
    } finally {
      this._isSaving = false;
    }

    this.close();
  }
}
