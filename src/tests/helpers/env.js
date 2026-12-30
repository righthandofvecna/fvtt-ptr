import { staticID } from "../../module/data/fields.js";
import { skipTest } from "../runner.js";
import { deleteTestActor } from "./actors.js";
import { removeToken, waitForCanvasToken } from "./tokens.js";

export async function safeDelete(fn) {
  try {
    await fn();
  } catch {
    // teardown best-effort
  }
}

export async function withSetting(key, value, fn) {
  const previous = game.settings.get("ptu", key);
  await game.settings.set("ptu", key, value);
  try {
    return await fn();
  } finally {
    await game.settings.set("ptu", key, previous);
  }
}

export async function withSkipDialog(fn) {
  return withSetting("skipRollDialog", true, fn);
}

export async function withUserFlag(key, value, fn) {
  const previous = game.user.getFlag("ptu", key);
  if (value === undefined) {
    await game.user.unsetFlag("ptu", key);
  } else {
    await game.user.setFlag("ptu", key, value);
  }
  try {
    return await fn();
  } finally {
    if (previous === undefined) {
      await game.user.unsetFlag("ptu", key);
    } else {
      await game.user.setFlag("ptu", key, previous);
    }
  }
}

export async function withFixedD20(value, fn) {
  const Die = foundry.dice.terms.Die;
  const originalRoll = Die.prototype.roll;
  Die.prototype.roll = function(options = {}) {
    if (this.faces === 20) {
      const result = { result: value, active: true };
      this.results.push(result);
      return result;
    }
    return originalRoll.call(this, options);
  };
  try {
    return await fn();
  } finally {
    Die.prototype.roll = originalRoll;
  }
}

export async function waitForCondition(predicate, { timeout = 2000, interval = 25, label = "condition" } = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = predicate();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, interval));
  }
  const finalResult = predicate();
  if (finalResult) return finalResult;
  const resolvedLabel = typeof label === "function" ? label() : label;
  throw new Error(`Timed out after ${timeout}ms waiting for ${resolvedLabel}`);
}

export async function deleteNewMessages(beforeIds) {
  for (const msg of game.messages.filter(m => !beforeIds.has(m.id))) {
    await safeDelete(() => game.messages.get(msg.id)?.delete());
  }
}

export async function createCombatWith(tokenDocs) {
  for (const t of tokenDocs) {
    await waitForCanvasToken(t);
  }
  const combat = await foundry.documents.Combat.create({ scene: canvas.scene.id });
  await combat.createEmbeddedDocuments("Combatant", tokenDocs.map(t => ({
    tokenId: t.id,
    actorId: t.actorId,
  })));
  return combat;
}

export async function cleanupCombat({ combat, tokens = [], actors = [] }) {
  if (combat) await safeDelete(() => combat.delete());
  for (const token of tokens) await safeDelete(() => removeToken(token));
  for (const actor of actors) await safeDelete(() => deleteTestActor(actor));
}

export function requireScene(label) {
  if (!canvas?.scene) {
    console.warn(`PTU Tests | Skipping ${label}; no active scene.`);
    return false;
  }
  return true;
}

export function assertScene(label) {
  if (!canvas?.scene) {
    skipTest(`No active scene (${label})`);
  }
}

export function makeActivity(id, overrides = {}) {
  return {
    _id: staticID(id),
    type: "utility",
    name: id,
    slug: id,
    sort: 0,
    ...overrides,
  };
}

export function makeEffectData(name, extra = {}) {
  return {
    name,
    type: "effect",
    system: {
      duration: { unit: "unlimited" },
      rules: [],
      enabled: true,
      ...extra,
    },
  };
}
