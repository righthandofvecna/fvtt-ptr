/**
 * Double Strike Automation Tests
 *
 * Verifies the Double Strike keyword helpers, dual attack rolls, and 5-variant
 * damage roll formulas (1 hit, 1 hit + crit, 2 hits, 2 hits + 1 crit, 2 hits + 2 crits).
 */
import { TestRegistry } from "../registry.js";
import { createTestPokemon, deleteTestActor } from "../helpers/actors.js";
import { addEffectWithRules } from "../helpers/items.js";
import { placeToken, waitForCanvasToken, removeToken } from "../helpers/tokens.js";
import { assert, assertEqual, assertDefined } from "../helpers/assert.js";
import { findItemInCompendium } from "../../util/misc.js";
import {
    combineStrikeOutcomes,
    doubleStrikeRollIndex,
    isHitOutcome,
    summarizeStrikes,
} from "../../module/system/damage/double-strike.js";

const CATEGORY = "double-strike";

async function withSkipDialog(fn) {
    const previous = game.settings.get("ptu", "skipRollDialog");
    await game.settings.set("ptu", "skipRollDialog", true);
    try {
        return await fn();
    } finally {
        await game.settings.set("ptu", "skipRollDialog", previous);
    }
}

async function addDoubleKick(actor) {
    const move = await findItemInCompendium({ type: "move", name: "Double Kick" });
    if (!move) throw new Error("Could not find 'Double Kick' in the moves compendium.");
    const [item] = await actor.createEmbeddedDocuments("Item", [move.toObject()]);
    return game.actors.get(actor.id).items.get(item.id);
}

function requireScene() {
    if (!canvas?.scene) {
        console.warn("PTU Tests | Skipping Double Strike integration test — no active scene.");
        return false;
    }
    return true;
}

// ===========================================================================
// TEST 1 – Pure helper logic for combining & indexing strike outcomes.
// ===========================================================================
TestRegistry.register(
    CATEGORY,
    "Helpers | combineStrikeOutcomes, summarizeStrikes, doubleStrikeRollIndex",
    async () => {
        assert(isHitOutcome("hit"), "hit is a hit outcome");
        assert(isHitOutcome("crit-hit"), "crit-hit is a hit outcome");
        assert(isHitOutcome("blocked-crit"), "blocked-crit is a hit outcome");
        assert(!isHitOutcome("miss"), "miss is not a hit outcome");
        assert(!isHitOutcome("crit-miss"), "crit-miss is not a hit outcome");

        assertEqual(combineStrikeOutcomes(["miss", "miss"]), "miss");
        assertEqual(combineStrikeOutcomes(["crit-miss", "crit-miss"]), "crit-miss");
        assertEqual(combineStrikeOutcomes(["crit-miss", "miss"]), "miss");
        assertEqual(combineStrikeOutcomes(["miss", "hit"]), "hit");
        assertEqual(combineStrikeOutcomes(["hit", "blocked-crit"]), "blocked-crit");
        assertEqual(combineStrikeOutcomes(["miss", "crit-hit"]), "crit-hit");
        assertEqual(combineStrikeOutcomes(["crit-hit", "crit-hit"]), "crit-hit");

        assertEqual(doubleStrikeRollIndex(summarizeStrikes(["hit", "miss"])), 0);
        assertEqual(doubleStrikeRollIndex(summarizeStrikes(["crit-hit", "miss"])), 1);
        assertEqual(doubleStrikeRollIndex(summarizeStrikes(["hit", "hit"])), 2);
        assertEqual(doubleStrikeRollIndex(summarizeStrikes(["hit", "crit-hit"])), 3);
        assertEqual(doubleStrikeRollIndex(summarizeStrikes(["crit-hit", "crit-hit"])), 4);
        assertEqual(doubleStrikeRollIndex(summarizeStrikes(["blocked-crit", "blocked-crit"])), 2);
    }
);

// ===========================================================================
// TEST 2 – Double Strike attack roll makes 2 rolls & records per-strike outcomes.
// ===========================================================================
TestRegistry.register(
    CATEGORY,
    "Attack roll | Double Kick makes two Attack Rolls and records two strikes",
    async () => {
        if (!requireScene()) return;

        let attackerActor, defenderActor, attackerToken, defenderToken;
        let success = false;

        try {
            attackerActor = await createTestPokemon("rattata");
            defenderActor = await createTestPokemon("rattata");

            // Guarantee both strikes hit and crit.
            await addEffectWithRules(attackerActor, [
                { key: "FlatModifier", selectors: ["attack-roll"], value: 100, label: "Test Hit" },
                { key: "FlatModifier", selectors: ["crit-range"], value: 20, label: "Test Crit" },
            ], { name: "[TEST] Double Strike Guaranteed Crit" });
            attackerActor = game.actors.get(attackerActor.id);

            attackerToken = await placeToken(attackerActor, canvas.scene, { x: 100, y: 100 });
            defenderToken = await placeToken(defenderActor, canvas.scene, { x: 200, y: 100 });

            const doubleKick = await addDoubleKick(game.actors.get(attackerActor.id));
            assert(doubleKick.isDoubleStrike, "Double Kick must have isDoubleStrike === true");

            let capturedRolls = null;
            let capturedMsg = null;
            await withSkipDialog(async () => {
                const atk = await waitForCanvasToken(attackerToken);
                const def = await waitForCanvasToken(defenderToken);
                assertDefined(atk, "Attacker canvas token must be on canvas");
                assertDefined(def, "Defender canvas token must be on canvas");

                await doubleKick.roll({
                    token: atk,
                    targets: [def],
                    event: null,
                    callback: async (rolls, _targets, msg) => {
                        capturedRolls = rolls;
                        capturedMsg = msg;
                    },
                });
            });

            assertEqual(capturedRolls?.length, 2, "Double Strike attack must evaluate 2 rolls");
            assertEqual(capturedMsg?.rolls?.length, 2, "Attack chat message must contain 2 rolls");

            const targetEntry = capturedMsg?.flags?.ptu?.context?.targets?.[0];
            assertDefined(targetEntry, "Target entry must be present on attack message");
            assertEqual(targetEntry.strikes?.length, 2, "Target entry must record 2 strike outcomes");
            assertEqual(targetEntry.strikes[0], "crit-hit");
            assertEqual(targetEntry.strikes[1], "crit-hit");
            assertEqual(targetEntry.outcome, "crit-hit");

            success = true;
        } finally {
            if (success) {
                if (attackerToken) await removeToken(attackerToken).catch(() => {});
                if (defenderToken) await removeToken(defenderToken).catch(() => {});
                if (attackerActor) await deleteTestActor(attackerActor).catch(() => {});
                if (defenderActor) await deleteTestActor(defenderActor).catch(() => {});
            }
        }
    }
);

// ===========================================================================
// TEST 3 – Double Strike damage roll builds all 5 variants with correct DBs.
// ===========================================================================
TestRegistry.register(
    CATEGORY,
    "Damage roll | Double Kick builds 5 variants with doubled DB and non-doubled crit DB",
    async () => {
        if (!requireScene()) return;

        let attackerActor, defenderActor, attackerToken, defenderToken;
        let success = false;

        try {
            // Rattata (Normal) using Double Kick (Fighting, DB 3 = 1d6+5, no STAB)
            // Doubled DB = 6 (2d6+8). Non-doubled crit bonus = +1d6+5 per crit.
            attackerActor = await createTestPokemon("rattata");
            defenderActor = await createTestPokemon("rattata");

            attackerToken = await placeToken(attackerActor, canvas.scene, { x: 100, y: 200 });
            defenderToken = await placeToken(defenderActor, canvas.scene, { x: 200, y: 200 });

            const doubleKick = await addDoubleKick(game.actors.get(attackerActor.id));
            const atkStat = game.actors.get(attackerActor.id).system.stats.atk.total;

            let capturedRolls = null;
            let capturedMsg = null;
            await withSkipDialog(async () => {
                const atk = await waitForCanvasToken(attackerToken);
                const def = await waitForCanvasToken(defenderToken);

                await doubleKick.damage({
                    token: atk,
                    targets: [{
                        actor: def.actor,
                        token: def.document,
                        outcome: "crit-hit",
                        strikes: ["hit", "crit-hit"],
                    }],
                    event: null,
                    callback: async (rolls, _targets, msg) => {
                        capturedRolls = rolls;
                        capturedMsg = msg;
                    },
                });
            });

            assertEqual(capturedRolls?.length, 5, "Double Strike damage must produce 5 roll variants");
            assertEqual(capturedMsg?.flags?.ptu?.context?.doubleStrike, true);

            // Verify formulas (DB 3 = 1d6+5, DB 6 = 2d6+8)
            assertEqual(capturedRolls[0].formula, `1d6 + ${atkStat + 5}`);
            assertEqual(capturedRolls[1].formula, `1d6 + 1d6 + ${atkStat + 10}`);
            assertEqual(capturedRolls[2].formula, `2d6 + ${atkStat + 8}`);
            assertEqual(capturedRolls[3].formula, `2d6 + 1d6 + ${atkStat + 13}`);
            assertEqual(capturedRolls[4].formula, `2d6 + 2d6 + ${atkStat + 18}`);

            // Verify only the matching variant (2 hits, 1 crit -> index 3) is shown by default
            assertEqual(capturedRolls[0].options.doubleStrike.show, false);
            assertEqual(capturedRolls[1].options.doubleStrike.show, false);
            assertEqual(capturedRolls[2].options.doubleStrike.show, false);
            assertEqual(capturedRolls[3].options.doubleStrike.show, true);
            assertEqual(capturedRolls[4].options.doubleStrike.show, false);

            // Verify critImmuneTotal falls back to the 2-hit non-crit total
            assertEqual(capturedRolls[3].critImmuneTotal, capturedRolls[2].total);
            assertEqual(capturedRolls[4].critImmuneTotal, capturedRolls[2].total);
            assertEqual(capturedRolls[1].critImmuneTotal, capturedRolls[0].total);

            success = true;
        } finally {
            if (success) {
                if (attackerToken) await removeToken(attackerToken).catch(() => {});
                if (defenderToken) await removeToken(defenderToken).catch(() => {});
                if (attackerActor) await deleteTestActor(attackerActor).catch(() => {});
                if (defenderActor) await deleteTestActor(defenderActor).catch(() => {});
            }
        }
    }
);
