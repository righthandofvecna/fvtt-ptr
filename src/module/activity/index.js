import { AttackActivity } from "./attack.js";
import { BaseActivity } from "./base.js";
import { CaptureActivity } from "./capture.js";
import { ContestActivity } from "./contest.js";
import { StatusAttackActivity } from "./status-attack.js";
import { UtilityActivity } from "./utility.js";

export {
  BaseActivity,
  UtilityActivity,
  ContestActivity,
  StatusAttackActivity,
  AttackActivity,
  CaptureActivity,
};

export const ACTIVITY_TYPES = {
  attack: {
    documentClass: AttackActivity,
    label: "PTU.Activity.Attack.Label",
    icon: "fa-solid fa-swords",
  },
  statusAttack: {
    documentClass: StatusAttackActivity,
    label: "PTU.Activity.StatusAttack.Label",
    icon: "fa-solid fa-wand-magic-sparkles",
  },
  utility: {
    documentClass: UtilityActivity,
    label: "PTU.Activity.Utility.Label",
    icon: "fa-solid fa-sparkles",
  },
  capture: {
    documentClass: CaptureActivity,
    label: "PTU.Activity.Capture.Label",
    icon: "fa-solid fa-circle-dot",
  },
  contest: {
    documentClass: ContestActivity,
    label: "PTU.Activity.Contest.Label",
    icon: "fa-solid fa-star",
  },
};
