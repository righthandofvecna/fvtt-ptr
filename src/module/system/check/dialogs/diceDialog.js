import { PTUDiceModifier } from "../../../actor/modifiers.js";
import { BaseCheckDialog, bindCheckToggleListeners, bindRollControls, prepareCheckRollContext } from "./dialog.js";

const DICE_TYPE_CLASSES = {
  attack: ["attack"],
  damage: ["damage"],
  check: ["check"],
  skill: ["skill-check"],
};

function addDiceModifierFromForm(dialog, addModifierButton) {
  const parent = addModifierButton.parentElement;
  const diceValue = parent.querySelector(".add-modifier-value")?.value ?? "";
  const diceNumber = Number(diceValue.match(/^-?\d+/)?.[0]);
  const dieSize = Number(diceValue.match(/d\d+/)?.[0]?.replace("d", ""));
  let name = String(parent.querySelector(".add-modifier-name")?.value ?? "");
  const errors = [];
  if (Number.isNaN(diceNumber)) {
    errors.push("Dice amount must be a number.");
  } else if (diceNumber === 0) {
    errors.push("Dice amount must not be zero.");
  }
  if (Number.isNaN(dieSize)) {
    errors.push("Dice size must be a number.");
  } else if (dieSize <= 0) {
    errors.push("Dice size must be greater than zero.");
  }
  if (!name.trim()) name = "Unnamed Modifier";
  if (errors.length > 0) {
    ui.notifications.error(errors.join(" "));
  } else {
    dialog.check.push(new PTUDiceModifier({ label: name, diceNumber, dieSize }));
    dialog.render();
  }
}

export class DiceCheckDialog extends BaseCheckDialog {
  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/chat/check/check-dice-modifiers-dialog.hbs",
    },
  };

  constructor({ resolve, title, fortuneType, rollMode, statistic, type }) {
    super({ window: { title } });

    this.resolve = resolve;
    this.fortuneType = fortuneType;
    this.rollMode = rollMode;
    this.check = statistic;
    this.rollOptions = new Set();
    this.substitutions = [];
    this.extraClasses = DICE_TYPE_CLASSES[type] ?? [];
  }

  _getRollResult() {
    return {
      fortuneType: this.fortuneType,
      rollMode: this.rollMode,
      statistic: this.check,
    };
  }

  _addModifierFromForm(button) {
    addDiceModifierFromForm(this, button);
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return {
      ...prepareCheckRollContext(this, context, this.fortuneType, this.rollMode),
      extraClasses: this.extraClasses.join(" "),
    };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;
    bindCheckToggleListeners(this, html, () => this.rollOptions, ".dialog-row input[type=checkbox]");
    bindRollControls(
      html,
      (value) => { this.fortuneType = value; },
      (value) => { this.rollMode = value; },
    );
  }
}

export class CheckDiceModifiersDialog extends BaseCheckDialog {
  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/chat/check/check-dice-modifiers-dialog.hbs",
    },
  };

  constructor(check, resolve, context) {
    super({ window: { title: context?.title || check.slug } });

    this.check = check;
    this.resolve = resolve;
    this.substitutions = context?.substitutions ?? [];
    this.context = context;
  }

  _addModifierFromForm(button) {
    addDiceModifierFromForm(this, button);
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
    bindCheckToggleListeners(this, html, () => (this.context.options ??= new Set()), ".dialog-row input[type=checkbox]");
    bindRollControls(
      html,
      (value) => { this.context.rollTwice = value; },
      (value) => { this.context.rollMode = value; },
    );
  }
}
