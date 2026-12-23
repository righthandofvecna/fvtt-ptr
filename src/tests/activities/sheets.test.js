import { TestRegistry } from "../registry.js";
import { createTestTrainer, deleteTestActor } from "../helpers/actors.js";
import { addItemWithRules } from "../helpers/items.js";
import { assertDefined } from "../helpers/assert.js";
import { makeActivity, safeDelete } from "../helpers/env.js";
import { PTUActivitySheet } from "../../module/activity/sheet.js";
import { ActivityChoiceDialog } from "../../module/activity/choice-dialog.js";
import { PTUItemSheetV2 } from "../../module/item/sheet/sheet-v2.js";
import { PTURuleElementDialog } from "../../module/apps/rule-element-dialog.js";

const CATEGORY = "activities";

TestRegistry.register(CATEGORY, "AppV2 item sheets, activity sheet, choice dialog, and rule element dialog render and close", async () => {
  let trainer;
  const apps = [];
  try {
    trainer = await createTestTrainer();
    const act1 = makeActivity("ui-act-1", { type: "attack", name: "First", slug: "first", sort: 0 });
    const act2 = makeActivity("ui-act-2", { type: "utility", name: "Second", slug: "second", sort: 10 });

    const move = await addItemWithRules(trainer, "move", [
      { key: "FlatModifier", selectors: ["{item|id}-first-attack"], value: 1 },
    ], {
      name: "[TEST] UI Move",
      extraSystem: {
        type: "Normal",
        category: "Physical",
        ac: "2",
        damageBase: "4",
        activities: { [act1._id]: act1, [act2._id]: act2 },
      },
    });
    const feat = await addItemWithRules(trainer, "feat", [], { name: "[TEST] UI Feat" });
    const item = await addItemWithRules(trainer, "item", [], { name: "[TEST] UI Item" });
    const pokeball = await addItemWithRules(trainer, "pokeball", [], { name: "[TEST] UI Ball" });
    const effect = await addItemWithRules(trainer, "effect", [], { name: "[TEST] UI Effect" });
    const recipe = await addItemWithRules(trainer, "recipe", [], { name: "[TEST] UI Recipe" });

    for (const doc of [move, feat, item, pokeball, effect, recipe]) {
      const sheet = new PTUItemSheetV2({ document: doc });
      apps.push(sheet);
      await sheet.render({ force: true });
      assertDefined(sheet.element, `PTUItemSheetV2 failed for ${doc.type}`);
      await sheet.close();
    }

    const actSheet = new PTUActivitySheet(move, act1._id);
    apps.push(actSheet);
    await actSheet.render({ force: true });
    assertDefined(actSheet.element);
    await actSheet.close();

    const choiceDialog = new ActivityChoiceDialog(move);
    apps.push(choiceDialog);
    await choiceDialog.render({ force: true });
    assertDefined(choiceDialog.element);
    await choiceDialog.close();

    const ruleDialog = new PTURuleElementDialog(move, 0);
    apps.push(ruleDialog);
    await ruleDialog.render({ force: true });
    assertDefined(ruleDialog.element);
    await ruleDialog.close();
  } finally {
    for (const app of apps) {
      if (app.rendered) await safeDelete(() => app.close());
    }
    await deleteTestActor(trainer);
  }
});
