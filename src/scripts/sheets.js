import { PTUKeywordJournalPageSheet } from "../module/journal/keyword-page.js";

function registerSheets() {
  // Register sheet application classes
  foundry.documents.collections.Actors.unregisterSheet("core", foundry.appv1.sheets.ActorSheet);
  foundry.documents.collections.Actors.registerSheet("ptu", CONFIG.PTU.Actor.sheetClasses.character, { types: ["character"], makeDefault: true });
  foundry.documents.collections.Actors.registerSheet("ptu", CONFIG.PTU.Actor.sheetClasses.pokemon, { types: ["pokemon"], makeDefault: true });
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, "ptu", CONFIG.PTU.Actor.sheetClasses.sheetV2, {
    types: ["character", "pokemon"],
    makeDefault: false,
    label: "PTU.ActorSheetV2Name",
  });
  foundry.documents.collections.Items.unregisterSheet("core", foundry.appv1.sheets.ItemSheet);
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, "ptu", CONFIG.PTU.Item.sheetClasses.sheetV2, {
    types: ["move", "feat", "edge", "pokeedge", "ability", "capability", "contestmove", "spiritaction", "item", "pokeball", "effect", "condition", "recipe", "reference", "dexentry"],
    makeDefault: true
  });
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, "ptu", CONFIG.PTU.Item.sheetClasses.species, { types: ["species"], makeDefault: true });

  foundry.applications.apps.DocumentSheetConfig.registerSheet(JournalEntry, "ptu", CONFIG.PTU.Journal.Rulebook.journalClass, {
    types: ["base"],
    label: "PTU.RulebookJournalSheetName",
    makeDefault: false
  });

  foundry.applications.apps.DocumentSheetConfig.registerSheet(CONFIG.PTU.Token.documentClass, "ptu", CONFIG.PTU.Token.sheetClass, { makeDefault: true });

  foundry.applications.apps.DocumentSheetConfig.registerSheet(JournalEntryPage, "ptu", PTUKeywordJournalPageSheet, {
    types: ["keyword"],
    label: "PTU.KeywordJournalPageSheet",
    makeDefault: true
  });
}

export { registerSheets }