import { TestRegistry } from "../registry.js";
import { createTestTrainer, createTestPokemonNoSpecies, deleteTestActor } from "../helpers/actors.js";
import { assertEqual, assertDefined } from "../helpers/assert.js";
import { buildClassGroups } from "../../module/actor/sheet-v2/context.js";
import { findItemInCompendium } from "../../util/misc.js";

const CATEGORY = "grants-disambiguation";

TestRegistry.register(CATEGORY, "Class membership uses system.class, not grantedBy", async () => {
  let trainer = await createTestTrainer();
  try {
    const [classFeat, childFeat] = await trainer.createEmbeddedDocuments("Item", [
      { name: "Ace Trainer", type: "feat", system: { keywords: ["Class"] } },
      { name: "Inspired Training", type: "feat", system: { class: "Ace Trainer" } },
    ]);

    trainer = game.actors.get(trainer.id);
    const classOnActor = trainer.items.get(classFeat.id);
    const childOnActor = trainer.items.get(childFeat.id);

    assertEqual(childOnActor.classItem?.id, classOnActor.id, "childFeat.classItem should resolve to Ace Trainer");
    assertEqual(classOnActor.classFeatures.map((f) => f.id).includes(childOnActor.id), true, "classFeat.classFeatures should include childFeat");
    assertEqual(childOnActor.grantedBy, null, "class membership must not set grantedBy");
    assertEqual(childOnActor.isGranted, false, "class membership must not set isGranted");
    assertEqual(childOnActor.isNestedInParent, true, "class feat child should still be marked nested for AppV1");

    const groups = buildClassGroups(trainer.itemTypes.feat);
    const aceGroup = groups.find((g) => g.classFeat?.id === classOnActor.id);
    assertDefined(aceGroup, "buildClassGroups should create section for owned class feat");
    assertEqual(aceGroup.features.some((f) => f.id === childOnActor.id), true, "Ace Trainer group should contain childFeat");
  } finally {
    await deleteTestActor(trainer);
  }
});

TestRegistry.register(CATEGORY, "Containers use flags.ptu.containerId, not grantedBy", async () => {
  let trainer = await createTestTrainer();
  try {
    const [bag, potion] = await trainer.createEmbeddedDocuments("Item", [
      { name: "Backpack", type: "item", system: { container: true } },
      { name: "Potion", type: "item", system: { quantity: 2 } },
    ]);

    await potion.update({ "flags.ptu.containerId": bag.id });
    trainer = game.actors.get(trainer.id);
    const bagOnActor = trainer.items.get(bag.id);
    const potionOnActor = trainer.items.get(potion.id);

    assertEqual(potionOnActor.container?.id, bagOnActor.id, "potion.container should resolve to Backpack");
    assertEqual(bagOnActor.contents.map((i) => i.id).includes(potionOnActor.id), true, "Backpack.contents should include Potion");
    assertEqual(potionOnActor.grantedBy, null, "container nesting must not set grantedBy");
    assertEqual(potionOnActor.isGranted, false, "container nesting must not set isGranted");

    await bagOnActor.delete();
    trainer = game.actors.get(trainer.id);
    assertEqual(trainer.items.get(potion.id)?.container, null, "deleting container should detach contained item");
  } finally {
    await deleteTestActor(trainer);
  }
});

TestRegistry.register(CATEGORY, "Genuine GrantItem with detach still reports isGranted", async () => {
  let actor = await createTestPokemonNoSpecies();
  try {
    const ability = await findItemInCompendium({ type: "ability", name: "Adaptability" });
    if (!ability) throw new Error("Adaptability ability not found in compendium");

    await actor.createEmbeddedDocuments("Item", [{
      name: "[TEST] Detach Granter",
      type: "effect",
      system: {
        rules: [{ key: "GrantItem", uuid: ability.uuid, onDeleteActions: { granter: "detach", grantee: "detach" } }],
      },
    }]);

    actor = game.actors.get(actor.id);
    const granted = actor.items.find((i) => i.type === "ability" && i.slug === "adaptability");
    assertDefined(granted, "Granted ability should exist");
    assertDefined(granted.grantedBy, "Granted ability should have grantedBy");
    assertEqual(granted.isGranted, true, "Genuine GrantItem with detach should still have isGranted === true");
  } finally {
    await deleteTestActor(actor);
  }
});
