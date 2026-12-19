/**
 * Tests for the ActiveEffectLike (AELike) rule element.
 *
 * AELike directly modifies actor properties during data preparation.
 * Most tests here use a Pokemon actor WITHOUT a species, which is fine because
 * AELike in the "applyAEs" phase runs before `onPrepareDerivedData` (which is
 * the only phase that requires a species item).
 */
import { TestRegistry } from "../registry.js";
import { createTestPokemonNoSpecies, createTestPokemon, deleteTestActor } from "../helpers/actors.js";
import { addEffectWithRules } from "../helpers/items.js";
import { assertEqual, assertGreaterThan } from "../helpers/assert.js";

const CATEGORY = "rule-elements";

// mode: add
TestRegistry.register(CATEGORY, "AELike | mode=add increases numeric actor path", async () => {
  let actor = await createTestPokemonNoSpecies();
  const before = actor.system.modifiers.acBonus.mod ?? 0;
  assertEqual(before, 0, "Baseline acBonus.mod should be 0");

  await addEffectWithRules(actor, [{
    key: "ActiveEffectLike",
    mode: "add",
    path: "system.modifiers.acBonus.mod",
    value: 5,
    phase: "applyAEs",
  }]);

  actor = game.actors.get(actor.id);
  assertEqual(actor.system.modifiers.acBonus.mod, 5, "AELike add should set acBonus.mod to 5");
  await deleteTestActor(actor);
});

// mode: override
TestRegistry.register(CATEGORY, "AELike | mode=override sets actor path to exact value", async () => {
  let actor = await createTestPokemonNoSpecies();
  await addEffectWithRules(actor, [{
    key: "ActiveEffectLike",
    mode: "override",
    path: "system.modifiers.acBonus.mod",
    value: 99,
    phase: "applyAEs",
  }]);

  actor = game.actors.get(actor.id);
  assertEqual(actor.system.modifiers.acBonus.mod, 99, "AELike override should set acBonus.mod to 99");
  await deleteTestActor(actor);
});

// mode: multiply
TestRegistry.register(CATEGORY, "AELike | mode=multiply scales an existing value", async () => {
  // Seed the actor with a non-default value first via an add, then multiply.
  let actor = await createTestPokemonNoSpecies();
  // First set acBonus.mod to 4 with add.
  await addEffectWithRules(actor, [
    { key: "ActiveEffectLike", mode: "add", path: "system.modifiers.acBonus.mod", value: 4, phase: "applyAEs" },
    { key: "ActiveEffectLike", mode: "multiply", path: "system.modifiers.acBonus.mod", value: 3, phase: "applyAEs", priority: 30 },
  ], { name: "[TEST] Multiply Effect" });

  actor = game.actors.get(actor.id);
  assertEqual(actor.system.modifiers.acBonus.mod, 12, "AELike multiply should yield 4 × 3 = 12");
  await deleteTestActor(actor);
});

// predicate: effect is skipped when predicate does not pass
TestRegistry.register(CATEGORY, "AELike | predicate prevents modification when condition not met", async () => {
  let actor = await createTestPokemonNoSpecies();
  // Predicate requires "self:level:50" which will not be set on a level-1-ish actor without species.
  await addEffectWithRules(actor, [{
    key: "ActiveEffectLike",
    mode: "add",
    path: "system.modifiers.acBonus.mod",
    value: 7,
    phase: "applyAEs",
    predicate: ["self:level:50"],
  }]);

  actor = game.actors.get(actor.id);
  assertEqual(actor.system.modifiers.acBonus.mod, 0, "AELike with failing predicate should not modify acBonus.mod");
  await deleteTestActor(actor);
});


// preparation logic recomputes stats if stage, skill, or contest stat changes
TestRegistry.register(CATEGORY, "AELike | stat + skill + contest change during afterDerived phase should recompute", async () => {
  let actor = await createTestPokemon();
  const beforeAtk = actor.system.stats?.atk?.total ?? 0;
  const beforeCool = actor.system.contests?.stats?.cool?.total ?? 0;
  const beforeBeauty = actor.system.contests?.stats?.beauty?.total ?? 0;
  const beforeStealth = actor.system.skills?.stealth?.modifier?.total ?? 0;

  await addEffectWithRules(actor, [{
    key: "ActiveEffectLike",
    mode: "add",
    path: "system.stats.atk.stage.mod",
    value: 5,
    phase: "afterDerived",
  },{
    key: "ActiveEffectLike",
    mode: "add",
    path: "system.contests.stats.beauty.poffins.mod",
    value: 3,
    phase: "afterDerived",
  },{
    key: "ActiveEffectLike",
    mode: "add",
    path: "system.skills.stealth.modifier.mod",
    value: 2,
    phase: "afterDerived",
  }]);

  actor = game.actors.get(actor.id);
  assertEqual(actor.system.stats.atk.stage.mod, 5, "AELike add should set atk.stage.mod to 5");
  assertGreaterThan(actor.system.stats.atk.total, beforeAtk, "Preparation logic should recompute atk.total after stage.mod changes");
  assertGreaterThan(actor.system.contests.stats.cool.total, beforeCool, "Preparation logic should recompute cool.total after the linked attack stat changes");
  assertGreaterThan(actor.system.contests.stats.beauty.total, beforeBeauty, "Preparation logic should recompute beauty.total after poffins.mod changes");
  assertGreaterThan(actor.system.skills.stealth.modifier.total, beforeStealth, "Preparation logic should recompute stealth.modifier.total after modifier.mod changes");
  await deleteTestActor(actor);
});

// modifier totals are recalculated when .mod changes in afterDerived
TestRegistry.register(CATEGORY, "AELike | simple modifier total recomputed after afterDerived mod change", async () => {
  let actor = await createTestPokemon();
  const before = actor.system.modifiers.acBonus.total ?? 0;

  await addEffectWithRules(actor, [{
    key: "ActiveEffectLike",
    mode: "add",
    path: "system.modifiers.acBonus.mod",
    value: 7,
    phase: "afterDerived",
  }]);

  actor = game.actors.get(actor.id);
  assertEqual(actor.system.modifiers.acBonus.mod, 7, "acBonus.mod should be 7 after afterDerived AELike");
  assertEqual(actor.system.modifiers.acBonus.total, before + 7, "cleanupPrepareDerivedData should recompute acBonus.total");
  await deleteTestActor(actor);
}, { description: "Regression: modifier totals were not recomputed in cleanupPrepareDerivedData." });

TestRegistry.register(CATEGORY, "AELike | nested modifier total recomputed after afterDerived mod change", async () => {
  let actor = await createTestPokemon();
  const beforeDR = actor.system.modifiers.damageReduction.physical.total ?? 0;

  await addEffectWithRules(actor, [{
    key: "ActiveEffectLike",
    mode: "add",
    path: "system.modifiers.damageReduction.physical.mod",
    value: 5,
    phase: "afterDerived",
  }]);

  actor = game.actors.get(actor.id);
  assertEqual(
    actor.system.modifiers.damageReduction.physical.mod, 5,
    "damageReduction.physical.mod should be 5"
  );
  assertEqual(
    actor.system.modifiers.damageReduction.physical.total, beforeDR + 5,
    "cleanupPrepareDerivedData should recompute damageReduction.physical.total"
  );
  await deleteTestActor(actor);
}, { description: "Regression: nested modifier totals (damageReduction) not recomputed after afterDerived." });

TestRegistry.register(CATEGORY, "AELike | direct total change preserved alongside mod change", async () => {
  // If someone adds to .total directly AND to .mod, both deltas should be reflected.
  let actor = await createTestPokemon();
  const beforeTotal = actor.system.modifiers.acBonus.total ?? 0;

  await addEffectWithRules(actor, [
    {
      key: "ActiveEffectLike",
      mode: "add",
      path: "system.modifiers.acBonus.mod",
      value: 3,
      phase: "afterDerived",
      priority: 20,
    },
    {
      key: "ActiveEffectLike",
      mode: "add",
      path: "system.modifiers.acBonus.total",
      value: 10,
      phase: "afterDerived",
      priority: 30,
    },
  ], { name: "[TEST] acBonus dual change" });

  actor = game.actors.get(actor.id);
  assertEqual(
    actor.system.modifiers.acBonus.total, beforeTotal + 3 + 10,
    "Both mod change (+3) and direct total change (+10) should be reflected"
  );
  await deleteTestActor(actor);
}, { description: "Regression guard: direct .total changes must not be discarded when .mod also changes." });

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
