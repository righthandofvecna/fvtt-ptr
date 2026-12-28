import { sluggify } from "../../../util/misc.js";

const STAT_ORDER = [
  { key: "hp", label: "HP" },
  { key: "atk", label: "ATK" },
  { key: "def", label: "DEF" },
  { key: "spd", label: "SPD" },
  { key: "spdef", label: "SP.DEF" },
  { key: "spatk", label: "SP.ATK" },
];

const LONG_TO_SHORT_STAT = {
  HP: "hp",
  Attack: "atk",
  Defense: "def",
  "Special Attack": "spatk",
  "Special Defense": "spdef",
  Speed: "spd",
};

const STAGE_LABELS = {
  atk: "ATK",
  def: "DEF",
  spatk: "SP.ATK",
  spdef: "SP.DEF",
  spd: "SPD",
  acc: "ACC",
  eva: "EVA",
};

export function formatOriginTooltip(origins) {
  if (!origins) return "";
  const list = Array.isArray(origins) ? origins : [origins];
  const lines = list
    .map((entry) => {
      if (typeof entry === "string") return entry;
      if (entry?.label) return `${entry.label}: ${entry.value ?? entry.mod ?? ""}`;
      return "";
    })
    .filter(Boolean);
  return lines.join("<br>");
}

export function getNatureEffect(actor, statKey) {
  const natureName = actor.system?.nature?.value;
  const pair = natureName ? CONFIG.PTU.data.natureData?.[natureName] : null;
  if (!pair || pair[0] === pair[1]) return null;
  if (LONG_TO_SHORT_STAT[pair[0]] === statKey) return "up";
  if (LONG_TO_SHORT_STAT[pair[1]] === statKey) return "down";
  return null;
}

export function buildStatChartData(actor) {
  const stats = actor.system?.stats ?? {};
  const axes = [];
  const baseValues = [];
  const allocatedValues = [];
  const totalValues = [];

  for (const { key, label } of STAT_ORDER) {
    const stat = stats[key] ?? {};
    const base = Number(stat.value ?? 0);
    const levelUp = Number(stat.levelUp ?? 0);
    const mod = Number(stat.mod?.value ?? 0) + Number(stat.mod?.mod ?? 0);
    const stage = Number(stat.stage?.total ?? 0);
    const total = Number(stat.total ?? 0);
    const allocated = Number(stat.preStageTotal ?? (base + levelUp + mod));
    const nature = actor.type === "pokemon" ? getNatureEffect(actor, key) : null;

    const parts = [`Base: ${base}`, `Level Up: ${levelUp}`];
    if (mod) parts.push(`Mod: ${mod >= 0 ? `+${mod}` : mod}`);
    if (key !== "hp" && stage) parts.push(`Stage: ${stage >= 0 ? `+${stage}` : stage}`);
    parts.push(`Allocated: ${allocated}`, `Total: ${total}`);

    axes.push({ key, label, value: total, tooltip: parts.join(" | "), nature });
    baseValues.push(base);
    allocatedValues.push(allocated);
    totalValues.push(total);
  }

  return JSON.stringify({
    ariaLabel: `${actor.name} Stats`,
    axes,
    datasets: [
      { id: "base", label: game.i18n.localize("PTU.ActorSheetV2.ChartBase"), values: baseValues, role: "base" },
      { id: "allocated", label: game.i18n.localize("PTU.ActorSheetV2.ChartAllocated"), values: allocatedValues, role: "allocated" },
      { id: "total", label: game.i18n.localize("PTU.ActorSheetV2.ChartTotal"), values: totalValues, role: "total" },
    ],
  });
}

export function buildTypePills(types) {
  return (types ?? [])
    .filter(Boolean)
    .map((raw) => {
      const name = raw === "null" ? "Untyped" : String(raw);
      const slug = sluggify(name);
      const entry = CONFIG.PTU.data.typeEffectiveness?.[name] ?? CONFIG.PTU.data.typeEffectiveness?.Untyped;
      return {
        name,
        slug,
        icon: entry?.images?.icon ?? "",
      };
    });
}

export function buildEffectiveness(actor) {
  const iwr = actor.iwr;
  const result = { weaknesses: [], resistances: [], immunities: [] };
  if (!iwr?.all) return result;

  for (const [type, value] of Object.entries(iwr.all)) {
    const cap = type.capitalize();
    const slug = sluggify(cap);
    const entry = CONFIG.PTU.data.typeEffectiveness?.[cap] ?? CONFIG.PTU.data.typeEffectiveness?.Untyped;
    const real = iwr.getRealValue(type);
    const formatted = real === 0.25 ? "¼" : real === 0.5 ? "½" : String(real);
    const pill = {
      name: cap,
      slug,
      icon: entry?.images?.icon ?? "",
      multiplier: formatted,
    };
    if (value === 0) result.immunities.push(pill);
    else if (value > 1) result.weaknesses.push(pill);
    else if (value < 1) result.resistances.push(pill);
  }
  return result;
}

export function buildActiveStages(actor) {
  const stats = actor.system?.stats ?? {};
  const stages = [];
  for (const [key, stat] of Object.entries(stats)) {
    if (key === "hp") continue;
    const total = Number(stat?.stage?.total ?? 0);
    if (!total) continue;
    stages.push({
      key,
      label: STAGE_LABELS[key] ?? key.toUpperCase(),
      value: total > 0 ? `+${total}` : String(total),
      numeric: total,
      direction: total > 0 ? "positive" : "negative",
    });
  }
  return stages.sort((a, b) => b.numeric - a.numeric);
}

export function buildClassGroups(feats) {
  const classFeats = feats.filter((f) => f.isClass);
  const nonClassFeats = feats.filter((f) => !f.isClass);

  const byKey = new Map();
  const sections = [];
  for (const classFeat of classFeats) {
    const key = sluggify(classFeat.name);
    const section = {
      key,
      name: classFeat.name,
      classFeat,
      features: [],
      isOrphan: false,
      isGeneral: false,
    };
    byKey.set(key, section);
    sections.push(section);
  }

  const orphanMap = new Map();
  const general = [];

  for (const feat of nonClassFeats) {
    const className = (feat.system?.class ?? "").trim();
    if (!className) {
      general.push(feat);
      continue;
    }
    const key = sluggify(className);
    if (byKey.has(key)) {
      byKey.get(key).features.push(feat);
      continue;
    }
    if (!orphanMap.has(key)) {
      const section = {
        key,
        name: className,
        classFeat: null,
        features: [],
        isOrphan: true,
        isGeneral: false,
      };
      orphanMap.set(key, section);
      sections.push(section);
    }
    orphanMap.get(key).features.push(feat);
  }

  if (general.length > 0 || sections.length === 0) {
    sections.push({
      key: "__general__",
      name: game.i18n.localize("PTU.ActorSheetV2.GeneralFeatures"),
      classFeat: null,
      features: general,
      isOrphan: false,
      isGeneral: true,
    });
  }

  return sections;
}

export function collectKeywords(items) {
  const map = new Map();
  for (const item of items) {
    for (const raw of item.system?.keywords ?? []) {
      const label = String(raw).trim();
      if (!label) continue;
      const slug = sluggify(label);
      if (!map.has(slug)) map.set(slug, label);
    }
  }
  return [...map.entries()]
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function collectMoveTypes(moves) {
  const set = new Set();
  for (const move of moves) {
    const t = String(move.system?.type ?? "").trim();
    if (t && t !== "Untyped") set.add(t);
  }
  return [...set]
    .sort((a, b) => a.localeCompare(b))
    .map((label) => ({ key: label.toLowerCase(), label }));
}

export function buildSpiritActions(actor, ownedSpiritActions) {
  const list = [...ownedSpiritActions];
  if (game.settings.get("ptu", "variant.spiritPlaytest")) {
    const cache = game.ptu?.spiritActionCache;
    if (cache?.length) {
      const ownedSlugs = new Set(list.map((sa) => sa.system?.slug).filter(Boolean));
      for (const sa of cache) {
        if (ownedSlugs.has(sa.system?.slug)) continue;
        const existing = actor._phantomItems.get(sa.id);
        if (existing) {
          list.push(existing);
        } else {
          const data = sa.toObject();
          foundry.utils.setProperty(data, "flags.ptu.phantom", true);
          foundry.utils.setProperty(data, "flags.ptu.sourceUuid", sa.uuid);
          const phantomItem = new Item.implementation(data, { parent: actor, temporary: true });
          list.push(phantomItem);
          actor._phantomItems.set(data._id, phantomItem);
        }
      }
    }
  }

  const sortFn = (a, b) => {
    const aPhantom = a.flags?.ptu?.phantom ? 1 : 0;
    const bPhantom = b.flags?.ptu?.phantom ? 1 : 0;
    if (aPhantom !== bPhantom) return aPhantom - bPhantom;
    const aCost = Number(a.system?.cost) || 0;
    const bCost = Number(b.system?.cost) || 0;
    if (aCost !== bCost) return aCost - bCost;
    return (a.name ?? "").localeCompare(b.name ?? "");
  };

  return {
    all: list,
    onTurn: list.filter((sa) => !sa.system?.frequency?.modifiers?.reaction && !sa.system?.actionCost?.extended).sort(sortFn),
    reaction: list.filter((sa) => sa.system?.frequency?.modifiers?.reaction).sort(sortFn),
    extended: list.filter((sa) => sa.system?.actionCost?.extended).sort(sortFn),
  };
}

export function buildSearchText(item) {
  const parts = [item.name];
  const sys = item.system ?? {};

  for (const field of [sys.type, sys.category, sys.class, sys.range, sys.trigger, sys.target, sys.contest?.type, sys.contest?.effect]) {
    if (field) parts.push(String(field));
  }

  if (Array.isArray(sys.keywords)) parts.push(...sys.keywords);
  if (Array.isArray(sys.tags)) parts.push(...sys.tags);

  const actionCost = sys.actionCost ?? {};
  for (const key of ["standard", "rapid", "shift", "free", "extended"]) {
    if (actionCost[key]) parts.push(key, `${key} action`);
  }
  if (sys.frequency?.modifiers?.reaction) parts.push("reaction");
  if (sys.frequency?.modifiers?.interrupt) parts.push("interrupt");
  if (sys.frequency?.modifiers?.priority) parts.push("priority");
  if (sys.frequency?.type) parts.push(sys.frequency.type);
  if (item.frequency) parts.push(item.frequency);
  if (item.grantedBy?.name) parts.push(item.grantedBy.name);

  for (const html of [sys.effect, sys.description, sys.shortEffect, sys.notes]) {
    if (!html) continue;
    parts.push(String(html).replace(/<[^>]+>/g, " "));
  }

  return parts.filter(Boolean).join(" ").toLocaleLowerCase(game.i18n.lang);
}

export function buildSearchIndex(listItems) {
  const index = {};
  for (const [listName, items] of Object.entries(listItems)) {
    const map = new Map();
    for (const item of items) {
      map.set(item.flags?.ptu?.phantom ? item.realId : item.id, buildSearchText(item));
    }
    index[listName] = map;
  }
  return index;
}

export function buildXpContext(actor) {
  const isPokemon = actor.type === "pokemon";
  const level = actor.system?.level ?? {};
  if (!isPokemon) {
    return {
      isPokemon: false,
      current: level.current ?? 1,
      minControl: level.minControlLevel ?? 1,
      maxControl: level.maxControlLevel ?? 1,
      useDexExp: Boolean(game.settings.get("ptu", "variant.useDexExp")),
      milestones: level.milestones ?? 0,
      dexexp: level.dexexp ?? 0,
      miscexp: level.miscexp ?? 0,
    };
  }

  const mode = game.settings.get("ptu", "variant.pokemonAdvancement");
  const curLevel = Number(level.current ?? 1);
  const exp = Number(level.exp ?? 0);
  const prevXp = Number(CONFIG.PTU.data.levelProgression?.[curLevel] ?? 0);
  const nextXp = Number(CONFIG.PTU.data.levelProgression?.[curLevel + 1] ?? Math.max(exp, prevXp + 1));
  const span = Math.max(1, nextXp - prevXp);
  const percent = Math.clamp(Math.round(((exp - prevXp) / span) * 100), 0, 100);

  return {
    isPokemon: true,
    mode,
    current: curLevel,
    softCap: level.softCap ?? curLevel,
    canLevelUp: mode === "level-tied" && Boolean(actor.trainer) && curLevel < Number(level.softCap ?? curLevel),
    exp,
    nextXp,
    pendingExp: Number(level.pendingExp ?? 0),
    milestones: Number(level.milestones ?? 0),
    percent,
  };
}
