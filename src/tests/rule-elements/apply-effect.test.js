import { TestRegistry } from "../registry.js";
import { createTestPokemon, deleteTestActor } from "../helpers/actors.js";
import { addEffectWithRules } from "../helpers/items.js";
import { assertDefined, assert } from "../helpers/assert.js";
import { findItemInCompendium } from "../../util/misc.js";

const CATEGORY = "rule-elements";

TestRegistry.register(CATEGORY, "ApplyEffect | modifications are applied to extracted effect data", async () => {
  let actor = await createTestPokemon();
  const effectItem = await findItemInCompendium({ type: "effect", name: "Burned" });
  if (!effectItem) throw new Error("Could not find 'Burned' in the effects compendium. Ensure ptu.effects is loaded.");

  await addEffectWithRules(actor, [{
    key: "ApplyEffect",
    uuid: effectItem.uuid,
    affects: "target",
    selectors: ["attack-roll"],
    modifications: [
      { key: "name", operation: "override", value: "Modified Burned" },
      { key: "system.effect", operation: "override", value: "Custom text" },
    ],
  }]);

  actor = game.actors.get(actor.id);

  const construct = actor.synthetics.applyEffects["attack-roll"]?.target?.[0];
  assertDefined(construct, "ApplyEffect construct should be registered on actor.synthetics.applyEffects");

  const effectData = await construct({ test: actor.getRollOptions() });
  assertDefined(effectData, "Construct should resolve to effect data");
  assert(effectData.name === "Modified Burned", `Expected name 'Modified Burned', got '${effectData.name}'`);
  assert(
    effectData.system.effect.startsWith("Custom text") && effectData.system.effect.includes("<blockquote>Applied by"),
    `Expected modified effect text with attribution blockquote, got '${effectData.system.effect}'`
  );

  await deleteTestActor(actor);
});
