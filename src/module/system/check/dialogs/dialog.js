import { PTUModifier } from "../../../actor/modifiers.js";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const CHECK_TYPE_CLASSES = {
  "attack-roll": ["attack"],
  "damage-roll": ["damage"],
  check: ["check"],
  skill: ["skill"],
};

export function prepareCheckRollContext(dialog, context, fortuneType, rawRollMode) {
  const fortune = fortuneType === "keep-higher";
  const misfortune = fortuneType === "keep-lower";
  const rollMode = rawRollMode === "roll" ? game.settings.get("core", "rollMode") : rawRollMode;

  return {
    ...context,
    appId: dialog.id,
    modifiers: dialog.check.modifiers,
    totalModifier: dialog.check.totalModifier,
    rollModes: CONFIG.Dice.rollModes,
    rollMode,
    showRollDialogs: true,
    substitutions: dialog.substitutions,
    fortune,
    none: fortune === misfortune,
    misfortune,
  };
}

export function bindCheckToggleListeners(dialog, html, getRollOptions, modifierSelector) {
  for (const checkbox of html.querySelectorAll(".substitutions input[type=checkbox]")) {
    checkbox.addEventListener("click", () => {
      const index = Number(checkbox.dataset.subIndex);
      const substitution = dialog.substitutions.at(index);
      if (!substitution) return;

      substitution.ignored = !checkbox.checked;
      const rollOptions = getRollOptions();
      const option = `substitute:${substitution.slug}`;
      if (substitution.ignored) rollOptions.delete(option);
      else rollOptions.add(option);

      dialog.check.calculateTotal(rollOptions);
      dialog.render();
    });
  }

  for (const checkbox of html.querySelectorAll(modifierSelector)) {
    checkbox.addEventListener("click", (event) => {
      const index = Number(event.currentTarget.dataset.modifierIndex);
      const modifier = dialog.check.modifiers[index];
      if (!modifier) return;
      modifier.ignored = !event.currentTarget.checked;
      dialog.check.calculateTotal();
      dialog.render();
    });
  }
}

export function bindRollControls(html, onFortuneChange, onRollModeChange) {
  for (const rollTwice of html.querySelectorAll(".fate input[type=radio]")) {
    rollTwice.addEventListener("click", () => {
      onFortuneChange(rollTwice.value || false);
    });
  }

  const rollModeInput = html.querySelector("select[name=rollmode]");
  rollModeInput?.addEventListener("change", () => {
    const rollMode = rollModeInput.value;
    if (!Object.values(CONST.DICE_ROLL_MODES).includes(rollMode)) {
      throw Error("Unexpected roll mode");
    }
    onRollModeChange(rollMode);
  });
}

export class BaseCheckDialog extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["dice-checks", "dialog"],
    position: {
      width: 380,
      height: "auto",
    },
    window: {
      resizable: false,
    },
    actions: {
      roll: BaseCheckDialog.#onRoll,
      addModifier: BaseCheckDialog.#onAddModifier,
    },
  };

  static async DisplayDialog(options) {
    return new Promise((resolve) => {
      new this({ ...options, resolve }).render({ force: true });
    });
  }

  _createModifier(label, modifier) {
    return new PTUModifier({ label, modifier });
  }

  _getRollResult() {
    return true;
  }

  static #onRoll() {
    this.resolve(this._getRollResult());
    this.isResolved = true;
    this.close();
  }

  static #onAddModifier(_event, target) {
    this._addModifierFromForm(target);
  }

  _addModifierFromForm(target) {
    const parent = target.parentElement;
    const value = Number(parent.querySelector(".add-modifier-value")?.value || 1);
    const rawName = String(parent.querySelector(".add-modifier-name")?.value ?? "");
    const name = rawName.trim() ? rawName : "Unnamed Modifier";
    if (Number.isNaN(value)) {
      ui.notifications.error("Modifier value must be a number.");
      return;
    }
    if (value === 0) {
      ui.notifications.error("Modifier value must not be zero.");
      return;
    }
    this.check.push(this._createModifier(name, value));
    this.render();
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    if (options.isFirstRender) {
      this.element.querySelector("button.roll")?.focus();
    }
  }

  /** @override */
  async close(options) {
    if (!this.isResolved) this.resolve(false);
    return super.close(options);
  }
}

export class CheckDialog extends BaseCheckDialog {
  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/chat/check/check-modifiers-dialog.hbs",
    },
  };

  constructor({ resolve, title, fortuneType, rollMode, statistic, type, damageBaseModifiers = [] }) {
    super({ window: { title } });

    this.resolve = resolve;
    this.fortuneType = fortuneType;
    this.rollMode = rollMode;
    this.check = statistic;
    this.rollOptions = new Set();
    this.damageBaseModifiers = damageBaseModifiers;
    for (const modifier of this.damageBaseModifiers) {
      modifier.enabled = !modifier.ignored;
    }
    this.substitutions = [];
    this.extraClasses = CHECK_TYPE_CLASSES[type] ?? [];
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const hasDamageBase = this.damageBaseModifiers.length > 0;
    const totalDamageBase = hasDamageBase
      ? Math.max(
        Object.values(this.damageBaseModifiers.reduce((a, b) => {
          if (!b.ignored && !(b.slug in a)) a[b.slug] = b.modifier;
          return a;
        }, {})).reduce((a, b) => a + b, 0),
        1
      )
      : null;

    return {
      ...prepareCheckRollContext(this, context, this.fortuneType, this.rollMode),
      damageBaseModifiers: this.damageBaseModifiers,
      totalDamageBase,
      damageBaseFormula: hasDamageBase ? (CONFIG.PTU.data.dbData?.[totalDamageBase] ?? null) : null,
      extraClasses: this.extraClasses.join(" "),
    };
  }

  _getRollResult() {
    return {
      fortuneType: this.fortuneType,
      rollMode: this.rollMode,
      statistic: this.check,
    };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;

    bindCheckToggleListeners(this, html, () => this.rollOptions, ".dialog-row input[data-modifier-index]");

    for (const checkbox of html.querySelectorAll(".dialog-row input[data-db-modifier-index]")) {
      checkbox.addEventListener("click", (event) => {
        const index = Number(event.currentTarget.dataset.dbModifierIndex);
        const modifier = this.damageBaseModifiers[index];
        if (!modifier) return;
        modifier.ignored = !event.currentTarget.checked;
        modifier.enabled = event.currentTarget.checked;
        this.render();
      });
    }

    bindRollControls(
      html,
      (value) => { this.fortuneType = value; },
      (value) => { this.rollMode = value; },
    );
  }
}

export class CheckModifiersDialog extends BaseCheckDialog {
  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/chat/check/check-modifiers-dialog.hbs",
    },
  };

  constructor(check, resolve, context) {
    super({ window: { title: context?.title || check.slug } });

    this.check = check;
    this.resolve = resolve;
    this.substitutions = context?.substitutions ?? [];
    this.context = context;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return prepareCheckRollContext(this, context, this.context.rollTwice, this.context.rollMode);
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;

    bindCheckToggleListeners(this, html, () => (this.context.options ??= new Set()), ".dialog-row input[data-modifier-index]");

    bindRollControls(
      html,
      (value) => { this.context.rollTwice = value; },
      (value) => { this.context.rollMode = value; },
    );
  }
}
