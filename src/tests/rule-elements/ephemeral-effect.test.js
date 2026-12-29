import { TestRegistry } from "../registry.js";
import { createTestPokemonNoSpecies, deleteTestActor } from "../helpers/actors.js";
import { addEffectWithRules } from "../helpers/items.js";
import { assertEqual } from "../helpers/assert.js";
import { findItemInCompendium } from "../../util/misc.js";
import { applyPostAttackEffects } from "../../module/rules/pipeline.js";

const CATEGORY = "rule-elements";

TestRegistry.register(CATEGORY, "EphemeralEffect | apply-effects-received blocks applied effect conditionally", async () => {
  let origin = await createTestPokemonNoSpecies();
  let target = await createTestPokemonNoSpecies();
  let immunityItem;

  try {
    const burned = await findItemInCompendium({ type: "effect", name: "Burned" });
    if (!burned) throw new Error("Could not find 'Burned' in the effects compendium.");

    await addEffectWithRules(origin, [{
      key: "ApplyEffect",
      uuid: burned.uuid,
      affects: "target",
      selectors: ["apply-effects"],
    }]);

    // Store the immunity effect as a standalone world item so origin does not
    // already carry self:immune:effect:burned unconditionally.
    immunityItem = await Item.create({
      name: "[TEST] Temp Burn Immunity",
      type: "effect",
      system: {
        duration: { unit: "unlimited" },
        enabled: true,
        rules: [{
          key: "RollOption",
          domain: "all",
          option: "self:immune:effect:burned",
        }],
      },
    });

    await addEffectWithRules(target, [{
      key: "EphemeralEffect",
      uuid: immunityItem.uuid,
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

    origin = game.actors.get(origin.id);
    target = game.actors.get(target.id);
    assertEqual(
      target.items.some(i => i.name === "Burned"),
      false,
      "Burned should be blocked when apply-effects-received ephemeral immunity matches"
    );
    assertEqual(
      origin.items.some(i => i.name.includes("Temp Burn Immunity")),
      false,
      "Ephemeral immunity effect should not persist on origin"
    );
  } finally {
    if (immunityItem?.id) await game.items.get(immunityItem.id)?.delete();
    await deleteTestActor(origin);
    await deleteTestActor(target);
  }
});
