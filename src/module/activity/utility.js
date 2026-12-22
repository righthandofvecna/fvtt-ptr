import { PTUCondition } from "../item/effect-types/condition/document.js";
import { sendUsageMessage } from "../message/usage.js";
import { BaseActivity } from "./base.js";

export class UtilityActivity extends BaseActivity {
  static metadata = Object.freeze({
    type: "utility",
    label: "PTU.Activity.Utility.Label",
    icon: "fa-solid fa-sparkles",
    img: "systems/ptu/static/css/images/icons/feat_icon.png",
  });

  async _execute(_options = {}) {
    await this.consume();
    const message = await sendUsageMessage({
      item: this.item,
      actor: this.actor,
      activity: this,
    });

    if (this.item.type === "move") {
      const conditions = new Set(this.actor.getFilteredRollOptions("condition"));
      if (conditions.has("condition:confused")) {
        await PTUCondition.HandleConfusion(this.item, this.actor);
      }
    }

    return message;
  }
}
