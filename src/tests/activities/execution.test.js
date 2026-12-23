import { TestRegistry } from "../registry.js";
import { createTestPokemon, createTestPokemonNoSpecies, createTestTrainer, deleteTestActor } from "../helpers/actors.js";
import { addEffectWithRules, addItemWithRules } from "../helpers/items.js";
import { placeToken, waitForCanvasToken } from "../helpers/tokens.js";
import {
  assert,
  assertEqual,
  assertDefined,
  assertContains,
  assertNotContains,
} from "../helpers/assert.js";
import {
  cleanupCombat,
  createCombatWith,
  deleteNewMessages,
  makeActivity,
  makeEffectData,
  requireScene,
  withSetting,
} from "../helpers/env.js";
import { applyEffectsFromAttack } from "../../module/message/attack.js";
import { applyDamageFromMessage } from "../../module/message/damage.js";
import { applyEffectsFromUsage } from "../../module/message/usage.js";
import { extractModifiers } from "../../module/rules/helpers.js";
import { buildItemDomains } from "../../module/rules/pipeline.js";

const CATEGORY = "activities";

TestRegistry.register(CATEGORY, "Go, Fight, Win! tracks shared pool, per-activity uses, and resets without contentModified", async () => {
  let actor, tokenDoc, combat;
  const beforeMsgs = new Set(game.messages.map(m => m.id));
  try {
    await withSetting("variant.usePP", false, async () => {
      actor = await createTestTrainer();
      const cheers = ["cheer-1", "cheer-2", "cheer-3", "cheer-4"].map((slug, idx) =>
        makeActivity(slug, {
          type: "utility",
          name: `Cheer ${idx + 1}`,
          slug,
          sort: idx * 10,
          frequency: { type: "scene", max: 1 },
          consumption: {
            targets: [
              { type: "itemUses", target: "", value: "1" },
              { type: "activityUses", target: "", value: "1" },
            ],
          },
        })
      );
      const activities = Object.fromEntries(cheers.map(c => [c._id, c]));

      const [created] = await actor.createEmbeddedDocuments("Item", [{
        name: "[TEST] Go, Fight, Win!",
        type: "feat",
        flags: { core: { sourceId: "Compendium.ptu.feats.Item.TestGoFightWin" } },
        system: {
          slug: "go-fight-win",
          frequency: { type: "scene", max: 4 },
          activities,
        },
      }]);
      let feat = game.actors.get(actor.id).items.get(created.id);
      assertEqual(feat.system.activities.size, 4);

      await feat.use({ activityId: cheers[0]._id });
      feat = game.actors.get(actor.id).items.get(created.id);
      assertEqual(feat.flags.ptu.used, 1);
      assertEqual(feat.flags.ptu.activities[cheers[0]._id]?.used, 1);
      assertEqual(feat.flags.ptu.activities[cheers[1]._id]?.used, undefined);
      assertEqual(feat.flags.ptu.lastContentModified, undefined, "Activity flag write must not set lastContentModified");

      await feat.use({ activityId: cheers[1]._id });
      await feat.use({ activityId: cheers[2]._id });
      await feat.use({ activityId: cheers[3]._id });
      feat = game.actors.get(actor.id).items.get(created.id);
      assertEqual(feat.flags.ptu.used, 4);
      assertEqual(feat.onCooldown, true);

      await feat.onSceneEnd();
      feat = game.actors.get(actor.id).items.get(created.id);
      assertEqual(feat.flags.ptu.used, 0);
      for (const cheer of cheers) {
        assertEqual(feat.flags.ptu.activities[cheer._id]?.used, 0, `onSceneEnd should reset ${cheer.slug}`);
      }

      const dailyAct = makeActivity("daily-act", {
        type: "utility",
        name: "Daily Act",
        slug: "daily-act",
        frequency: { type: "daily", max: 1 },
        consumption: { targets: [{ type: "activityUses", target: "", value: "1" }] },
      });
      const sceneAct = makeActivity("scene-act", {
        type: "utility",
        name: "Scene Act",
        slug: "scene-act",
        frequency: { type: "scene", max: 1 },
        consumption: { targets: [{ type: "activityUses", target: "", value: "1" }] },
      });
      let mixedItem = await addItemWithRules(game.actors.get(actor.id), "feat", [], {
        name: "[TEST] Mixed Freqs",
        extraSystem: {
          frequency: { type: "daily", max: 2 },
          activities: {
            [dailyAct._id]: dailyAct,
            [sceneAct._id]: sceneAct,
          },
        },
      });
      await mixedItem.use({ activityId: dailyAct._id });
      await mixedItem.use({ activityId: sceneAct._id });
      mixedItem = game.actors.get(actor.id).items.get(mixedItem.id);
      await mixedItem.onSceneEnd();
      mixedItem = game.actors.get(actor.id).items.get(mixedItem.id);
      assertEqual(mixedItem.flags.ptu.activities[sceneAct._id]?.used, 0);
      assertEqual(mixedItem.flags.ptu.activities[dailyAct._id]?.used, 1, "onSceneEnd must not reset daily activity");

      await mixedItem.onDayEnd();
      mixedItem = game.actors.get(actor.id).items.get(mixedItem.id);
      assertEqual(mixedItem.flags.ptu.activities[dailyAct._id]?.used, 0);

      if (canvas?.scene) {
        const atWillAct = makeActivity("atwill-child", {
          type: "utility",
          name: "At-Will Child",
          slug: "atwill-child",
          sort: 0,
          frequency: { type: "at-will", max: 0 },
          consumption: { targets: [] },
        });
        const eotChildAct = makeActivity("eot-child", {
          type: "utility",
          name: "EOT Child",
          slug: "eot-child",
          sort: 10,
          frequency: { type: "eot", max: 0 },
          consumption: { targets: [{ type: "activityUses", target: "", value: "1" }] },
        });
        let eotItem = await addItemWithRules(game.actors.get(actor.id), "feat", [], {
          name: "[TEST] EOT Parent",
          extraSystem: {
            frequency: { type: "eot", max: 0 },
            activities: {
              [atWillAct._id]: atWillAct,
              [eotChildAct._id]: eotChildAct,
            },
          },
        });
        tokenDoc = await placeToken(game.actors.get(actor.id), canvas.scene, { x: 100, y: 100 });
        combat = await createCombatWith([tokenDoc]);
        await combat.startCombat();

        await eotItem.use({ activityId: atWillAct._id });
        eotItem = game.actors.get(actor.id).items.get(eotItem.id);
        assertEqual(eotItem.flags.ptu.eot, 2, "At-will activity on EOT item sets parent eot");
        assertEqual(eotItem.onCooldown, true);
        assert(!eotItem.flags.ptu.activities?.[atWillAct._id]?.eot, "At-will child should not get its own eot flag");

        await eotItem.use({ activityId: eotChildAct._id });
        eotItem = game.actors.get(actor.id).items.get(eotItem.id);
        assertEqual(eotItem.flags.ptu.activities[eotChildAct._id]?.eot, 2);

        await eotItem.onTurnEnd();
        eotItem = game.actors.get(actor.id).items.get(eotItem.id);
        assertEqual(eotItem.flags.ptu.eot, 1);
        assertEqual(eotItem.flags.ptu.activities[eotChildAct._id]?.eot, 1);

        await game.actors.get(actor.id).onDeleteCombat();
        eotItem = game.actors.get(actor.id).items.get(eotItem.id);
        assert(!eotItem.flags.ptu?.eot);
        assert(!eotItem.flags.ptu?.activities?.[eotChildAct._id]?.eot);
      }
    });
  } finally {
    await deleteNewMessages(beforeMsgs);
    await cleanupCombat({ combat, tokens: [tokenDoc], actors: [actor] });
  }
});

TestRegistry.register(CATEGORY, "Activity-scoped apply-effects domains and roll options are additive", async () => {
  if (!requireScene("activity-scoped apply-effects test")) return;

  let actor, tokenDoc;
  const beforeMsgs = new Set(game.messages.map(m => m.id));
  try {
    actor = await createTestTrainer();
    const [effItem, effAlphaId, effAlphaSlug, effBeta, effPred] = await actor.createEmbeddedDocuments("Item", [
      makeEffectData("[TEST] RE Item Level"),
      makeEffectData("[TEST] RE Alpha By Id"),
      makeEffectData("[TEST] RE Alpha By Slug"),
      makeEffectData("[TEST] RE Beta Only"),
      makeEffectData("[TEST] RE Pred Utility"),
    ]);

    const alpha = makeActivity("alpha", { type: "utility", name: "Alpha", slug: "alpha", sort: 0 });
    const beta = makeActivity("beta", { type: "utility", name: "Beta", slug: "beta", sort: 10 });

    const feat = await addItemWithRules(game.actors.get(actor.id), "feat", [
      { key: "ApplyEffect", uuid: effItem.uuid, affects: "origin", selectors: ["{item|id}-apply-effects"] },
      { key: "ApplyEffect", uuid: effAlphaId.uuid, affects: "origin", selectors: ["{item|id}-alpha-apply-effects"] },
      { key: "ApplyEffect", uuid: effAlphaSlug.uuid, affects: "origin", selectors: ["{item|slug}-alpha-apply-effects"] },
      { key: "ApplyEffect", uuid: effBeta.uuid, affects: "origin", selectors: ["{item|id}-beta-apply-effects"] },
      {
        key: "ApplyEffect",
        uuid: effPred.uuid,
        affects: "origin",
        selectors: ["{item|id}-apply-effects"],
        predicate: ["activity:slug:alpha", "activity:type:utility"],
      },
    ], {
      name: "[TEST] Scoped RE Feat",
      extraSystem: {
        activities: {
          [alpha._id]: alpha,
          [beta._id]: beta,
        },
      },
    });

    tokenDoc = await placeToken(game.actors.get(actor.id), canvas.scene, { x: 150, y: 150 });
    const canvasToken = await waitForCanvasToken(tokenDoc);
    canvasToken.control({ releaseOthers: true });

    const rulesBefore = feat.system.rules.length;
    await feat.update({ "system.snippet": "updated" });
    const refreshedFeat = game.actors.get(actor.id).items.get(feat.id);
    assertEqual(refreshedFeat.system.rules.length, rulesBefore, "Partial update should preserve rules");
    const msg = await refreshedFeat.use({ activityId: alpha._id });
    assertDefined(msg);
    await applyEffectsFromUsage({ message: msg });

    const namesAfter = game.actors.get(actor.id).items.map(i => i.name);
    const countOf = (n) => namesAfter.filter(x => x === n).length;
    assertEqual(countOf("[TEST] RE Item Level"), 2);
    assertEqual(countOf("[TEST] RE Alpha By Id"), 2);
    assertEqual(countOf("[TEST] RE Alpha By Slug"), 2);
    assertEqual(countOf("[TEST] RE Pred Utility"), 2);
    assertEqual(countOf("[TEST] RE Beta Only"), 1, "Sibling beta RE must not fire for alpha");
    canvasToken.release();
  } finally {
    await deleteNewMessages(beforeMsgs);
    await cleanupCombat({ tokens: [tokenDoc], actors: [actor] });
  }
});

TestRegistry.register(CATEGORY, "Activity-scoped attack, damage, DB, crit-range, damage-dealt, and damage-received selectors", async () => {
  if (!requireScene("activity-scoped combat RE test")) return;

  let attacker, defender, atkToken, defToken, combat;
  const beforeMsgs = new Set(game.messages.map(m => m.id));
  try {
    await withSetting("skipRollDialog", true, async () => {
      await withSetting("autoRollDamage", false, async () => {
        attacker = await createTestPokemon("rattata");
        defender = await createTestPokemon("rattata");

        const [dealtAlpha, dealtBeta, recvAlpha, recvBeta] = await attacker.createEmbeddedDocuments("Item", [
          makeEffectData("[TEST] Dealt Alpha"),
          makeEffectData("[TEST] Dealt Beta"),
          makeEffectData("[TEST] Recv Alpha"),
          makeEffectData("[TEST] Recv Beta"),
        ]);

        const alpha = makeActivity("alpha", { type: "attack", name: "Alpha", slug: "alpha", sort: 0 });
        const beta = makeActivity("beta", { type: "attack", name: "Beta", slug: "beta", sort: 10 });

        const move = await addItemWithRules(game.actors.get(attacker.id), "move", [
          { key: "FlatModifier", selectors: ["{item|id}-alpha-attack"], value: 100, label: "Alpha Hit" },
          { key: "FlatModifier", selectors: ["{item|id}-alpha-crit-range"], value: 20, label: "Alpha Crit" },
          { key: "FlatModifier", selectors: ["{item|id}-alpha-damage"], value: 15, label: "Alpha Dmg" },
          { key: "FlatModifier", selectors: ["{item|id}-alpha-damage-base"], value: 2, label: "Alpha DB" },
          { key: "ApplyEffect", uuid: dealtAlpha.uuid, affects: "origin", selectors: ["{item|id}-alpha-damage-dealt"] },
          { key: "ApplyEffect", uuid: dealtBeta.uuid, affects: "origin", selectors: ["{item|id}-beta-damage-dealt"] },
          { key: "ApplyEffect", uuid: recvAlpha.uuid, affects: "target", selectors: ["{item|id}-alpha-damage-received"] },
          { key: "ApplyEffect", uuid: recvBeta.uuid, affects: "target", selectors: ["{item|id}-beta-damage-received"] },
        ], {
          name: "[TEST] Dual Strike Move",
          extraSystem: {
            type: "Normal",
            category: "Physical",
            damageBase: "4",
            ac: "2",
            range: "Melee, 1 Target",
            frequency: { type: "at-will", max: 0 },
            activities: {
              [alpha._id]: alpha,
              [beta._id]: beta,
            },
          },
        });

        attacker = game.actors.get(attacker.id);
        const refreshedMove = attacker.items.get(move.id);
        const alphaAct = refreshedMove.system.activities.get(alpha._id);
        const betaAct = refreshedMove.system.activities.get(beta._id);

        assert(extractModifiers(attacker.synthetics, alphaAct.getAttackSelectors()).some(m => m.modifier === 100));
        assert(!extractModifiers(attacker.synthetics, betaAct.getAttackSelectors()).some(m => m.modifier === 100));

        assert(extractModifiers(attacker.synthetics, buildItemDomains(refreshedMove, "damage-base", alphaAct)).some(m => m.modifier === 2));
        assert(!extractModifiers(attacker.synthetics, buildItemDomains(refreshedMove, "damage-base", betaAct)).some(m => m.modifier === 2));

        assert(extractModifiers(attacker.synthetics, alphaAct.getDamageSelectors()).some(m => m.modifier === 15));
        assert(!extractModifiers(attacker.synthetics, betaAct.getDamageSelectors()).some(m => m.modifier === 15));

        atkToken = await placeToken(attacker, canvas.scene, { x: 200, y: 200 });
        defToken = await placeToken(defender, canvas.scene, { x: 300, y: 200 });
        combat = await createCombatWith([atkToken, defToken]);
        await combat.startCombat();

        const atkCanvas = await waitForCanvasToken(atkToken);
        const defCanvas = await waitForCanvasToken(defToken);

        let attackMsg;
        await alphaAct.roll({
          token: atkCanvas,
          targets: [defCanvas],
          callback: async (_r, _t, msg) => { attackMsg = msg; },
        });
        assertEqual(attackMsg?.flags?.ptu?.context?.targets?.[0]?.outcome, "crit-hit");

        let damageMsg;
        await alphaAct.rollDamage({
          token: atkCanvas,
          targets: attackMsg.targets,
          rollResult: attackMsg.context?.rollResult ?? null,
          options: attackMsg.context?.options ?? [],
          callback: async (_r, _t, msg) => { damageMsg = msg; },
        });
        assertDefined(damageMsg);

        await applyDamageFromMessage({ message: damageMsg, targets: damageMsg.targets, mode: "full" });

        const originNames = game.actors.get(attacker.id).items.map(i => i.name);
        const targetNames = game.actors.get(defender.id).items.map(i => i.name);
        assertEqual(originNames.filter(n => n === "[TEST] Dealt Alpha").length, 2);
        assertEqual(originNames.filter(n => n === "[TEST] Dealt Beta").length, 1);
        assertContains(targetNames, "[TEST] Recv Alpha");
        assertNotContains(targetNames, "[TEST] Recv Beta");
      });
    });
  } finally {
    await deleteNewMessages(beforeMsgs);
    await cleanupCombat({ combat, tokens: [atkToken, defToken], actors: [attacker, defender] });
  }
});

TestRegistry.register(CATEGORY, "Move overrides recalculate STAB, IWR, keywords, and standalone non-move attacks work", async () => {
  if (!requireScene("move override & IWR test")) return;

  let attacker, defender, trainer, atkToken, defToken;
  const beforeMsgs = new Set(game.messages.map(m => m.id));
  try {
    await withSetting("skipRollDialog", true, async () => {
      await withSetting("autoRollDamage", false, async () => {
        // Rattata is Normal; Squirtle is Water (weak to Electric, resists Fire).
        attacker = await createTestPokemon("rattata");
        defender = await createTestPokemon("squirtle");
        trainer = await createTestTrainer();

        const inherited = makeActivity("inherited", { type: "attack", name: "Inherited", slug: "inherited", sort: 0 });
        const electricOverride = makeActivity("elec-ov", {
          type: "attack",
          name: "Electric Override",
          slug: "elec-ov",
          sort: 10,
          attack: { type: "Electric", category: "Special", ac: "3" },
          damage: { base: "6", bonus: 5 },
        });
        const stabOverride = makeActivity("stab-ov", {
          type: "attack",
          name: "Normal Override",
          slug: "stab-ov",
          sort: 20,
          attack: { type: "Normal" },
        });

        let move = await addItemWithRules(attacker, "move", [], {
          name: "[TEST] Adaptive Move",
          extraSystem: {
            type: "Fire",
            category: "Physical",
            ac: "2",
            damageBase: "4",
            damageBonus: 1,
            range: "Melee, 1 Target",
            keywords: ["Aura"],
            frequency: { type: "at-will", max: 0 },
            activities: {
              [inherited._id]: inherited,
              [electricOverride._id]: electricOverride,
              [stabOverride._id]: stabOverride,
            },
          },
        });

        let inh = move.system.activities.get(inherited._id);
        assertEqual(inh.effectiveType, "Fire");
        assertEqual(inh.effectiveCategory, "Physical");
        assertEqual(inh.effectiveAc, "2");
        assertEqual(inh.effectiveDamageBaseRaw, "4");
        assertEqual(inh.effectiveDamageBonus, 1);
        assertEqual(inh.effectiveRange, "Melee, 1 Target");
        assertEqual(inh.damageBase.isStab, false);
        assertContains(inh.getAttackRollOptions(), "attack:keyword:aura");

        await move.update({
          "system.type": "Ice",
          "system.category": "Special",
          "system.ac": "4",
          "system.damageBase": "7",
          "system.damageBonus": 3,
          "system.range": "6, 1 Target",
        });
        move = game.actors.get(attacker.id).items.get(move.id);
        inh = move.system.activities.get(inherited._id);
        assertEqual(inh.effectiveType, "Ice");
        assertEqual(inh.effectiveCategory, "Special");
        assertEqual(inh.effectiveAc, "4");
        assertEqual(inh.effectiveDamageBaseRaw, "7");
        assertEqual(inh.effectiveDamageBonus, 3);
        assertEqual(inh.effectiveRange, "6, 1 Target");

        const stabAct = move.system.activities.get(stabOverride._id);
        assertEqual(stabAct.effectiveType, "Normal");
        assertEqual(stabAct.damageBase.isStab, true);
        assertEqual(stabAct.damageBase.postStab, 9, "STAB should add +2 DB (7 -> 9)");

        const elecAct = move.system.activities.get(electricOverride._id);
        assertEqual(elecAct.effectiveType, "Electric");
        assertEqual(elecAct.effectiveCategory, "Special");
        assertEqual(elecAct.effectiveAc, "3");
        assertEqual(elecAct.effectiveDamageBaseRaw, "6");
        assertEqual(elecAct.effectiveDamageBonus, 5);
        assertContains(elecAct.getAttackRollOptions(), "attack:keyword:aura");

        const defDoc = game.actors.get(defender.id);
        const rawDamage = 30;
        const spdef = defDoc.system.stats.spdef.total;
        const specialDr = defDoc.system.modifiers.damageReduction.special.total;
        const afterDef = rawDamage - Math.min(rawDamage, spdef);
        const reduced = afterDef - Math.min(afterDef, specialDr);
        const iwrBase = defDoc.applyIWR({
          actor: defDoc,
          damage: { total: rawDamage, totalCritImmune: rawDamage, reduced },
          item: move,
          activity: inh,
          effectiveness: 1,
          rollOptions: new Set(),
        });
        const iwrOverride = defDoc.applyIWR({
          actor: defDoc,
          damage: { total: rawDamage, totalCritImmune: rawDamage, reduced },
          item: move,
          activity: elecAct,
          effectiveness: 1,
          rollOptions: new Set(),
        });
        assert(
          iwrOverride.finalDamage > iwrBase.finalDamage,
          `Electric (${iwrOverride.finalDamage}) should deal more than Ice (${iwrBase.finalDamage})`
        );

        atkToken = await placeToken(game.actors.get(attacker.id), canvas.scene, { x: 400, y: 200 });
        defToken = await placeToken(defDoc, canvas.scene, { x: 500, y: 200 });
        const atkCanvas = await waitForCanvasToken(atkToken);
        const defCanvas = await waitForCanvasToken(defToken);

        const defHpBefore = game.actors.get(defender.id).system.health.value;
        const hpLost = await game.actors.get(defender.id).applyDamage({
          damage: { total: rawDamage, totalCritImmune: rawDamage },
          token: defToken,
          item: move,
          activity: elecAct,
          effectiveness: 1,
          rollOptions: new Set(),
        });
        assertEqual(hpLost, Math.max(1, iwrOverride.finalDamage));
        assertEqual(defHpBefore - game.actors.get(defender.id).system.health.value, hpLost);

        const featAtk = makeActivity("feat-atk", {
          type: "attack",
          name: "Feat Strike",
          slug: "feat-strike",
          attack: { type: "Normal", category: "Physical", ac: "2" },
          damage: { base: "5", bonus: 0 },
          range: { value: "Melee, 1 Target", override: true },
        });
        const feat = await addItemWithRules(trainer, "feat", [], {
          name: "[TEST] Attack Feat",
          extraSystem: { activities: { [featAtk._id]: featAtk } },
        });
        let featAtkMsg;
        await feat.system.activities.get(featAtk._id).roll({
          token: atkCanvas,
          targets: [defCanvas],
          callback: async (_r, _t, msg) => { featAtkMsg = msg; },
        });
        assertDefined(featAtkMsg);
        assertEqual(featAtkMsg.activity?.type, "attack");

        const itemStatus = makeActivity("item-status", {
          type: "statusAttack",
          name: "Flash Item",
          slug: "flash-item",
          attack: { type: "Normal", category: "Status", ac: "2" },
          range: { value: "6, 1 Target", override: true },
        });
        const plainItem = await addItemWithRules(trainer, "item", [], {
          name: "[TEST] Status Gadget",
          extraSystem: { activities: { [itemStatus._id]: itemStatus } },
        });
        let itemStatusMsg;
        await plainItem.system.activities.get(itemStatus._id).roll({
          token: atkCanvas,
          targets: [defCanvas],
          callback: async (_r, _t, msg) => { itemStatusMsg = msg; },
        });
        assertDefined(itemStatusMsg);
        assertEqual(itemStatusMsg.activity?.type, "statusAttack");
      });
    });
  } finally {
    await deleteNewMessages(beforeMsgs);
    await cleanupCombat({ tokens: [atkToken, defToken], actors: [attacker, defender, trainer] });
  }
});

TestRegistry.register(CATEGORY, "statusAttack skips auto-roll damage on a damaging move and applies effects", async () => {
  if (!requireScene("statusAttack test")) return;

  let attacker, defender, atkToken, defToken;
  const beforeMsgs = new Set(game.messages.map(m => m.id));
  try {
    await withSetting("skipRollDialog", true, async () => {
      await withSetting("autoRollDamage", true, async () => {
        attacker = await createTestPokemon("rattata");
        defender = await createTestPokemon("rattata");

        const [appliedEff] = await attacker.createEmbeddedDocuments("Item", [
          makeEffectData("[TEST] StatusAttack Effect"),
        ]);

        const statusAct = makeActivity("status-only", {
          type: "statusAttack",
          name: "Status Only",
          slug: "status-only",
        });

        const move = await addItemWithRules(game.actors.get(attacker.id), "move", [
          { key: "FlatModifier", selectors: ["attack-roll"], value: 100 },
          {
            key: "ApplyEffect",
            uuid: appliedEff.uuid,
            affects: "target",
            selectors: ["{item|id}-status-only-apply-effects"],
          },
        ], {
          name: "[TEST] Hybrid Damaging Move",
          extraSystem: {
            type: "Normal",
            category: "Physical",
            ac: "2",
            damageBase: "8",
            range: "Melee, 1 Target",
            frequency: { type: "at-will", max: 0 },
            activities: { [statusAct._id]: statusAct },
          },
        });

        atkToken = await placeToken(game.actors.get(attacker.id), canvas.scene, { x: 250, y: 350 });
        defToken = await placeToken(defender, canvas.scene, { x: 350, y: 350 });
        const atkCanvas = await waitForCanvasToken(atkToken);
        const defCanvas = await waitForCanvasToken(defToken);

        const preMsgIds = new Set(game.messages.map(m => m.id));
        const act = game.actors.get(attacker.id).items.get(move.id).system.activities.get(statusAct._id);
        await act.use({ token: atkCanvas, targets: [defCanvas] });

        const created = game.messages.filter(m => !preMsgIds.has(m.id));
        assertEqual(created.filter(m => m.flags?.ptu?.context?.type === "damage-roll").length, 0);

        const attackMsg = created.find(m => m.flags?.ptu?.context?.type === "attack-roll");
        assertDefined(attackMsg);
        assertEqual(attackMsg.activity?.type, "statusAttack");
        assertEqual(attackMsg.flags.ptu.resolved, false);

        await applyEffectsFromAttack({ message: attackMsg, targets: attackMsg.targets });
        assertContains(game.actors.get(defender.id).items.map(i => i.name), "[TEST] StatusAttack Effect");
      });
    });
  } finally {
    await deleteNewMessages(beforeMsgs);
    await cleanupCombat({ tokens: [atkToken, defToken], actors: [attacker, defender] });
  }
});

TestRegistry.register(CATEGORY, "Auto-hit ac '--' attack uses +Infinity modifier and still evaluates crits", async () => {
  if (!requireScene("auto-hit test")) return;

  let attacker, defender, atkToken, defToken;
  const beforeMsgs = new Set(game.messages.map(m => m.id));
  try {
    await withSetting("skipRollDialog", true, async () => {
      await withSetting("autoRollDamage", false, async () => {
        attacker = await createTestPokemon("rattata");
        defender = await createTestPokemon("rattata");

        await addEffectWithRules(attacker, [
          { key: "FlatModifier", selectors: ["crit-range"], value: 20 },
        ], { name: "[TEST] AutoHit Crit" });

        const autoAct = makeActivity("auto-hit", { type: "attack", name: "Auto Hit", slug: "auto-hit" });
        const move = await addItemWithRules(game.actors.get(attacker.id), "move", [], {
          name: "[TEST] Swift Clone",
          extraSystem: {
            type: "Normal",
            category: "Special",
            ac: "--",
            damageBase: "6",
            range: "6, 1 Target",
            frequency: { type: "at-will", max: 0 },
            activities: { [autoAct._id]: autoAct },
          },
        });

        atkToken = await placeToken(game.actors.get(attacker.id), canvas.scene, { x: 400, y: 350 });
        defToken = await placeToken(defender, canvas.scene, { x: 500, y: 350 });
        const atkCanvas = await waitForCanvasToken(atkToken);
        const defCanvas = await waitForCanvasToken(defToken);

        let attackRolls, attackMsg;
        await move.system.activities.get(autoAct._id).roll({
          token: atkCanvas,
          targets: [defCanvas],
          callback: async (rolls, _t, msg) => { attackRolls = rolls; attackMsg = msg; },
        });
        assertDefined(attackMsg);
        assertEqual(attackRolls?.[0]?.options?.totalModifiers, Infinity);
        assertEqual(attackMsg.rolls[0]?.options?.modifierPart, (Infinity).signedString());
        assertEqual(attackMsg.rolls[0]?.dice?.[0]?.faces, 20);
        assertEqual(attackMsg.flags.ptu.context.targets[0]?.outcome, "crit-hit");
      });
    });
  } finally {
    await deleteNewMessages(beforeMsgs);
    await cleanupCombat({ tokens: [atkToken, defToken], actors: [attacker, defender] });
  }
});

TestRegistry.register(CATEGORY, "Consumption supports itemUses, activityUses, itemQuantity, ap, spirit, attribute, and PP", async () => {
  let trainer, pokemon;
  const beforeMsgs = new Set(game.messages.map(m => m.id));
  try {
    await withSetting("variant.usePP", false, async () => {
      trainer = await createTestTrainer({ system: { ap: { value: 5, max: 5 }, money: 100 } });
      pokemon = await createTestPokemonNoSpecies({ system: { spirit: { value: 5, max: 5 }, pp: { value: 20, max: 20 } } });

      const otherResource = await addItemWithRules(trainer, "item", [], {
        name: "[TEST] Ammo",
        extraSystem: { quantity: 4, frequency: { type: "scene", max: 3 } },
      });

      const consumerAct = makeActivity("consume-all", {
        type: "utility",
        name: "Consume All",
        slug: "consume-all",
        frequency: { type: "scene", max: 2 },
        consumption: {
          targets: [
            { type: "itemUses", target: "", value: "1" },
            { type: "itemUses", target: otherResource.id, value: "1" },
            { type: "activityUses", target: "", value: "1" },
            { type: "itemQuantity", target: "", value: "1" },
            { type: "itemQuantity", target: otherResource.id, value: "2" },
            { type: "ap", target: "use", value: "2" },
            { type: "attribute", target: "money", value: "25" },
          ],
        },
      });
      const consumer = await addItemWithRules(trainer, "item", [], {
        name: "[TEST] Multi Consumer",
        extraSystem: {
          quantity: 3,
          frequency: { type: "scene", max: 3 },
          activities: { [consumerAct._id]: consumerAct },
        },
      });

      await consumer.use({ activityId: consumerAct._id });
      trainer = game.actors.get(trainer.id);
      const updatedConsumer = trainer.items.get(consumer.id);
      const updatedOther = trainer.items.get(otherResource.id);

      assertEqual(updatedConsumer.flags.ptu.used, 1);
      assertEqual(updatedOther.flags.ptu.used, 1);
      assertEqual(updatedConsumer.flags.ptu.activities[consumerAct._id]?.used, 1);
      assertEqual(updatedConsumer.system.quantity, 2);
      assertEqual(updatedOther.system.quantity, 2);
      assertEqual(trainer.system.ap.value, 3);
      assertEqual(trainer.system.money, 75);

      const bindDrainAct = makeActivity("bind-drain", {
        type: "utility",
        name: "Bind and Drain",
        slug: "bind-drain",
        consumption: {
          targets: [
            { type: "ap", target: "bind", value: "1" },
            { type: "ap", target: "drain", value: "1" },
          ],
        },
      });
      const bindDrainItem = await addItemWithRules(trainer, "feat", [], {
        name: "[TEST] BindDrain Feat",
        extraSystem: { activities: { [bindDrainAct._id]: bindDrainAct } },
      });
      await bindDrainItem.use({ activityId: bindDrainAct._id });
      trainer = game.actors.get(trainer.id);
      const apEffects = trainer.items.filter(i => i.type === "effect" && i.name === `AP: ${bindDrainItem.name}`);
      assertEqual(apEffects.length, 2);

      const tooCostlyAct = makeActivity("too-costly", {
        type: "utility",
        name: "Too Costly",
        slug: "too-costly",
        consumption: {
          targets: [
            { type: "ap", target: "use", value: "99" },
            { type: "attribute", target: "money", value: "50" },
          ],
        },
      });
      const tooCostly = await addItemWithRules(trainer, "feat", [], {
        name: "[TEST] Too Costly Feat",
        extraSystem: { activities: { [tooCostlyAct._id]: tooCostlyAct } },
      });
      const rejected = await tooCostly.use({ activityId: tooCostlyAct._id, notify: false });
      assertEqual(rejected, undefined);
      assertEqual(game.actors.get(trainer.id).system.money, 75, "Rejected use() must not consume other targets");

      const spiritAct = makeActivity("spirit-use", {
        type: "utility",
        name: "Spirit Spend",
        slug: "spirit-use",
        consumption: { targets: [{ type: "spirit", target: "", value: "2" }] },
      });
      const spiritItem = await addItemWithRules(pokemon, "spiritaction", [], {
        name: "[TEST] Spirit Spend",
        extraSystem: { activities: { [spiritAct._id]: spiritAct } },
      });
      await spiritItem.use({ activityId: spiritAct._id });
      assertEqual(game.actors.get(pokemon.id).system.spirit.value, 3);
    });

    await withSetting("variant.usePP", true, async () => {
      const ppAct = makeActivity("pp-act", {
        type: "utility",
        name: "PP Act",
        slug: "pp-act",
        frequency: { type: "scene", max: 2 },
        consumption: { targets: [{ type: "activityUses", target: "", value: "1" }] },
      });
      const ppItem = await addItemWithRules(game.actors.get(pokemon.id), "move", [], {
        name: "[TEST] PP Move",
        extraSystem: {
          type: "Normal",
          category: "Status",
          ac: "--",
          damageBase: "--",
          frequency: { type: "scene", max: 2 },
          activities: { [ppAct._id]: ppAct },
        },
      });
      const ppBefore = game.actors.get(pokemon.id).system.pp.value;
      const expectedCost = ppItem.system.activities.get(ppAct._id).effectivePpCost;
      await ppItem.use({ activityId: ppAct._id });
      const afterActor = game.actors.get(pokemon.id);
      assertEqual(afterActor.system.pp.value, ppBefore - expectedCost);
      assert(!afterActor.items.get(ppItem.id).flags.ptu?.activities?.[ppAct._id]?.used);
    });
  } finally {
    await deleteNewMessages(beforeMsgs);
    await deleteTestActor(trainer);
    await deleteTestActor(pokemon);
  }
});

TestRegistry.register(CATEGORY, "Pokeball capture and contestmove contest activities execute and consume", async () => {
  if (!requireScene("capture activity test")) return;

  let trainer, wildMon, wildToken;
  const beforeMsgs = new Set(game.messages.map(m => m.id));
  try {
    await withSetting("skipRollDialog", true, async () => {
      trainer = await createTestTrainer();
      wildMon = await createTestPokemon("rattata");
      wildToken = await placeToken(wildMon, canvas.scene, { x: 100, y: 400 });
      const wildCanvas = await waitForCanvasToken(wildToken);

      const ball = await addItemWithRules(trainer, "pokeball", [], {
        name: "[TEST] Great Ball",
        extraSystem: { quantity: 1, modifier: -5 },
      });
      assertDefined(ball.captureActivity);
      assertEqual(ball.captureActivity.effectiveModifier, -5);
      assertEqual(ball.captureActivity.effectiveAc, 4);

      const roll = await ball.captureActivity.roll(null, {
        target: wildCanvas,
        callback: async () => {},
      });
      assertDefined(roll);
      const updatedBall = game.actors.get(trainer.id).items.get(ball.id);
      assertEqual(updatedBall.system.quantity, 0);
      assertEqual(await updatedBall.captureActivity.validateConsumption({ notify: false }), false);

      const contest = await addItemWithRules(trainer, "contestmove", [], {
        name: "[TEST] Cool Contest Move",
        extraSystem: {
          type: "Cool",
          dice: 4,
          frequency: { type: "scene", max: 1 },
        },
      });
      const contestAct = contest.system.activities.getByType("contest")[0];
      assertDefined(contestAct);
      assertEqual(contestAct.effectiveContestType, "Cool");
      assertEqual(contestAct.effectiveDice, 4);

      const msg = await contest.use();
      assertEqual(msg?.flags?.ptu?.context?.type, "usage");
      assertEqual(game.actors.get(trainer.id).items.get(contest.id).flags.ptu.used, 1);
    });
  } finally {
    await deleteNewMessages(beforeMsgs);
    await cleanupCombat({ tokens: [wildToken], actors: [trainer, wildMon] });
  }
});
