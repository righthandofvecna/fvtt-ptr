import { TestRegistry } from "../registry.js";
import { createTestPokemonNoSpecies, createTestTrainer, deleteTestActor } from "../helpers/actors.js";
import { addEffectWithRules, addItemWithRules } from "../helpers/items.js";
import { assert, assertEqual, assertDefined } from "../helpers/assert.js";
import { deleteNewMessages, makeActivity, withSetting } from "../helpers/env.js";
import { PTUActivityCollection, staticID } from "../../module/data/fields.js";
import { ACTIVATABLE_ITEM_TYPES } from "../../module/data/item/index.js";
import {
  INITIAL_ACTIVITY_ID,
  initializeActivitiesForSource,
} from "../../module/activity/migration-helper.js";
import { Migration125Activities } from "../../module/migration/migrations/125-activities.js";

const CATEGORY = "activities";

TestRegistry.register(CATEGORY, "PTUActivityCollection hydrates across all 10 activatable types", async () => {
  let trainer, pokemon;
  try {
    trainer = await createTestTrainer();
    pokemon = await createTestPokemonNoSpecies();

    const pokemonOnlyTypes = new Set(["pokeedge", "spiritaction"]);
    for (const type of ACTIVATABLE_ITEM_TYPES) {
      const owner = pokemonOnlyTypes.has(type) ? pokemon : trainer;
      const actA = makeActivity("act-a", { type: "utility", name: "Alpha", slug: "alpha", sort: 30 });
      const actB = makeActivity("act-b", { type: "attack", name: "Beta", slug: "beta", sort: 10 });
      const actC = makeActivity("act-c", { type: "utility", name: "Gamma", slug: "gamma", sort: 20 });

      const item = await addItemWithRules(owner, type, [], {
        name: `[TEST] Hydration ${type}`,
        extraSystem: {
          activities: {
            [actA._id]: actA,
            [actB._id]: actB,
            [actC._id]: actC,
          },
        },
      });

      const collection = item.system.activities;
      assert(collection instanceof PTUActivityCollection, `${type} should hydrate PTUActivityCollection`);
      assertEqual(collection.size, 3);

      const orderedIds = collection.contents.map(a => a.id);
      assertEqual(orderedIds[0], actB._id, `${type} sort order`);
      assertEqual(orderedIds[1], actC._id, `${type} sort order`);
      assertEqual(orderedIds[2], actA._id, `${type} sort order`);

      assertEqual(collection.getByType("utility").length, 2);
      const attacks = collection.getByType("attack");
      assertEqual(attacks.length, 1);
      assertEqual(attacks[0].id, actB._id);

      assertEqual(collection.getBySlug("Beta")?.id, actB._id, "getBySlug should normalize casing");
      assertEqual(collection.getBySlug("missing-slug"), null);
    }
  } finally {
    await deleteTestActor(trainer);
    await deleteTestActor(pokemon);
  }
});

TestRegistry.register(CATEGORY, "initializeActivitiesForSource and Migration125Activities cover item shapes", async () => {
  const migration = new Migration125Activities();
  assertEqual(Migration125Activities.version, 0.125);

  const cases = [
    {
      label: "damaging move",
      source: { name: "Tackle", type: "move", system: { damageBase: "4", ac: "2", frequency: { type: "at-will" } } },
      expectedType: "attack",
      expectedConsumption: ["itemUses"],
    },
    {
      label: "auto-hit damaging move",
      source: { name: "Swift", type: "move", system: { damageBase: "6", ac: "--", frequency: { type: "eot" } } },
      expectedType: "attack",
      expectedConsumption: ["itemUses"],
    },
    {
      label: "status + AC move",
      source: { name: "Thunder Wave", type: "move", system: { damageBase: "--", ac: "2", frequency: { type: "scene", max: 1 } } },
      expectedType: "statusAttack",
      expectedConsumption: ["itemUses"],
    },
    {
      label: "status no-AC move",
      source: { name: "Wish", type: "move", system: { damageBase: "--", ac: "--", frequency: { type: "daily", max: 2 } } },
      expectedType: "utility",
      expectedConsumption: ["itemUses"],
    },
    {
      label: "static move",
      source: { name: "Static Move", type: "move", system: { damageBase: "--", ac: "--", frequency: { type: "static", max: 0 } } },
      expectedEmpty: true,
    },
    {
      label: "pokeball",
      source: { name: "Poke Ball", type: "pokeball", system: { quantity: 5, modifier: 0 } },
      expectedType: "capture",
      expectedConsumption: ["itemQuantity"],
    },
    {
      label: "spirit action",
      source: { name: "Spirit Pulse", type: "spiritaction", system: { cost: 2, frequency: { type: "at-will" } } },
      expectedType: "utility",
      expectedConsumption: ["spirit"],
    },
    {
      label: "contest move",
      source: { name: "Appeal", type: "contestmove", system: { type: "Cool", dice: 3, frequency: { type: "at-will" } } },
      expectedType: "contest",
      expectedConsumption: [],
    },
    {
      label: "feat with AP",
      source: { name: "Focused Strike", type: "feat", system: { frequency: { type: "scene", max: 1 }, ap: { cost: 2, type: "bind" } } },
      expectedType: "utility",
      expectedConsumption: ["itemUses", "ap"],
    },
    {
      label: "consumable item",
      source: { name: "Potion", type: "item", system: { consumable: 1, quantity: 3, frequency: { type: "at-will" } } },
      expectedType: "utility",
      expectedConsumption: ["itemQuantity"],
    },
  ];

  for (const testCase of cases) {
    const srcA = foundry.utils.deepClone(testCase.source);
    assertEqual(initializeActivitiesForSource(srcA), true, `${testCase.label}: should initialize`);

    const srcB = foundry.utils.deepClone(testCase.source);
    await migration.updateItem(srcB);

    if (testCase.expectedEmpty) {
      assertEqual(Object.keys(srcA.system.activities).length, 0, testCase.label);
      assertEqual(Object.keys(srcB.system.activities).length, 0, testCase.label);
      continue;
    }

    const actA = srcA.system.activities[INITIAL_ACTIVITY_ID];
    const actB = srcB.system.activities[INITIAL_ACTIVITY_ID];
    assertDefined(actA, testCase.label);
    assertDefined(actB, testCase.label);
    assertEqual(actA.type, testCase.expectedType, testCase.label);
    assertEqual(actB.type, testCase.expectedType, testCase.label);

    const typesA = actA.consumption.targets.map(t => t.type);
    assertEqual(JSON.stringify(typesA), JSON.stringify(testCase.expectedConsumption), testCase.label);
  }

  // Idempotency: preserve existing activities and explicit empty maps.
  const customId = staticID("customact1");
  const withExisting = {
    name: "Existing",
    type: "feat",
    system: {
      frequency: { type: "daily", max: 1 },
      activities: { [customId]: makeActivity("customact1", { type: "utility", name: "Keep Me" }) },
    },
  };
  assertEqual(initializeActivitiesForSource(withExisting), false);
  await migration.updateItem(withExisting);
  assertEqual(Object.keys(withExisting.system.activities).length, 1);
  assertEqual(withExisting.system.activities[customId].name, "Keep Me");

  const withEmpty = {
    name: "Explicit Empty",
    type: "move",
    system: { damageBase: "6", ac: "2", activities: {} },
  };
  assertEqual(initializeActivitiesForSource(withEmpty), false);
  await migration.updateItem(withEmpty);
  assertEqual(Object.keys(withEmpty.system.activities).length, 0);
});

TestRegistry.register(CATEGORY, "Visibility predicate hides activity, blocks direct use, and is ignored by onCooldown", async () => {
  let actor;
  const beforeMsgs = new Set(game.messages.map(m => m.id));
  try {
    await withSetting("variant.usePP", false, async () => {
      actor = await createTestTrainer();
      const alwaysAct = makeActivity("always-act", {
        type: "utility",
        name: "Always Ready",
        slug: "always-act",
        sort: 0,
        frequency: { type: "scene", max: 1 },
        consumption: { targets: [{ type: "activityUses", target: "", value: "1" }] },
      });
      const gatedAct = makeActivity("gated-act", {
        type: "utility",
        name: "Gated Action",
        slug: "gated-act",
        sort: 10,
        visibility: ["test:unlocked"],
        frequency: { type: "scene", max: 1 },
        consumption: { targets: [{ type: "activityUses", target: "", value: "1" }] },
      });

      let item = await addItemWithRules(actor, "feat", [], {
        name: "[TEST] Gated Feat",
        extraSystem: {
          activities: {
            [alwaysAct._id]: alwaysAct,
            [gatedAct._id]: gatedAct,
          },
        },
      });

      assertEqual(item.system.activities.get(gatedAct._id).isVisible, false);
      assertEqual(item.visibleActivities.length, 1);

      const blockedResult = await item.system.activities.get(gatedAct._id).use({ notify: false });
      assertEqual(blockedResult, undefined, "Direct use of hidden activity should return undefined");
      item = game.actors.get(actor.id).items.get(item.id);
      assert(!item.flags.ptu?.activities?.[gatedAct._id]?.used, "Blocked hidden activity should not consume");

      await item.use({ activityId: alwaysAct._id });
      item = game.actors.get(actor.id).items.get(item.id);
      assertEqual(item.onCooldown, true, "onCooldown should ignore unused hidden activity");

      await addEffectWithRules(game.actors.get(actor.id), [
        { key: "RollOption", domain: "all", option: "test:unlocked" },
      ], { name: "[TEST] Unlock Activity" });

      item = game.actors.get(actor.id).items.get(item.id);
      assertEqual(item.system.activities.get(gatedAct._id).isVisible, true);
      assertEqual(item.visibleActivities.length, 2);
      assertEqual(item.onCooldown, false);
    });
  } finally {
    await deleteNewMessages(beforeMsgs);
    await deleteTestActor(actor);
  }
});

TestRegistry.register(CATEGORY, "Phantom struggles, maneuvers, and spirit actions prepare activities and execute use()", async () => {
  let pokemon;
  const beforeMsgs = new Set(game.messages.map(m => m.id));
  try {
    await withSetting("skipRollDialog", true, async () => {
      await withSetting("autoRollDamage", false, async () => {
        await withSetting("variant.spiritPlaytest", true, async () => {
          pokemon = await createTestPokemonNoSpecies({ system: { spirit: { value: 5, max: 5 } } });

          const struggle = pokemon.phantomItems.get("struggle-normal-physical");
          assertDefined(struggle);
          assert(struggle.system.activities.size > 0, "Struggle phantom should have an activity");
          await struggle.use({ targets: [] });
          assert(
            game.messages.some(m => !beforeMsgs.has(m.id)),
            "Struggle phantom use() should post a chat message"
          );

          const maneuver = [...pokemon.phantomItems.values()].find(i => i.type === "move" && !i.system.isStruggle);
          assertDefined(maneuver, "Pokemon should expose at least one maneuver phantom item");
          assert(maneuver.system.activities.size > 0, "Maneuver phantom should have an activity");
          await maneuver.use({ targets: [] });

          const spiritPhantom = [...pokemon.phantomItems.values()].find(i => i.type === "spiritaction");
          assertDefined(spiritPhantom, "Pokemon with spiritPlaytest enabled should expose a spirit action phantom");
          assert(spiritPhantom.system.activities.size > 0, "Spirit action phantom should have an activity");
          await spiritPhantom.use();
        });
      });
    });
  } finally {
    await deleteNewMessages(beforeMsgs);
    await deleteTestActor(pokemon);
  }
});
