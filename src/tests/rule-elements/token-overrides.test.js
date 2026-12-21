/**
 * Tests for the TokenAlteration rule element.
 *
 * Populates `actor.synthetics.tokenOverrides` during `afterPrepareData`.
 * Works without a species item (tokenOverrides is populated before the
 * species-required `onPrepareDerivedData` phase).
 */
import { TestRegistry } from "../registry.js";
import { createTestPokemonNoSpecies, deleteTestActor } from "../helpers/actors.js";
import { addEffectWithRules } from "../helpers/items.js";
import { assertEqual, assertDefined } from "../helpers/assert.js";

const CATEGORY = "rule-elements";

TestRegistry.register(CATEGORY, "TokenAlteration | sets synthetics.tokenOverrides.name", async () => {
  let actor = await createTestPokemonNoSpecies();
  await addEffectWithRules(actor, [{
    key: "TokenAlteration",
    name: "Test Override Name",
  }]);

  actor = game.actors.get(actor.id);
  assertEqual(actor.synthetics.tokenOverrides.name, "Test Override Name",
    "TokenAlteration should set synthetics.tokenOverrides.name");

  await deleteTestActor(actor);
});

TestRegistry.register(CATEGORY, "TokenAlteration | predicate prevents name override when not met", async () => {
  let actor = await createTestPokemonNoSpecies();
  await addEffectWithRules(actor, [{
    key: "TokenAlteration",
    name: "Should Not Apply",
    predicate: ["self:level:50"],
  }]);

  actor = game.actors.get(actor.id);
  const name = actor.synthetics.tokenOverrides.name;
  if (name === "Should Not Apply") {
    throw new Error("TokenAlteration with failing predicate should NOT set tokenOverrides.name");
  }

  await deleteTestActor(actor);
});

TestRegistry.register(CATEGORY, "TokenAlteration | sets synthetics.tokenOverrides.texture.src", async () => {
  let actor = await createTestPokemonNoSpecies();
  await addEffectWithRules(actor, [{
    key: "TokenAlteration",
    img: "systems/ptu/static/images/test-override.png",
  }]);

  actor = game.actors.get(actor.id);
  const texture = actor.synthetics.tokenOverrides.texture;
  assertDefined(texture, "synthetics.tokenOverrides.texture should be defined after TokenAlteration");
  assertEqual(texture.src, "systems/ptu/static/images/test-override.png",
    "TokenAlteration should set texture.src");

  await deleteTestActor(actor);
});

TestRegistry.register(CATEGORY, "TokenAlteration | merges texture properties across multiple rules", async () => {
  let actor = await createTestPokemonNoSpecies();
  await addEffectWithRules(actor, [
    {
      key: "TokenAlteration",
      img: "systems/ptu/static/images/test-override.png",
    },
    {
      key: "TokenAlteration",
      scale: 1.5,
    },
  ]);

  actor = game.actors.get(actor.id);
  const texture = actor.synthetics.tokenOverrides.texture;
  assertDefined(texture, "synthetics.tokenOverrides.texture should be defined");
  assertEqual(texture.src, "systems/ptu/static/images/test-override.png",
    "First TokenAlteration img should be preserved when second sets scale");
  assertEqual(texture.scaleX, 1.5, "Second TokenAlteration should set scaleX");
  assertEqual(texture.scaleY, 1.5, "Second TokenAlteration should set scaleY");

  await deleteTestActor(actor);
});

TestRegistry.register(CATEGORY, "TokenAlteration | sets synthetics.tokenOverrides.light", async () => {
  let actor = await createTestPokemonNoSpecies();
  await addEffectWithRules(actor, [{
    key: "TokenAlteration",
    light: { dim: 6, bright: 3 },
  }]);

  actor = game.actors.get(actor.id);
  const light = actor.synthetics.tokenOverrides.light;
  assertDefined(light, "synthetics.tokenOverrides.light should be set after TokenAlteration");
  assertEqual(light.dim, 6, "TokenAlteration light dim radius should be 6");
  assertEqual(light.bright, 3, "TokenAlteration light bright radius should be 3");

  await deleteTestActor(actor);
});
