import { TestRegistry } from "./registry.js";
import { createTestTrainer, createTestPokemonNoSpecies, deleteTestActor } from "./helpers/actors.js";
import { assertEqual, assertDefined } from "./helpers/assert.js";
import { Migration126DisambiguateGrants } from "../module/migration/migrations/126-disambiguate-grants.js";
import { buildClassGroups } from "../module/actor/sheet-v2/context.js";
import { findItemInCompendium } from "../util/misc.js";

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

TestRegistry.register(CATEGORY, "Migration126 cleans legacy links and preserves real GrantItem grants", async () => {
  const migration = new Migration126DisambiguateGrants();
  const source = {
    items: [
      {
        _id: "class1",
        name: "Medic",
        type: "feat",
        system: {
          keywords: ["Class"],
          rules: [{ key: "GrantItem", uuid: "Compendium.test", flag: "realGrant" }],
        },
        flags: {
          ptu: {
            itemGrants: {
              feat1: { id: "feat1", onDelete: "detach" },
              real1: { id: "real1", onDelete: "detach" },
              realGrant: { id: "real1", onDelete: "detach" },
            },
          },
        },
      },
      {
        _id: "feat1",
        name: "First Aid",
        type: "feat",
        system: { class: "Medic" },
        flags: { ptu: { grantedBy: { id: "class1", onDelete: "detach" } } },
      },
      {
        _id: "real1",
        name: "Granted Move",
        type: "move",
        system: {},
        flags: { ptu: { grantedBy: { id: "class1", onDelete: "detach" } } },
      },
      {
        _id: "bag1",
        name: "Pouch",
        type: "item",
        system: { container: true },
        flags: { ptu: { itemGrants: { item1: { id: "item1", onDelete: "detach" } } } },
      },
      {
        _id: "item1",
        name: "Berry",
        type: "item",
        system: {},
        flags: { ptu: { grantedBy: { id: "bag1", onDelete: "detach" } } },
      },
    ],
  };

  await migration.updateActor(source);
  const byId = new Map(source.items.map((i) => [i._id, i]));

  assertEqual(byId.get("feat1").flags.ptu.grantedBy, undefined, "legacy class grantedBy should be removed");
  assertEqual(byId.get("class1").flags.ptu.itemGrants.feat1, undefined, "legacy class itemGrants entry should be removed");
  assertEqual(byId.get("real1").flags.ptu.grantedBy?.id, "class1", "real GrantItem grantedBy should be preserved");
  assertEqual(byId.get("class1").flags.ptu.itemGrants.realGrant?.id, "real1", "real GrantItem itemGrants entry should be preserved");
  assertEqual(byId.get("item1").flags.ptu.containerId, "bag1", "legacy container grantedBy should migrate to containerId");
  assertEqual(byId.get("item1").flags.ptu.grantedBy, undefined, "legacy container grantedBy should be removed");
  assertEqual(byId.get("bag1").flags.ptu.itemGrants.item1, undefined, "legacy container itemGrants entry should be removed");
  assertEqual(byId.get("feat1").flags.ptu["-=grantedBy"], null, "legacy class grantedBy should emit -= deletion marker");
  assertEqual(byId.get("class1").flags.ptu.itemGrants["-=feat1"], null, "legacy class itemGrants should emit -= deletion marker");
  assertEqual(byId.get("item1").flags.ptu["-=grantedBy"], null, "legacy container grantedBy should emit -= deletion marker");
  assertEqual(byId.get("bag1").flags.ptu.itemGrants["-=item1"], null, "legacy container itemGrants should emit -= deletion marker");
});
