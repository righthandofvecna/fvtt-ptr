import { UtilityActivity } from "./utility.js";

const { NumberField, StringField } = foundry.data.fields;

export class ContestActivity extends UtilityActivity {
  static metadata = Object.freeze({
    type: "contest",
    label: "PTU.Activity.Contest.Label",
    icon: "fa-solid fa-star",
    img: "systems/ptu/static/css/images/icons/contestmove_icon.png",
  });

  static defineSchema() {
    return {
      ...super.defineSchema(),
      contestType: new StringField({ initial: "", blank: true }),
      dice: new NumberField({ initial: null, nullable: true, integer: true }),
    };
  }

  get effectiveContestType() {
    return this.contestType || this.item?.system?.type || "Cool";
  }

  get effectiveDice() {
    return this.dice ?? Number(this.item?.system?.dice ?? 0);
  }
}
