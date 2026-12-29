import { TestRegistry } from "../registry.js";
import { createTestPokemonNoSpecies, deleteTestActor } from "../helpers/actors.js";
import { addEffectWithRules } from "../helpers/items.js";
import { assertEqual } from "../helpers/assert.js";

const CATEGORY = "rule-elements";

TestRegistry.register(CATEGORY, "AELike | injected property path validates after resolution", async () => {
  let actor = await createTestPokemonNoSpecies();
  const effect = await addEffectWithRules(actor, [{
    key: "ActiveEffectLike",
    mode: "add",
    path: "{item|flags.ptu.rulesSelections.{item|id}}",
    value: 2,
    phase: "applyAEs",
  }], { extraSystem: { enabled: false } });

  await effect.update({
    [`flags.ptu.rulesSelections.${effect.id}`]: "system.modifiers.acBonus.mod",
    "system.enabled": true,
  });

  actor = game.actors.get(actor.id);
  assertEqual(actor.system.modifiers.acBonus.mod, 2, "AELike should resolve and validate injected path before applying");
  await deleteTestActor(actor);
});
