import PTUItemListControlsElement from "../../apps/components/item-list-controls.js";
import { sluggify } from "../../../util/misc.js";

const { partitionFilters, passesFilter } = PTUItemListControlsElement;

const ACTION_COST_KEYS = ["standard", "rapid", "shift", "free", "extended"];
const itemKey = (item) => item.flags?.ptu?.phantom ? item.realId : item.id;

function matchesActionCosts(item, included, excluded) {
  const cost = item.system?.actionCost ?? {};
  for (const key of ACTION_COST_KEYS) {
    if (!passesFilter(included, excluded, `action:${key}`, Boolean(cost[key]))) return false;
  }
  return passesFilter(included, excluded, "action:reaction", Boolean(item.system?.frequency?.modifiers?.reaction));
}

function matchesFrequency(item, included, excluded) {
  const freqType = item.system?.frequency?.type ?? "";
  for (const key of ["at-will", "eot", "scene", "daily", "static"]) {
    if (!passesFilter(included, excluded, `freq:${key}`, freqType === key)) return false;
  }
  return true;
}

function matchesKeywords(item, included, excluded) {
  const keywords = new Set((item.system?.keywords ?? []).map((kw) => sluggify(kw)));
  for (const f of included) {
    if (f.startsWith("kw:") && !keywords.has(f.slice(3))) return false;
  }
  for (const f of excluded) {
    if (f.startsWith("kw:") && keywords.has(f.slice(3))) return false;
  }
  return true;
}

function matchesPrefixFilter(included, excluded, prefix, value, skip = null) {
  const len = prefix.length;
  for (const f of included) {
    if (f.startsWith(prefix) && f !== skip && value !== f.slice(len)) return false;
  }
  for (const f of excluded) {
    if (f.startsWith(prefix) && f !== skip && value === f.slice(len)) return false;
  }
  return true;
}

export function filterMoves(items, properties, actorTypes = []) {
  if (!properties?.size) return new Set(items.map(itemKey));
  const { included, excluded } = partitionFilters(properties);
  const typeSet = new Set(actorTypes.map((t) => String(t).toLowerCase()));
  const result = new Set();

  for (const item of items) {
    const cat = String(item.system?.category ?? "").toLowerCase();
    const moveType = String(item.system?.type ?? "").toLowerCase();
    const isStab = typeSet.has(moveType);

    if (!passesFilter(included, excluded, "cat:physical", cat === "physical")) continue;
    if (!passesFilter(included, excluded, "cat:special", cat === "special")) continue;
    if (!passesFilter(included, excluded, "cat:status", cat === "status")) continue;
    if (!passesFilter(included, excluded, "state:ready", !item.onCooldown)) continue;
    if (!passesFilter(included, excluded, "state:cooldown", Boolean(item.onCooldown))) continue;
    if (!passesFilter(included, excluded, "type:stab", isStab)) continue;
    if (!matchesFrequency(item, included, excluded)) continue;
    if (!matchesActionCosts(item, included, excluded)) continue;
    if (!matchesKeywords(item, included, excluded)) continue;

    if (!matchesPrefixFilter(included, excluded, "type:", moveType, "type:stab")) continue;

    result.add(itemKey(item));
  }
  return result;
}

export function filterFeatures(items, properties) {
  if (!properties?.size) return new Set(items.map(itemKey));
  const { included, excluded } = partitionFilters(properties);
  const result = new Set();

  for (const item of items) {
    if (!matchesFrequency(item, included, excluded)) continue;
    if (!matchesActionCosts(item, included, excluded)) continue;
    if (!matchesKeywords(item, included, excluded)) continue;
    if (!passesFilter(included, excluded, "source:granted", Boolean(item.grantedBy))) continue;
    if (!passesFilter(included, excluded, "source:free", Boolean(item.system?.free))) continue;
    if (!passesFilter(included, excluded, "state:automated", Boolean(item.hasAutomation))) continue;
    if (!passesFilter(included, excluded, "state:enabled", Boolean(item.enabled))) continue;

    const classSlug = sluggify(item.isClass ? item.name : (item.system?.class ?? ""));
    if (!matchesPrefixFilter(included, excluded, "class:", classSlug)) continue;

    result.add(itemKey(item));
  }
  return result;
}

export function filterInventory(items, properties) {
  if (!properties?.size) return new Set(items.map(itemKey));
  const { included, excluded } = partitionFilters(properties);
  const result = new Set();

  for (const item of items) {
    const qty = Number(item.system?.quantity ?? 0);
    if (!passesFilter(included, excluded, "state:equipped", Boolean(item.enabled))) continue;
    if (!passesFilter(included, excluded, "state:usable", Boolean(item.usable))) continue;
    if (!passesFilter(included, excluded, "state:container", Boolean(item.isContainer))) continue;
    if (!passesFilter(included, excluded, "state:instock", qty > 0)) continue;

    const defaultCat = item.type === "pokeball" ? "PokeBalls" : "Misc";
    const catSlug = item.type === "recipe" ? "recipes" : sluggify(item.system?.category || defaultCat);
    if (!matchesPrefixFilter(included, excluded, "cat:", catSlug)) continue;

    result.add(itemKey(item));
  }
  return result;
}

export function filterEffects(items, properties) {
  if (!properties?.size) return new Set(items.map(itemKey));
  const { included, excluded } = partitionFilters(properties);
  const result = new Set();

  for (const item of items) {
    const durationType = item.system?.duration?.type ?? "unlimited";
    if (!passesFilter(included, excluded, "kind:effect", item.type === "effect")) continue;
    if (!passesFilter(included, excluded, "kind:condition", item.type === "condition")) continue;
    if (!passesFilter(included, excluded, "origin:weather", Boolean(item.isWeatherEffect))) continue;
    if (!passesFilter(included, excluded, "origin:mass", Boolean(item.isMassApplyEffect))) continue;
    if (!passesFilter(included, excluded, "origin:granted", Boolean(item.grantedBy))) continue;
    if (!passesFilter(included, excluded, "state:enabled", Boolean(item.enabled))) continue;
    if (!passesFilter(included, excluded, "dur:unlimited", durationType === "unlimited")) continue;
    if (!passesFilter(included, excluded, "dur:encounter", durationType === "encounter")) continue;
    if (!passesFilter(included, excluded, "dur:timed", !["unlimited", "encounter"].includes(durationType))) continue;
    result.add(itemKey(item));
  }
  return result;
}

export function filterSpirit(items, properties) {
  if (!properties?.size) return new Set(items.map(itemKey));
  const { included, excluded } = partitionFilters(properties);
  const result = new Set();

  for (const item of items) {
    const isReaction = Boolean(item.system?.frequency?.modifiers?.reaction);
    const isExtended = Boolean(item.system?.actionCost?.extended);
    const isPhantom = Boolean(item.flags?.ptu?.phantom);
    if (!passesFilter(included, excluded, "timing:onturn", !isReaction && !isExtended)) continue;
    if (!passesFilter(included, excluded, "timing:reaction", isReaction)) continue;
    if (!passesFilter(included, excluded, "timing:extended", isExtended)) continue;
    if (!passesFilter(included, excluded, "own:owned", !isPhantom)) continue;
    if (!passesFilter(included, excluded, "own:phantom", isPhantom)) continue;
    result.add(itemKey(item));
  }
  return result;
}

export function filterSimple(items, properties) {
  if (!properties?.size) return new Set(items.map(itemKey));
  const { included, excluded } = partitionFilters(properties);
  const result = new Set();
  for (const item of items) {
    if (!matchesFrequency(item, included, excluded)) continue;
    if (!matchesActionCosts(item, included, excluded)) continue;
    if (!matchesKeywords(item, included, excluded)) continue;
    result.add(itemKey(item));
  }
  return result;
}

export function sortItems(items, mode) {
  const copy = [...items];
  switch (mode) {
    case "a":
      return copy.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
    case "type":
      return copy.sort((a, b) => (a.system?.type ?? "").localeCompare(b.system?.type ?? "") || (a.name ?? "").localeCompare(b.name ?? ""));
    case "category":
      return copy.sort((a, b) => (a.system?.category ?? "").localeCompare(b.system?.category ?? "") || (a.name ?? "").localeCompare(b.name ?? ""));
    default:
      return copy.sort((a, b) => (a.sort || 0) - (b.sort || 0));
  }
}
