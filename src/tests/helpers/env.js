import { staticID } from "../../module/data/fields.js";
import { deleteTestActor } from "./actors.js";
import { removeToken } from "./tokens.js";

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

export async function deleteNewMessages(beforeIds) {
  for (const msg of game.messages.filter(m => !beforeIds.has(m.id))) {
    await safeDelete(() => game.messages.get(msg.id)?.delete());
  }
}

export async function createCombatWith(tokenDocs) {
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
