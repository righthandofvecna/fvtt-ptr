import { TestRegistry } from "../registry.js";
import { createTestPokemon, deleteTestActor } from "../helpers/actors.js";
import { addEffectWithRules } from "../helpers/items.js";
import { assert, assertContains, assertNotContains } from "../helpers/assert.js";

const CATEGORY = "rule-elements";
const SPECIES = "rattata";

TestRegistry.register(CATEGORY, "TypeOverwrite | mode=subtract removes a type from dual-type actor", async () => {
  let actor = await createTestPokemon(SPECIES);
  await addEffectWithRules(actor, [
    { key: "TypeOverwrite", value: ["Fire", "Flying"], mode: "overwrite" },
    { key: "TypeOverwrite", value: "Fire", mode: "subtract" },
  ]);

  actor = game.actors.get(actor.id);
  assertNotContains(actor.types, "Fire", "Fire type should be removed");
  assertNotContains(actor.system.typing, "Fire", "Fire type should be removed from system typing");
  assert(!actor.flags.ptu.rollOptions.all["self:types:fire"], "Roll options should not include Fire after subtract");
  assertContains(actor.types, "Flying", "Flying type should remain");
  assertContains(actor.system.typing, "Flying", "Flying type should remain in system typing");
  assert(actor.flags.ptu.rollOptions.all["self:types:flying"], "Roll options should still include Flying");

  await deleteTestActor(actor);
});

TestRegistry.register(CATEGORY, "TypeOverwrite | mode=subtract falls back to Untyped when all types are removed", async () => {
  let actor = await createTestPokemon(SPECIES);
  assertContains(actor.types, "Normal", "Rattata should start as Normal type");

  await addEffectWithRules(actor, [{
    key: "TypeOverwrite",
    value: "Normal",
    mode: "subtract",
  }]);

  actor = game.actors.get(actor.id);
  assertNotContains(actor.types, "Normal", "Normal type should be removed");
  assertContains(actor.types, "Untyped", "Actor should become Untyped when all types are removed");
  assertContains(actor.system.typing, "Untyped", "Actor system typing should be Untyped");
  assert(!actor.flags.ptu.rollOptions.all["self:types:normal"], "Roll options should not include Normal");
  assert(actor.flags.ptu.rollOptions.all["self:types:untyped"], "Roll options should include Untyped");

  await deleteTestActor(actor);
});

TestRegistry.register(CATEGORY, "TypeOverwrite | mode=add adds a type alongside existing", async () => {
  let actor = await createTestPokemon(SPECIES);
  await addEffectWithRules(actor, [{
    key: "TypeOverwrite",
    value: "Fire",
    mode: "add",
  }]);

  actor = game.actors.get(actor.id);
  assertContains(actor.types, "Fire", "Fire type should be added");
  assertContains(actor.types, "Normal", "Normal type should be retained");
  assert(actor.flags.ptu.rollOptions.all["self:types:fire"], "Roll options should include Fire");
  assert(actor.flags.ptu.rollOptions.all["self:types:normal"], "Roll options should include Normal");

  await deleteTestActor(actor);
});
