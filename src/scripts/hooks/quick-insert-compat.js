import {
  getActiveContentSetKeys,
  buildHiddenSlugs,
  isHiddenByContentSet,
  getContentSetShortSuffix,
  appendContentSetSuffix,
} from "../../util/content-sets.js";

function syncQuickInsertItemSuffix(item) {
  if (!item || item.parent || game.settings.get("ptu", "contentSetsEnabled")) return;
  const quickInsert = globalThis.QuickInsert;
  if (!game.modules.get("quick-insert")?.active || !quickInsert) return;
  if (!getContentSetShortSuffix(item.system?.contentSet)) return;

  const packId = item.pack || undefined;
  const match = quickInsert.search(item.name, null, Number.MAX_SAFE_INTEGER).find(
    r => r.item.uuid === item.uuid || (r.item.id === item.id && r.item.package === packId)
  );
  if (match) {
    match.item.name = appendContentSetSuffix(match.item.name, item.system.contentSet);
  }
}

async function syncQuickInsertPackSuffixes(pack) {
  if (!pack || pack.documentName !== "Item" || game.settings.get("ptu", "contentSetsEnabled")) return;
  const quickInsert = globalThis.QuickInsert;
  if (!game.modules.get("quick-insert")?.active || !quickInsert) return;

  await pack.getIndex({ fields: ["system.contentSet"] });
  const results = quickInsert.search("", null, Number.MAX_SAFE_INTEGER)
    .filter(r => r.item.package === pack.collection);

  for (const result of results) {
    const contentSet = pack.index.get(result.item.id)?.system?.contentSet;
    result.item.name = appendContentSetSuffix(result.item.name, contentSet);
  }
}

export const QuickInsertCompat = {
  listen() {
    Hooks.on("QuickInsert:IndexCompleted", async (quickInsert) => {
      if (!game.modules.get("quick-insert")?.active) return;

      // All indexed results, filtered to PTU compendium items only
      const allResults = quickInsert.search("", null, Number.MAX_SAFE_INTEGER);
      const ptuResults = allResults.filter(r => r.item.package?.startsWith("ptu."));
      if (ptuResults.length === 0) return;

      // Ensure the fields we need are in the pack index cache.
      // pack.getIndex merges into the existing index so repeated calls are safe.
      const packIds = new Set(ptuResults.map(r => r.item.package).filter(Boolean));
      for (const packId of packIds) {
        const pack = game.packs.get(packId);
        if (pack) await pack.getIndex({ fields: ["system.slug", "system.contentSet", "system.replacesSlug"] });
      }

      if (game.settings.get("ptu", "contentSetsEnabled")) {
        const activeSetKeys = getActiveContentSetKeys();

        // split the PTU results by their pack
        const entryDataByPack = ptuResults.reduce((acc, result) => {
          const packId = result.item.package;
          if (!acc[packId]) acc[packId] = [];
          const sys = game.packs.get(result.item.package)?.index.get(result.item.id)?.system ?? {};
          acc[packId].push({ slug: sys.slug, contentSet: sys.contentSet, replacesSlug: sys.replacesSlug });
          return acc;
        }, {});
        const hiddenSlugsByPack = Object.fromEntries(
          Object.entries(entryDataByPack).map(([packId, entryData]) => [packId, buildHiddenSlugs(activeSetKeys, entryData)])
        );

        // Remove items that should be hidden from the quick-insert index
        for (const result of ptuResults) {
          const sys = game.packs.get(result.item.package)?.index.get(result.item.id)?.system ?? {};
          if (isHiddenByContentSet(sys.slug, sys.contentSet, hiddenSlugsByPack[result.item.package], activeSetKeys)) {
            quickInsert.searchLib.removeItem(result.item.uuid);
          }
        }
      } else {
        // When not filtering, inject short labels so duplicate content-set versions are distinguishable
        for (const result of ptuResults) {
          const sys = game.packs.get(result.item.package)?.index.get(result.item.id)?.system ?? {};
          result.item.name = appendContentSetSuffix(result.item.name, sys.contentSet);
        }
        for (const result of allResults) {
          if (!result.item.uuid?.startsWith("Item.")) continue;
          const worldItem = game.items.get(result.item.id);
          if (worldItem) {
            result.item.name = appendContentSetSuffix(result.item.name, worldItem.system?.contentSet);
          }
        }
      }
    });

    // Defer so Quick Insert finishes its own update/replace pass before re-applying the suffix
    const scheduleSync = (item) => {
      setTimeout(() => syncQuickInsertItemSuffix(item), 0);
      setTimeout(() => syncQuickInsertItemSuffix(item), 250);
    };
    Hooks.on("updateItem", scheduleSync);
    Hooks.on("createItem", scheduleSync);
    Hooks.on("updateCompendium", (pack) => {
      if (pack?.documentName !== "Item" || !pack.collection?.startsWith("ptu.")) return;
      setTimeout(() => syncQuickInsertPackSuffixes(pack), 0);
      setTimeout(() => syncQuickInsertPackSuffixes(pack), 250);
    });
    Hooks.on("renderPTUItemSheetV2", (app) => scheduleSync(app.document));
    Hooks.on("renderPTUSpeciesSheet", (app) => scheduleSync(app.document));
    Hooks.on("renderPTUItemSheet", (app) => scheduleSync(app.document));
  }
};

