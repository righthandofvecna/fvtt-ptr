import { PTUModifier } from "../../actor/modifiers.js";
import { CheckModifiersDialog } from "../check/dialogs/dialog.js";

export class DamageModifiersDialog extends CheckModifiersDialog {
  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/chat/damage/damage-modifiers-dialog.hbs",
    },
  };

  /** @override */
  _createModifier(label, modifier) {
    const { type, category } = this.context.item.system;
    return new PTUModifier({ label, modifier, type, category });
  }
}
