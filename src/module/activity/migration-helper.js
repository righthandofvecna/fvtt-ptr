import { staticID } from "../data/fields.js";
import { ACTIVATABLE_ITEM_TYPES } from "../data/item/index.js";

export const INITIAL_ACTIVITY_ID = staticID("ptuactivity00000");

function isMoveDamaging(system) {
  const raw = String(system.damageBase ?? "").trim();
  if (!raw || raw === "--") return false;
  if (!Number.isNaN(Number(raw))) return true;
  if (/[^0-9 +\-*/()]/i.test(raw) && !/\{\{.*\}\}/.test(raw)) return false;
  return true;
}

function hasNumericAc(system) {
  const raw = String(system.ac ?? "").trim();
  return raw !== "" && !Number.isNaN(Number(raw));
}

function hasApplyEffectsRule(system) {
  return Boolean(system.rules?.some(r => r?.key === "ApplyEffect"));
}

function getAPCostTarget(system) {
  const ap = system.ap;
  if (!ap) return null;
  const cost = typeof ap === "number" ? ap : Number(ap.cost) || 0;
  if (cost <= 0) return null;
  const type = (typeof ap === "object" && (ap.type || (ap.bind ? "bind" : "use"))) || "use";
  return { type: "ap", target: type, value: String(cost) };
}

function buildInitialActivity(source) {
  const { type, system } = source;
  const freqType = system.frequency?.type ?? "at-will";
  const freq = CONFIG.PTU?.data?.frequencies?.[freqType];
  const isStatic = freqType === "static";
  const isLimitedOrEot = Boolean(freq?.limited || freq?.eot);
  const targets = [];

  if (type === "move") {
    if (isStatic) return null;
    const actType = isMoveDamaging(system)
      ? "attack"
      : hasNumericAc(system)
        ? "statusAttack"
        : "utility";
    targets.push({ type: "itemUses", target: "", value: "1" });
    const apTarget = getAPCostTarget(system);
    if (apTarget) targets.push(apTarget);
    return {
      _id: INITIAL_ACTIVITY_ID,
      type: actType,
      name: "",
      slug: "",
      sort: 0,
      consumption: { targets },
    };
  }

  if (type === "pokeball" || (type === "item" && system.subtype === "pokeball")) {
    targets.push({ type: "itemQuantity", target: "", value: "1" });
    return {
      _id: INITIAL_ACTIVITY_ID,
      type: "capture",
      name: "",
      slug: "",
      sort: 0,
      consumption: { targets },
    };
  }

  if (type === "spiritaction") {
    const cost = Number(system.cost) || 0;
    if (cost > 0) targets.push({ type: "spirit", target: "", value: String(cost) });
    if (isLimitedOrEot) targets.push({ type: "itemUses", target: "", value: "1" });
    return {
      _id: INITIAL_ACTIVITY_ID,
      type: "utility",
      name: "",
      slug: "",
      sort: 0,
      consumption: { targets },
    };
  }

  if (type === "contestmove") {
    if (isLimitedOrEot) targets.push({ type: "itemUses", target: "", value: "1" });
    return {
      _id: INITIAL_ACTIVITY_ID,
      type: "contest",
      name: "",
      slug: "",
      sort: 0,
      consumption: { targets },
    };
  }

  if (isStatic && !system.referenceEffect && !hasApplyEffectsRule(system)) {
    return null;
  }

  if (isLimitedOrEot) targets.push({ type: "itemUses", target: "", value: "1" });
  const apTarget = getAPCostTarget(system);
  if (apTarget) targets.push(apTarget);
  if (type === "item" && Number(system.consumable) > 0) {
    targets.push({ type: "itemQuantity", target: "", value: "1" });
  }

  return {
    _id: INITIAL_ACTIVITY_ID,
    type: "utility",
    name: "",
    slug: "",
    sort: 0,
    consumption: { targets },
  };
}

// Used by both PTUItem.migrateData and Migration125Activities
export function initializeActivitiesForSource(source) {
  if (!source?.system) return false;
  if (!ACTIVATABLE_ITEM_TYPES.includes(source.type)) return false;
  if (source.name === undefined) return false;
  if (source.system.activities !== undefined) return false;

  const activity = buildInitialActivity(source);
  source.system.activities = activity ? { [activity._id]: activity } : {};
  return true;
}
