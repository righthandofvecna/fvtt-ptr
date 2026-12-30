/**
 * Apply a standardized rule-element value operation (`add`, `subtract`, `remove`,
 * `multiply`, `downgrade`, `upgrade`, `override`) to a current value.
 *
 * Shared by AELikeRuleElement, InstantChangeRuleElement, GrantItemRuleElement, and ApplyEffectRuleElement.
 *
 * @param {*} current
 * @param {*} change
 * @param {string} mode
 * @param {object} [options]
 * @param {(s: string) => string} [options.resolveString] Optional resolver for string values inside override objects
 * @returns {{ ok: true, value: *, arrayAction?: "push"|"remove" } | { ok: false, reason: "path"|"value"|"mode" }}
 */
function applyValueOperation(current, change, mode, { resolveString } = {}) {
  const isNumericString = (v) => typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v));
  const isNumericTarget = typeof current === "number" || current === undefined || current === null;

  let coerced = change;
  if (["add", "subtract", "multiply", "downgrade", "upgrade"].includes(mode) && isNumericString(coerced)) {
    coerced = Number(coerced);
  } else if (mode === "remove" && isNumericTarget && isNumericString(coerced)) {
    coerced = Number(coerced);
  }

  switch (mode) {
    case "multiply": {
      if (!(typeof coerced === "number" && isNumericTarget)) {
        return { ok: false, reason: "path" };
      }
      return { ok: true, value: Math.trunc((current ?? 0) * coerced) };
    }
    case "add": {
      if (Array.isArray(current)) {
        if (current.every((e) => typeof e === typeof coerced)) {
          return { ok: true, value: coerced, arrayAction: "push" };
        }
        return { ok: false, reason: "value" };
      }
      if (typeof coerced === "number" && isNumericTarget) {
        return { ok: true, value: (current ?? 0) + coerced };
      }
      return { ok: false, reason: "value" };
    }
    case "subtract":
    case "remove": {
      if (Array.isArray(current)) {
        if (current.every((e) => typeof e === typeof coerced)) {
          return { ok: true, value: coerced, arrayAction: "remove" };
        }
        return { ok: false, reason: "value" };
      }
      if (typeof coerced === "number" && isNumericTarget) {
        return { ok: true, value: (current ?? 0) - coerced };
      }
      return { ok: false, reason: "value" };
    }
    case "downgrade": {
      if (!(typeof coerced === "number" && isNumericTarget)) {
        return { ok: false, reason: "path" };
      }
      return { ok: true, value: Math.min(current ?? 0, coerced) };
    }
    case "upgrade": {
      if (!(typeof coerced === "number" && isNumericTarget)) {
        return { ok: false, reason: "path" };
      }
      return { ok: true, value: Math.max(current ?? 0, coerced) };
    }
    case "override": {
      if (typeof coerced === "object" && coerced !== null) {
        const cloned = foundry.utils.deepClone(coerced);
        if (resolveString) {
          for (const [key, val] of Object.entries(cloned)) {
            if (typeof val === "string") cloned[key] = resolveString(val);
          }
        }
        return { ok: true, value: cloned };
      }
      return { ok: true, value: coerced };
    }
    default:
      return { ok: false, reason: "mode" };
  }
}

/**
 * Synchronously dispatch a lifecycle hook across active (non-ignored) rule elements,
 * isolating errors per rule so one failing rule cannot abort remaining rules.
 *
 * @param {RuleElementPTU[]} rules
 * @param {string} hookName
 * @param {...*} args
 */
function dispatchRuleHook(rules, hookName, ...args) {
  for (const rule of rules ?? []) {
    if (rule.ignored) continue;
    try {
      rule[hookName]?.(...args);
    } catch (error) {
      console.error(`PTU | Failed to execute ${hookName} on rule element ${rule.key} (${rule.item?.name}):`, error);
    }
  }
}

/**
 * Asynchronously dispatch a lifecycle hook across active (non-ignored) rule elements,
 * isolating errors per rule so one failing rule cannot abort remaining rules.
 *
 * @param {RuleElementPTU[]} rules
 * @param {string} hookName
 * @param {...*} args
 */
async function dispatchRuleHookAsync(rules, hookName, ...args) {
  for (const rule of rules ?? []) {
    if (rule.ignored) continue;
    try {
      await rule[hookName]?.(...args);
    } catch (error) {
      console.error(`PTU | Failed to execute ${hookName} on rule element ${rule.key} (${rule.item?.name}):`, error);
    }
  }
}

/**
 * Extract, deduplicate, and dispatch Reminder chat messages for a given trigger context.
 *
 * @param {object} params - Same parameters as `extractReminders`.
 */
async function dispatchReminders(params) {
  try {
    const reminders = (await extractReminders(params)).filter(Boolean);
    const seenIds = new Set();
    const seenTemplates = new Set();
    for (const { template, content, speaker, whisper, flags } of reminders) {
      const reminderId = flags?.ptu?.reminder?.id;
      if (reminderId && seenIds.has(reminderId)) continue;
      if (template && seenTemplates.has(template)) continue;
      if (reminderId) seenIds.add(reminderId);
      if (template) seenTemplates.add(template);
      await ChatMessage.create({ content, speaker, whisper, flags });
    }
  } catch (err) {
    console.error("PTU | Failed to dispatch reminder messages:", err);
  }
}

function extractModifiers(synthetics, selectors, options = {}) {
  const { modifierAdjustments, statisticsModifiers } = synthetics;
  const modifiers = Array.from(new Set(selectors))
    .flatMap((s) => statisticsModifiers[s] ?? [])
    .flatMap((d) => d(options) ?? []);
  for (const modifier of modifiers) {
    modifier.adjustments = extractModifierAdjustments(modifierAdjustments, selectors, modifier.slug);
  }

  return modifiers;
}

function extractModifierAdjustments(
  adjustmentsRecord,
  selectors,
  slug
) {
  const adjustments = Array.from(new Set(selectors.flatMap((s) => adjustmentsRecord[s] ?? [])));
  return adjustments.filter((a) => [slug, null].includes(a.slug));
}

function extractNotes(rollNotes, selectors) {
  return selectors.flatMap(s => (rollNotes[s] ?? []).map(n => n.clone()));
}

function extractDamageDice(deferredDice, selectors, options = {}) {
  return selectors
    .flatMap(s => deferredDice[s] ?? [])
    .flatMap(d => d(options) ?? []);
}

async function extractHealOnDamageDealt({ origin, item, domains, options, damageTotal }) {
  if (!origin) return [];

  const fullOptions = [...options, ...origin.getSelfRollOptions("origin")];
  const resolvables = item?.type === "move" ? { move: item } : {};

  // Deduplicate across domains so a construct registered under multiple
  // selectors (e.g. "damage-dealt" AND "{id}-damage-dealt") only fires once.
  const seen = new Set();
  const constructs = domains.flatMap(s =>
    Object.entries(origin.synthetics.healOnDamageDealt?.[s] ?? {})
      .filter(([id]) => !seen.has(id) && seen.add(id))
      .map(([, fn]) => fn)
  );

  return (
    await Promise.all(constructs.map(d => d({ test: fullOptions, resolvables, damageTotal })))
  ).flatMap(e => e ?? []);
}

async function extractEphemeralEffects({ affects, origin, target, item, domains, options, activity = null }) {
  if (!(origin && target)) return [];

  const affectsInverse = affects === "target" ? "origin" : "target";
  const [effectsFrom, effectsTo] = affects === "target" ? [origin, target] : [target, origin];
  const fullOptions = [...options, ...effectsTo.getSelfRollOptions(affects), ...(item?.getRollOptionsWithTarget?.(target, domains, activity) ?? [])];
  const resolvables = item?.type == "move" ? { move: item } : {};
  const ee = [];
  ee.push(...domains.flatMap(s => effectsFrom.synthetics.ephemeralEffects[s]?.[affects] ?? []));
  ee.push(...domains.flatMap(s => effectsTo.synthetics.ephemeralEffects[`${s}-received`]?.[affectsInverse] ?? []));
  return (
    await Promise.all(
      ee.map(d => d({ test: fullOptions, resolvables }))
    )
  ).flatMap(e => e ?? [])
}

async function extractApplyEffects({ affects, origin, target, item, domains, options, roll, activity = null }) {
  if (!(origin && target)) return [];

  const [effectsFrom, effectsTo] = affects === "target" ? [origin, target] : [target, origin];
  const fullOptions = [...options, ...effectsTo.getSelfRollOptions(affects), ...(item?.getRollOptionsWithTarget?.(target, domains, activity) ?? [])];
  const resolvables = item?.type == "move" ? { move: item } : {};
  return (
    await Promise.all(
      domains
        .flatMap(s => effectsFrom.synthetics.applyEffects[s]?.[affects] ?? [])
        .map(d => d({ test: fullOptions, resolvables, roll }))
    )
  ).flatMap(e => e ?? [])
}

async function extractReminders({ affects, origin, target, item, domains, options, roll, activity = null }) {
  const [_effectsFrom, effectsTo] = affects === "target" ? [origin, target] : [target, origin];
  if (!effectsTo) return [];
  const fullOptions = [...options, ...effectsTo.getSelfRollOptions(affects), ...(item?.getRollOptionsWithTarget?.(target, domains, activity) ?? [])];
  const resolvables = item?.type == "move" ? { move: item } : {};

  // Deduplicate constructs by reminderId before calling them so a Reminder RE
  // registered under multiple selectors only fires once.
  const seen = new Set();
  const uniqueConstructs = domains
    .flatMap(s => Object.entries(effectsTo.synthetics.reminders?.[s]?.[affects] ?? {}))
    .filter(([id]) => !seen.has(id) && seen.add(id))
    .map(([, fn]) => fn);

  return (
    await Promise.all(uniqueConstructs.map(d => d({ test: fullOptions, resolvables, roll })))
  ).flatMap(e => e ?? [])
}

function extractRollSubstitutions(substitutions, domains, rollOptions) {
  return domains
    .flatMap((d) => foundry.utils.deepClone(substitutions?.[d] ?? []))
    .filter((s) => s.predicate?.test(rollOptions) ?? true);
}

async function processPreUpdateActorHooks(changed, { pack }) {
  const actorId = String(changed._id);
  const actor = pack ? await game.packs.get(pack)?.getDocument(actorId) : game.actors.get(actorId);
  if (!(actor instanceof CONFIG.PTU.Actor.documentClass)) return;

  if (!game.settings.get("ptu", "development.allowUnlinkedTokens") && actor.prototypeToken.actorLink !== true && !(foundry.utils.getProperty(actor || {}, "flags.item-piles.data.enabled") || foundry.utils.getProperty(foundry.utils.flattenObject(changed), "flags.item-piles.data.enabled"))) {
    changed.prototypeToken ??= {};
    changed.prototypeToken.actorLink = true;
  }

  // Run preUpdateActor rule element callbacks
  const rules = actor.rules.filter((r) => !!r.preUpdateActor);
  if (rules.length === 0) return;

  actor.flags.ptu.rollOptions = actor.clone(changed, { keepId: true }).flags.ptu.rollOptions;
  const createDeletes = (
    await Promise.all(
      rules.map(
        (r) =>
          actor.items.has(r.item.id) ? r.preUpdateActor() : { create: [], delete: [] })
    )
  ).reduce(
    (combined, cd) => ({
      create: [...combined.create, ...cd.create],
      delete: Array.from(new Set([...combined.delete, ...cd.delete])),
    }),
    { create: [], delete: [] }
  );
  createDeletes.delete = createDeletes.delete.filter((id) => actor.items.has(id));

  await actor.createEmbeddedDocuments("Item", createDeletes.create, { keepId: true, render: false });
  await actor.deleteEmbeddedDocuments("Item", createDeletes.delete, { render: false });
}

/**
 * Extract apply-effects with weather-targeting affects ("allies", "enemies", "all")
 * from the origin actor's synthetics.
 *
 * Returns an array of `{ effectData, affects }` objects, one per resolved effect.
 *
 * @param {object} params
 * @param {PTUActor} params.origin
 * @param {PTUItem|null} params.item
 * @param {string[]} params.domains
 * @param {string[]} params.options
 * @param {number} [params.roll]
 * @returns {Promise<Array<{effectData: object, affects: "allies"|"enemies"|"all"}>>}
 */
async function extractWeatherBoundEffects({ origin, item, domains, options, roll }) {
  if (!origin) return [];

  const fullOptions = [...options, ...origin.getSelfRollOptions("origin"), ...(item?.getRollOptionsWithTarget?.(origin, domains) ?? [])];
  const resolvables = item?.type === "move" ? { move: item } : {};

  const results = [];
  for (const affects of ["allies", "enemies", "all"]) {
    const constructs = domains.flatMap(s => origin.synthetics.applyEffects[s]?.[affects] ?? []);
    const resolved = (await Promise.all(constructs.map(d => d({ test: fullOptions, resolvables, roll })))).filter(Boolean);
    for (const effectData of resolved) {
      results.push({ effectData, affects });
    }
  }
  return results;
}

/**
 * Apply structured rule-element modifications to a plain item source object in-place.
 *
 * @param {object} itemSource
 * @param {Array<{ key: string, operation?: string, value: string }>} modifications
 * @param {object} [options]
 * @param {(s: string) => string} [options.resolveString]
 */
function applyItemModifications(itemSource, modifications, { resolveString } = {}) {
  for (const mod of modifications) {
    const key = resolveString ? resolveString(mod.key) : mod.key;
    if (!key) continue;

    let value = mod.value;
    try { value = JSON.parse(value); } catch { /* not JSON, keep as string */ }

    const current = foundry.utils.getProperty(itemSource, key);
    const result = applyValueOperation(current, value, mod.operation ?? "override", {
      resolveString,
    });
    if (!result.ok) continue;

    if (result.arrayAction === "push" && Array.isArray(current)) {
      if (!current.includes(result.value)) current.push(result.value);
    } else if (result.arrayAction === "remove" && Array.isArray(current)) {
      const idx = current.indexOf(result.value);
      if (idx !== -1) current.splice(idx, 1);
    } else {
      foundry.utils.setProperty(itemSource, key, result.value);
    }
  }
}

function dedupeEffects(effects) {
  return Object.values(
    effects.reduce((acc, e) => {
      if (!e) return acc;
      const key = e?.system?.slug ?? e?.flags?.core?.sourceId ?? e?.name;
      if (key && !acc[key]) acc[key] = e;
      return acc;
    }, {})
  );
}

export {
  applyItemModifications,
  applyValueOperation,
  dedupeEffects,
  dispatchRuleHook,
  dispatchRuleHookAsync,
  dispatchReminders,
  extractEphemeralEffects,
  extractApplyEffects,
  extractReminders,
  extractHealOnDamageDealt,
  extractDamageDice,
  extractNotes,
  extractModifierAdjustments,
  extractRollSubstitutions,
  extractModifiers,
  extractWeatherBoundEffects,
  processPreUpdateActorHooks,
};
