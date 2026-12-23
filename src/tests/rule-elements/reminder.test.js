/**
 * Tests for the Reminder rule element.
 *
 * Reminder registers deferred message constructors in
 * `actor.synthetics.reminders[selector][reminderId]` during `beforePrepareData`.
 * The actual reminder messages are sent during roll hooks.
 */
import { TestRegistry } from "../registry.js";
import { createTestPokemonNoSpecies, deleteTestActor } from "../helpers/actors.js";
import { addEffectWithRules } from "../helpers/items.js";
import { assertDefined, assertEqual, assertGreaterThan } from "../helpers/assert.js";

const CATEGORY = "rule-elements";

// Registers construct in synthetics.reminders
TestRegistry.register(CATEGORY, "Reminder | registers construct in actor.synthetics.reminders", async () => {
  let actor = await createTestPokemonNoSpecies();
  await addEffectWithRules(actor, [{
    key: "Reminder",
    selectors: ["test-reminder-selector"],
    affects: "origin",
    message: "Test reminder message.",
  }]);

  actor = game.actors.get(actor.id);

  const reminders = actor.synthetics.reminders;
  assertDefined(reminders, "actor.synthetics.reminders should be defined after Reminder");
  const bucket = reminders?.["test-reminder-selector"];
  assertDefined(bucket, "reminders should have a key for the selector");
  assertGreaterThan(Object.keys(bucket).length, 0, "Bucket should have at least one reminder entry");

  await deleteTestActor(actor);
});

TestRegistry.register(CATEGORY, "Reminder | skips when item is on cooldown unless ignoreCooldown is true", async () => {
  let actor = await createTestPokemonNoSpecies();
  const [item] = await actor.createEmbeddedDocuments("Item", [{
    name: "Cooldown Reminder Move",
    type: "move",
    system: {
      frequency: { type: "eot" },
      rules: [
        {
          key: "Reminder",
          selectors: ["test-cooldown-skip"],
          affects: "origin",
          message: "Should skip on cooldown.",
        },
        {
          key: "Reminder",
          selectors: ["test-cooldown-allow"],
          affects: "origin",
          ignoreCooldown: true,
          message: "Should send on cooldown.",
        },
      ],
    },
    flags: { ptu: { eot: 1 } },
  }]);

  actor = game.actors.get(actor.id);
  const embeddedItem = actor.items.get(item.id);
  assertEqual(embeddedItem.onCooldown, true, "Test move should be on cooldown");

  const skipConstruct = Object.values(actor.synthetics.reminders?.["test-cooldown-skip"]?.origin ?? {})[0];
  const allowConstruct = Object.values(actor.synthetics.reminders?.["test-cooldown-allow"]?.origin ?? {})[0];
  assertDefined(skipConstruct, "skip reminder construct should be registered");
  assertDefined(allowConstruct, "allow reminder construct should be registered");

  assertEqual(await skipConstruct(), null, "Reminder without ignoreCooldown should return null on cooldown");
  assertDefined(await allowConstruct(), "Reminder with ignoreCooldown should still fire on cooldown");

  await deleteTestActor(actor);
});
