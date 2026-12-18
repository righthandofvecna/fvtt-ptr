import { TestRegistry } from "./registry.js";
import { createTestPokemon, createTestPokemonNoSpecies, createTestTrainer, deleteTestActor } from "./helpers/actors.js";
import { addEffectWithRules, addItemWithRules } from "./helpers/items.js";
import { placeToken, waitForCanvasToken, removeToken } from "./helpers/tokens.js";
import { assert, assertEqual, assertDefined } from "./helpers/assert.js";
import { findItemInCompendium } from "../util/misc.js";

const CATEGORY = "item-use";

async function withSetting(key, value, fn) {
    const previous = game.settings.get("ptu", key);
    await game.settings.set("ptu", key, value);
    try {
        return await fn();
    } finally {
        await game.settings.set("ptu", key, previous);
    }
}

async function deleteMessages(messages) {
    for (const msg of messages) {
        if (!msg?.id) continue;
        try { await game.messages.get(msg.id)?.delete(); } catch { /* already deleted */ }
    }
}

async function addWish(actor) {
    const compendiumWish = await findItemInCompendium({ type: "move", name: "Wish" });
    if (compendiumWish) {
        const [item] = await actor.createEmbeddedDocuments("Item", [compendiumWish.toObject()]);
        return game.actors.get(actor.id).items.get(item.id);
    }
    return await addItemWithRules(actor, "move", [], {
        name: "Wish",
        extraSystem: {
            type: "Normal",
            category: "Status",
            damageBase: "--",
            ac: "--",
            range: "Range 15",
            frequency: { type: "daily", max: 2, custom: "Daily x2" },
        },
    });
}

TestRegistry.register(CATEGORY, "Non-rollable move (Wish) | use() consumes uses and triggers cooldown", async () => {
    let actor;
    const createdMessages = [];
    try {
        await withSetting("variant.usePP", false, async () => {
            actor = await createTestPokemonNoSpecies();
            let wish = await addWish(actor);

            assertEqual(wish.rollable, false, "Wish should not be rollable");
            assertEqual(wish.usable, true, "Owned Wish should be usable");
            assertEqual(wish.onCooldown, false, "Wish should not start on cooldown");

            const msg1 = await wish.use();
            if (msg1) createdMessages.push(msg1);

            actor = game.actors.get(actor.id);
            wish = actor.items.get(wish.id);
            assertEqual(wish.flags.ptu.used, 1, "First use() should increment flags.ptu.used to 1");
            const expectEotCooldown = Boolean(game.combat?.active && CONFIG.PTU.data.frequencies.daily?.eot);
            assertEqual(wish.onCooldown, expectEotCooldown,
                expectEotCooldown
                    ? "Daily move should be on EOT cooldown during active combat"
                    : "Daily x2 move should not be on cooldown after 1 use outside combat");
            assertEqual(msg1?.flags?.ptu?.context?.type, "usage", "use() should create a usage chat message");

            const msg2 = await wish.use();
            if (msg2) createdMessages.push(msg2);

            actor = game.actors.get(actor.id);
            wish = actor.items.get(wish.id);
            assertEqual(wish.flags.ptu.used, 2, "Second use() should increment flags.ptu.used to 2");
            // Clear EOT flag to confirm exhaustion alone keeps the move on cooldown
            if (wish.flags.ptu.eot) {
                await wish.update({ "flags.ptu.-=eot": null });
                wish = game.actors.get(actor.id).items.get(wish.id);
            }
            assertEqual(wish.onCooldown, true, "Daily x2 move should be on cooldown after 2 uses");
        });
    } finally {
        await deleteMessages(createdMessages);
        await deleteTestActor(actor);
    }
});

TestRegistry.register(CATEGORY, "Non-rollable move (Wish) | use() deducts PP under PP variant", async () => {
    let actor;
    const createdMessages = [];
    try {
        await withSetting("variant.usePP", true, async () => {
            actor = await createTestPokemonNoSpecies({ system: { pp: { value: 24, max: 24 } } });
            let wish = await addWish(actor);
            const expectedCost = wish.effectivePpCost;
            assert(expectedCost > 0, `Wish should have a positive PP cost, got ${expectedCost}`);

            const ppBefore = actor.system.pp.value;
            const msg = await wish.use();
            if (msg) createdMessages.push(msg);

            actor = game.actors.get(actor.id);
            wish = actor.items.get(wish.id);
            assertEqual(actor.system.pp.value, Math.max(0, ppBefore - expectedCost),
                `PP should drop from ${ppBefore} by ${expectedCost}`);
            assert(!wish.flags.ptu.used, "flags.ptu.used should not be incremented when PP variant is active");
        });
    } finally {
        await deleteMessages(createdMessages);
        await deleteTestActor(actor);
    }
});

TestRegistry.register(CATEGORY, "Non-rollable move | use() applies bind AP effect", async () => {
    let actor;
    const createdMessages = [];
    try {
        await withSetting("variant.usePP", false, async () => {
            actor = await createTestTrainer();
            await actor.update({ "system.ap.value": 5 });
            actor = game.actors.get(actor.id);

            const move = await addItemWithRules(actor, "move", [], {
                name: "[TEST] AP Bind Status Move",
                extraSystem: {
                    type: "Normal",
                    category: "Status",
                    damageBase: "--",
                    ac: "--",
                    frequency: { type: "scene", max: 1 },
                    ap: { cost: 2, type: "bind" },
                },
            });

            const msg = await move.use();
            if (msg) createdMessages.push(msg);
            await new Promise(resolve => setTimeout(resolve, 150));

            actor = game.actors.get(actor.id);
            const updatedMove = actor.items.get(move.id);
            assertEqual(updatedMove.flags.ptu.used, 1, "Move use should be consumed");

            const apEffect = actor.items.find(i => i.type === "effect" && i.name === `AP: ${move.name}`);
            assertDefined(apEffect, "use() on a non-rollable move with bind AP should create an AP effect");
        });
    } finally {
        await deleteMessages(createdMessages);
        await deleteTestActor(actor);
    }
});

TestRegistry.register(CATEGORY, "Static move | use() is a no-op and does not consume", async () => {
    let actor;
    try {
        actor = await createTestPokemonNoSpecies();
        const move = await addItemWithRules(actor, "move", [], {
            name: "[TEST] Static Move",
            extraSystem: {
                type: "Normal",
                category: "Status",
                damageBase: "--",
                ac: "--",
                frequency: { type: "static", max: 0 },
            },
        });

        assertEqual(move.usable, false, "Static move should not be usable");
        const result = await move.use();
        assertEqual(result, undefined, "Static move use() should return undefined");

        const updatedMove = game.actors.get(actor.id).items.get(move.id);
        assert(!updatedMove.flags.ptu.used, "Static move should not record uses");
    } finally {
        await deleteTestActor(actor);
    }
});

TestRegistry.register(CATEGORY, "Rollable limited move | use() consumes uses after attack roll", async () => {
    let actor;
    const beforeMsgIds = new Set(game.messages.map(m => m.id));
    try {
        await withSetting("variant.usePP", false, async () => {
            await withSetting("skipRollDialog", true, async () => {
                await withSetting("autoRollDamage", false, async () => {
                    actor = await createTestPokemon("rattata");
                    const move = await addItemWithRules(actor, "move", [], {
                        name: "[TEST] Scene Attack",
                        extraSystem: {
                            type: "Normal",
                            category: "Physical",
                            damageBase: "6",
                            ac: "2",
                            range: "Melee, 1 Target",
                            frequency: { type: "scene", max: 2 },
                        },
                    });

                    assertEqual(move.rollable, true, "Attack move should be rollable");
                    await move.use({ targets: [] });

                    const updatedMove = game.actors.get(actor.id).items.get(move.id);
                    assertEqual(updatedMove.flags.ptu.used, 1, "Rollable move use() should increment flags.ptu.used to 1");
                });
            });
        });
    } finally {
        const newMessages = game.messages.filter(m => !beforeMsgIds.has(m.id));
        await deleteMessages(newMessages);
        await deleteTestActor(actor);
    }
});

TestRegistry.register(CATEGORY, "Non-move limited item (Feat) | use() consumes uses and sends usage message", async () => {
    let actor;
    const createdMessages = [];
    try {
        await withSetting("variant.usePP", false, async () => {
            actor = await createTestTrainer();
            const feat = await addItemWithRules(actor, "feat", [], {
                name: "[TEST] Daily Feat",
                extraSystem: {
                    frequency: { type: "daily", max: 1 },
                },
            });

            assertEqual(feat.usable, true, "Owned daily feat should be usable");
            const msg = await feat.use();
            if (msg) createdMessages.push(msg);

            const updatedFeat = game.actors.get(actor.id).items.get(feat.id);
            assertEqual(updatedFeat.flags.ptu.used, 1, "Feat use() should increment flags.ptu.used to 1");
            assertEqual(updatedFeat.onCooldown, true, "Daily x1 feat should be on cooldown after 1 use");
            assertEqual(msg?.flags?.ptu?.context?.type, "usage", "Feat use() should create a usage message");
        });
    } finally {
        await deleteMessages(createdMessages);
        await deleteTestActor(actor);
    }
});

TestRegistry.register(CATEGORY, "Item without frequency | use() does not throw and spirit action deducts spirit", async () => {
    let actor;
    const createdMessages = [];
    try {
        await withSetting("variant.usePP", false, async () => {
            actor = await createTestPokemonNoSpecies({ system: { spirit: { value: 5, max: 5 } } });

            const plainItem = await addItemWithRules(actor, "item", [], {
                name: "[TEST] Frequency-less Item",
            });
            const itemMsg = await plainItem.use();
            if (itemMsg) createdMessages.push(itemMsg);
            assertEqual(itemMsg?.flags?.ptu?.context?.type, "usage",
                "Item without frequency should send a usage message without throwing");

            const spiritAction = await addItemWithRules(actor, "spiritaction", [], {
                name: "[TEST] Spirit Action",
                extraSystem: { cost: 2 },
            });
            const spiritMsg = await spiritAction.use();
            if (spiritMsg) createdMessages.push(spiritMsg);

            actor = game.actors.get(actor.id);
            assertEqual(actor.system.spirit.value, 3, "Spirit action use() should deduct spirit cost (5 -> 3)");
            assertEqual(spiritMsg?.flags?.ptu?.context?.type, "usage",
                "Spirit action use() should create a usage message");
        });
    } finally {
        await deleteMessages(createdMessages);
        await deleteTestActor(actor);
    }
});

TestRegistry.register(CATEGORY, "Disabled condition | isUsageProhibited() checks slug safely on non-move items", async () => {
    let actor;
    try {
        actor = await createTestTrainer();
        const blockedFeat = await addItemWithRules(actor, "feat", [], {
            name: "[TEST] Disabled Feat",
            extraSystem: { frequency: { type: "daily", max: 1 } },
        });
        const otherFeat = await addItemWithRules(actor, "feat", [], {
            name: "[TEST] Enabled Feat",
            extraSystem: { frequency: { type: "daily", max: 1 } },
        });

        await addEffectWithRules(actor, [
            { key: "RollOption", domain: "all", option: "condition:disabled" },
            { key: "RollOption", domain: "all", option: `condition:disabled:${blockedFeat.slug}` },
        ], { name: "[TEST] Disable Specific Feat" });

        actor = game.actors.get(actor.id);
        const refreshedBlocked = actor.items.get(blockedFeat.id);
        const refreshedOther = actor.items.get(otherFeat.id);

        assertEqual(refreshedBlocked.isUsageProhibited({ notify: false }), true,
            "Disabled item should be prohibited from use");
        assertEqual(refreshedOther.isUsageProhibited({ notify: false }), false,
            "Unrelated item should not be prohibited and should not throw");

        await refreshedBlocked.use();
        const afterBlocked = game.actors.get(actor.id).items.get(blockedFeat.id);
        assert(!afterBlocked.flags.ptu.used, "Prohibited item use() should not consume uses");
    } finally {
        await deleteTestActor(actor);
    }
});

TestRegistry.register(CATEGORY, "Token Panel | usageDisplay decrements after Wish use()", async () => {
    if (!canvas?.scene) {
        console.warn("PTU Tests | Skipping Token Panel Wish test; no active scene.");
        return;
    }

    let actor, tokenDoc;
    const createdMessages = [];
    const previousShowTokenPanel = game.user.settings.showTokenPanel;
    try {
        await withSetting("variant.usePP", false, async () => {
            actor = await createTestPokemonNoSpecies();
            const wish = await addWish(actor);
            actor = game.actors.get(actor.id);

            tokenDoc = await placeToken(actor, canvas.scene, { x: 600, y: 600 });
            const canvasToken = await waitForCanvasToken(tokenDoc);
            assertDefined(canvasToken, "Canvas token must exist");
            canvasToken.control({ releaseOthers: true });

            if (!game.user.settings.showTokenPanel) {
                await game.user.setFlag("ptu", "settings.showTokenPanel", true);
            }

            const dataBefore = await game.ptu.tokenPanel.getData();
            const wishBefore = dataBefore.attacks.find(a => a.id === wish.id);
            assertDefined(wishBefore, "Wish should appear in Token Panel attacks");
            assertEqual(wishBefore.usageDisplay?.remaining, 2, "Wish should start with 2 remaining uses");

            const msg = await wish.use();
            if (msg) createdMessages.push(msg);

            const dataAfter = await game.ptu.tokenPanel.getData();
            const wishAfter = dataAfter.attacks.find(a => a.id === wish.id);
            assertDefined(wishAfter, "Wish should still appear in Token Panel attacks after use");
            assertEqual(wishAfter.usageDisplay?.remaining, 1, "Wish should show 1 remaining use after use()");

            canvasToken.release();
        });
    } finally {
        await deleteMessages(createdMessages);
        if (!previousShowTokenPanel) {
            await game.user.setFlag("ptu", "settings.showTokenPanel", false);
        }
        await removeToken(tokenDoc);
        await deleteTestActor(actor);
    }
});
