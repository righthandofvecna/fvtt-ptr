import { normalizeSelectorList, validateRuleSelectors } from "../../../rules/selector-validator.js";
import { validatePredicate, validateRulePredicate } from "../../../rules/predicate-validator.js";
import { validateRulePath } from "../../../rules/path-validator.js";

/**
 * @typedef {Object} RuleElementFormOptions
 * @property {PTUItem} item
 * @property {number} index
 * @property {RuleElementPTU} rule
 * @property {RuleElementPTU | null} object
 */

class RuleElementForm {
  get template() {
    return "systems/ptu/static/templates/item/rules/default.hbs";
  }

  /** @param {RuleElementFormOptions} options */
  constructor(options) {
    this.item = options.item;
    this.index = options.index;
    this.rule = options.rule;
    this.object = options.object;
    this.onUpdate = options.onUpdate ?? null;
  }

  async getData() {
    return {
      rule: this.rule,
      object: this.object,
      index: this.index,
      item: this.item,
      selectorWarnings: validateRuleSelectors(this.rule, this.item),
      pathWarnings: validateRulePath(this.rule, this.item),
      predicateWarnings: validateRulePredicate(this.rule, this.item, "predicate"),
      targetPredicateWarnings: validateRulePredicate(this.rule, this.item, "targetPredicate"),
      messagePredicateWarnings: validateRulePredicate(this.rule, this.item, "messagePredicate"),
    };
  }

  async render() {
    const data = await this.getData();
    return foundry.applications.handlebars.renderTemplate(this.template, data);
  }

  updateItem(updates) {
    if (this.onUpdate) {
      this.onUpdate(updates);
      return;
    }
    const rules = this.item.toObject().system.rules;
    rules[this.index] = foundry.utils.mergeObject(this.rule, updates, { applyOperators: true });
    this.item.update({ [`system.rules`]: rules });
  }

  activateListeners(_html) { }
  _updateObject(_formData) { }

  _readSelectorsInput(selectorsInput, domainInput = null) {
    if (domainInput) {
      const domain = domainInput.value.trim();
      return domain ? [domain] : ["all"];
    }
    if (!selectorsInput) {
      return normalizeSelectorList(this.rule.selectors, { splitCommas: this.rule.key === "InstantChange" });
    }
    if (selectorsInput.dataset.dtype === "JSON") {
      const raw = selectorsInput.value.trim();
      if (!raw) return [];
      try {
        return normalizeSelectorList(JSON.parse(raw));
      } catch {
        return [];
      }
    }
    return normalizeSelectorList(selectorsInput.value, { splitCommas: this.rule.key === "InstantChange" });
  }

  _renderWarnings(container, labelKey, items) {
    if (items.length === 0) {
      container.innerHTML = "";
      return;
    }
    const label = game.i18n.localize(labelKey);
    container.innerHTML = `<p class="hint rule-warning"><i class="fas fa-exclamation-triangle"></i> ${foundry.utils.escapeHTML(label)}: ${items.join(", ")}</p>`;
  }

  bindValidation(html) {
    const selectorsInput = html.querySelector(`input[name="system.rules.${this.index}.selectors"]`);
    const domainInput = html.querySelector(`input[name="system.rules.${this.index}.domain"]`);
    const triggerSelect = html.querySelector(`select[name="system.rules.${this.index}.trigger"]`);
    const pathInput = html.querySelector(`input[name="system.rules.${this.index}.path"]`);
    const modeSelect = html.querySelector(`select[name="system.rules.${this.index}.mode"]`);

    const selectorContainer = html.querySelector("[data-selector-warnings]");
    const pathContainer = html.querySelector("[data-path-warnings]");
    const predicateContainers = html.querySelectorAll("[data-predicate-warnings]");
    if (!selectorContainer && !pathContainer && predicateContainers.length === 0) return;

    const readSelectors = () => this._readSelectorsInput(selectorsInput, domainInput);
    const predicateUpdaters = [];

    if (selectorsInput && selectorContainer) {
      const updateSelectors = () => {
        const warnings = validateRuleSelectors({ ...this.rule, selectors: readSelectors() }, this.item);
        const items = warnings.map(w => `<code>${foundry.utils.escapeHTML(w.selector)}</code>`);
        this._renderWarnings(selectorContainer, "PTU.RuleEditor.General.SelectorWarning", items);
      };
      selectorsInput.addEventListener("input", updateSelectors);
    }

    if (pathInput && pathContainer) {
      const updatePath = () => {
        const warnings = validateRulePath(
          { ...this.rule, path: pathInput.value, mode: modeSelect?.value ?? this.rule.mode },
          this.item,
        );
        const items = warnings.map(w => `<code>${foundry.utils.escapeHTML(w.path)}</code> (${foundry.utils.escapeHTML(w.reason)})`);
        this._renderWarnings(pathContainer, "PTU.RuleEditor.General.PathWarning", items);
      };
      pathInput.addEventListener("input", updatePath);
      modeSelect?.addEventListener("change", updatePath);
    }

    for (const container of predicateContainers) {
      const field = container.dataset.predicateField || "predicate";
      const input = html.querySelector(`input[name="system.rules.${this.index}.${field}"]`);
      if (!input) continue;

      const updatePredicate = () => {
        const raw = input.value.trim();
        let value = [];
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            value = Array.isArray(parsed) && input.dataset.dtype === "JSON"
              ? parsed.map(s => (typeof s === "string" ? s : s?.value)).filter(v => v !== undefined)
              : parsed;
          } catch {
            const reason = foundry.utils.escapeHTML(game.i18n.localize("PTU.RuleEditor.General.PredicateInvalidJSON"));
            this._renderWarnings(container, "PTU.RuleEditor.General.PredicateWarning", [`<code>${foundry.utils.escapeHTML(raw)}</code> (${reason})`]);
            return;
          }
        }
        const warnings = validatePredicate(value, {
          item: this.item,
          ruleKey: String(this.rule.key ?? ""),
          selectors: readSelectors(),
          trigger: triggerSelect?.value ?? this.rule.trigger ?? null,
        });
        const items = warnings.map(w => `<code>${foundry.utils.escapeHTML(w.atom)}</code> (${foundry.utils.escapeHTML(w.reason)})`);
        this._renderWarnings(container, "PTU.RuleEditor.General.PredicateWarning", items);
      };

      input.addEventListener("input", updatePredicate);
      predicateUpdaters.push(updatePredicate);
    }

    if (predicateUpdaters.length === 0) return;
    const runAll = () => predicateUpdaters.forEach(fn => fn());
    for (const input of [selectorsInput, domainInput]) {
      input?.addEventListener("input", runAll);
    }
    triggerSelect?.addEventListener("change", runAll);
  }

  coerceNumber(value) {
    if (value !== "" && !isNaN(Number(value))) {
      return Number(value);
    }
    
    return value;
  }
}

export { RuleElementForm }