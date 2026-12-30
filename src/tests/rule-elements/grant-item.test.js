import { TestRegistry } from "../registry.js";
import { createTestPokemonNoSpecies, deleteTestActor } from "../helpers/actors.js";
import { addEffectWithRules } from "../helpers/items.js";
import { assertEqual, assertDefined } from "../helpers/assert.js";
import { findItemInCompendium } from "../../util/misc.js";

const CATEGORY = "rule-elements";

TestRegistry.register(CATEGORY, "GrantItem | granting effect origin propagates to granted item", async () => {
  let actor = await createTestPokemonNoSpecies();
  try {
    const ability = await findItemInCompendium({ type: "ability", name: "Adaptability" });
    if (!ability) throw new Error("Could not find 'Adaptability' in the abilities compendium. Ensure ptu.abilities is loaded.");
    const origin = "Actor.testOrigin12345";

    await addEffectWithRules(actor, [{
      key: "GrantItem",
      uuid: ability.uuid,
      onDeleteActions: { grantee: "cascade" },
    }], { name: "[TEST] GrantItem Origin", extraSystem: { origin } });

    actor = game.actors.get(actor.id);
    const grantedAbility = actor.items.find(i => i.type === "ability" && i.slug === "adaptability");
    assertDefined(grantedAbility, "Granted 'Adaptability' ability should be present on actor");
    assertEqual(grantedAbility.system.origin, origin, "Granted item should inherit the granting effect's origin");
  } finally {
    await deleteTestActor(actor);
  }
});
