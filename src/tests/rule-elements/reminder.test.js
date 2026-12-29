import { TestRegistry } from "../registry.js";
import { createTestPokemonNoSpecies, deleteTestActor } from "../helpers/actors.js";
import { assertDefined, assertEqual } from "../helpers/assert.js";

const CATEGORY = "rule-elements";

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
