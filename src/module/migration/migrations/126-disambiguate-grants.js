import { MigrationBase } from "../base.js";

function hasGrantItemRuleForKey(granter, grantKey) {
  const rules = granter.system?.rules ?? [];
  return rules.some((rule) => rule?.key === "GrantItem" && rule.flag === grantKey);
}

function findMatchingGrantKeys(granter, granteeId) {
  const itemGrants = granter.flags?.ptu?.itemGrants;
  if (!itemGrants) return [];
  return Object.entries(itemGrants)
    .filter(([key, grant]) => grant?.id === granteeId && grant.onDelete === "detach" && !hasGrantItemRuleForKey(granter, key))
    .map(([key]) => key);
}

export class Migration126DisambiguateGrants extends MigrationBase {
  static version = 0.126;

  async updateActor(actorSource) {
    const items = actorSource.items ?? [];
    const itemsById = new Map(items.map((item) => [item._id, item]));

    for (const item of items) {
      const grantedBy = item.flags?.ptu?.grantedBy;
      if (!grantedBy?.id || grantedBy.onDelete !== "detach") continue;

      const granter = itemsById.get(grantedBy.id);
      if (!granter) continue;

      const staleKeys = findMatchingGrantKeys(granter, item._id);
      // Only strip entries when no GrantItem rule claims them.
      if (staleKeys.length === 0) continue;

      const isLegacyClassLink =
        item.type === "feat"
        && granter.type === "feat"
        && Boolean(granter.system?.keywords?.includes("Class"))
        && Boolean(item.system?.class)
        && item.system.class.trim().toLowerCase() === (granter.name ?? "").trim().toLowerCase();

      const isLegacyContainerLink =
        (item.type === "item" || item.type === "pokeball")
        && granter.type === "item"
        && granter.system?.container === true;

      if (!isLegacyClassLink && !isLegacyContainerLink) continue;

      if (isLegacyContainerLink) {
        item.flags.ptu.containerId = granter._id;
      }
      delete item.flags.ptu.grantedBy;
      item.flags.ptu["-=grantedBy"] = null;
      for (const key of staleKeys) {
        delete granter.flags.ptu.itemGrants[key];
        granter.flags.ptu.itemGrants[`-=${key}`] = null;
      }
    }
  }
}
