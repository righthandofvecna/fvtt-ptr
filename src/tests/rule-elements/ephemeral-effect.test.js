/**
 * Tests for the EphemeralEffect rule element.
 *
 * EphemeralEffect registers deferred effect constructors in
 * `actor.synthetics.ephemeralEffects[selector][affects]`.
 * These are applied to contextual clones during attack rolls.
 */
import { TestRegistry } from "../registry.js";
import { createTestPokemonNoSpecies, deleteTestActor } from "../helpers/actors.js";
import { addEffectWithRules } from "../helpers/items.js";
import { assertDefined, assertEqual, assertGreaterThan } from "../helpers/assert.js";
import { findItemInCompendium } from "../../util/misc.js";
import { applyPostAttackEffects } from "../../module/rules/pipeline.js";

const CATEGORY = "rule-elements";

// Registers deferred construct for target
TestRegistry.register(CATEGORY, "EphemeralEffect | registers deferred construct in ephemeralEffects", async () => {
  let actor = await createTestPokemonNoSpecies();
  const effectItem = await findItemInCompendium({ type: "effect", name: "Burned" });
  if (!effectItem) throw new Error("Could not find 'Burned' in the effects compendium.");

  await addEffectWithRules(actor, [{
    key: "EphemeralEffect",
    uuid: effectItem.uuid,
    affects: "target",
    selectors: ["test-ephemeral-selector"],
  }]);

  actor = game.actors.get(actor.id);

  const bucket = actor.synthetics.ephemeralEffects?.["test-ephemeral-selector"];
  assertDefined(bucket, "ephemeralEffects should have an entry for the selector");
  assertGreaterThan(bucket.target.length, 0, "Target bucket should have at least one deferred construct");

  await deleteTestActor(actor);
});

// Registers deferred construct for origin
TestRegistry.register(CATEGORY, "EphemeralEffect | registers construct in origin bucket", async () => {
  let actor = await createTestPokemonNoSpecies();
  const effectItem = await findItemInCompendium({ type: "effect", name: "Burned" });
  if (!effectItem) throw new Error("Could not find 'Burned' in the effects compendium.");

  await addEffectWithRules(actor, [{
    key: "EphemeralEffect",
    uuid: effectItem.uuid,
    affects: "origin",
    selectors: ["test-ephemeral-origin-selector"],
  }]);

  actor = game.actors.get(actor.id);
  const bucket = actor.synthetics.ephemeralEffects?.["test-ephemeral-origin-selector"];
  assertDefined(bucket, "ephemeralEffects should have an entry for the selector");
  assertGreaterThan(bucket.origin.length, 0, "Origin bucket should have at least one deferred construct");

  await deleteTestActor(actor);
});

TestRegistry.register(CATEGORY, "EphemeralEffect | apply-effects-received blocks applied effect conditionally", async () => {
  let origin = await createTestPokemonNoSpecies();
  let target = await createTestPokemonNoSpecies();

  try {
    const burned = await findItemInCompendium({ type: "effect", name: "Burned" });
    if (!burned) throw new Error("Could not find 'Burned' in the effects compendium.");

    await addEffectWithRules(origin, [{
      key: "ApplyEffect",
      uuid: burned.uuid,
      affects: "target",
      selectors: ["apply-effects"],
    }]);

    const immunityEffect = await addEffectWithRules(origin, [{
      key: "RollOption",
      domain: "all",
      option: "self:immune:effect:burned",
    }], { name: "Temp Burn Immunity" });

    await addEffectWithRules(target, [{
      key: "EphemeralEffect",
      uuid: immunityEffect.uuid,
      affects: "origin",
      selectors: ["apply-effects-received"],
      predicate: ["move:type:fire"],
    }]);

    origin = game.actors.get(origin.id);
    target = game.actors.get(target.id);

    await applyPostAttackEffects({
      origin,
      targets: [{ actor: target, outcome: "hit" }],
      targetDomains: ["apply-effects"],
      originDomains: ["apply-effects"],
      messageOptions: ["move:type:fire"],
    });

    target = game.actors.get(target.id);
    assertEqual(
      target.items.some(i => i.name === "Burned"),
      false,
      "Burned should be blocked when apply-effects-received ephemeral immunity matches"
    );
    assertEqual(
      target.items.some(i => i.name.includes("Temp Burn Immunity")),
      false,
      "Ephemeral immunity effect should not persist on target"
    );
  } finally {
    await deleteTestActor(origin);
    await deleteTestActor(target);
  }
});
