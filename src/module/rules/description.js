const STAT_LABELS = {
  hp: "HP",
  atk: "ATK",
  def: "DEF",
  spatk: "Sp. Atk",
  spdef: "Sp. Def",
  spd: "SPD",
};

const SKILL_LABELS = {
  acrobatics: "Acrobatics",
  athletics: "Athletics",
  charm: "Charm",
  combat: "Combat",
  command: "Command",
  focus: "Focus",
  generalEd: "General Ed",
  guile: "Guile",
  intimidate: "Intimidate",
  intuition: "Intuition",
  medicineEd: "Medicine Ed",
  occultEd: "Occult Ed",
  perception: "Perception",
  pokemonEd: "Pokémon Ed",
  stealth: "Stealth",
  survival: "Survival",
  techEd: "Tech Ed",
};

const EXACT_PATHS = {
  "system.health.value": "HP",
  "system.health.max": "Max HP",
  "system.health.tick": "HP Tick",
  "system.tempHp.value": "Temp HP",
  "system.tempHp.max": "Max Temp HP",
  "system.spirit.value": "Spirit",
  "system.spirit.max": "Max Spirit",
  "system.ap.value": "AP",
  "system.ap.max": "Max AP",
  "system.modifiers.acBonus.mod": "AC Bonus",
  "system.modifiers.initiative.mod": "Initiative",
  "system.modifiers.critRange.mod": "Crit Range",
  "system.modifiers.effectRange.mod": "Effect Range",
  "system.modifiers.resistanceSteps.mod": "Resistance Steps",
  "system.modifiers.saveChecks.mod": "Save Checks",
  "system.modifiers.skillBonus.mod": "Skill Bonus",
  "system.modifiers.edgePoints.mod": "Edge Points",
  "system.modifiers.featPoints.mod": "Feat Points",
  "system.modifiers.statPoints.mod": "Stat Points",
  "system.modifiers.movePool.mod": "Move Pool",
  "system.modifiers.hardened": "Hardened",
  "system.modifiers.tp": "Tutor Points",
  "system.modifiers.physical.speed.mod": "Physical Speed",
  "system.modifiers.special.speed.mod": "Special Speed",
  "system.modifiers.evasion.physical.mod": "Physical Evasion",
  "system.modifiers.evasion.special.mod": "Special Evasion",
  "system.modifiers.evasion.speed.mod": "Speed Evasion",
  "system.modifiers.damageReduction.physical.mod": "Physical DR",
  "system.modifiers.damageReduction.physical.value": "Physical DR",
  "system.modifiers.damageReduction.special.mod": "Special DR",
  "system.modifiers.damageReduction.special.value": "Special DR",
  "system.modifiers.damageBonus.physical.mod": "Physical Damage Bonus",
  "system.modifiers.damageBonus.special.mod": "Special Damage Bonus",
};

const EXACT_SELECTORS = {
  "damage-roll": "Damage",
  "damage-base": "Damage Base",
  "damage-dice": "Damage Dice",
  "attack-roll": "Attack",
  "crit-range": "Crit Range",
  "capture-roll": "Capture",
  "capture-dc": "Capture DC",
  "initiative": "Initiative",
  "save-check": "Save Check",
  "skill-check": "Skill Check",
  "damage-received": "damage received",
  "damage-dealt": "damage dealt",
  "apply-effects": "use",
  "apply-effects-received": "effect received",
  "attack-roll-received": "attack received",
  "combat-start": "combat start",
  "faint": "faint",
};

const AFFECTS_LABELS = {
  target: "to target",
  origin: "to self",
  allies: "to allies (weather)",
  enemies: "to enemies (weather)",
  all: "to everyone (weather)",
};

const RECEIVED_AFFECTS_LABELS = {
  target: "to self",
  origin: "to attacker",
};

const TRIGGER_LABELS = {
  onCreate: "on create",
  onDelete: "on remove",
  onTurnStart: "turn start",
  onTurnEnd: "turn end",
  onCombatStart: "combat start",
  onCombatEnd: "combat end",
  onRoundStart: "round start",
  onRoundEnd: "round end",
  onRoll: "on roll",
};

const SELECTION_TOKEN = /^\{item\|flags\.ptu\.rulesSelections\.[^}]+\}$/;

function titleCase(str) {
  return String(str)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

export function formatActorPath(path) {
  if (typeof path !== "string" || !path) return "";
  if (EXACT_PATHS[path]) return EXACT_PATHS[path];
  if (SELECTION_TOKEN.test(path)) return "Selected Choice";

  let match = path.match(/^system\.modifiers\.baseStats\.(\{[^}]+\}|[^.]+)\.mod$/);
  if (match) {
    const stat = match[1];
    const label = SELECTION_TOKEN.test(stat) ? "Chosen" : (STAT_LABELS[stat] ?? titleCase(stat));
    return `${label} Base Stat`;
  }

  match = path.match(/^system\.stats\.(\{[^}]+\}|[^.]+)\.stages?\.(mod|value)$/);
  if (match) {
    const stat = match[1];
    const label = SELECTION_TOKEN.test(stat) ? "Chosen" : (STAT_LABELS[stat] ?? titleCase(stat));
    return `${label} Stage`;
  }

  match = path.match(/^system\.stats\.(\{[^}]+\}|[^.]+)\.mod(?:\.mod)?$/);
  if (match) {
    const stat = match[1];
    const label = SELECTION_TOKEN.test(stat) ? "Chosen" : (STAT_LABELS[stat] ?? titleCase(stat));
    return `${label} Stat`;
  }

  match = path.match(/^system\.(?:modifiers\.)?capabilities\.(\{[^}]+\}|[^.]+)$/);
  if (match) {
    const cap = match[1];
    if (cap === "all") return "All Capabilities";
    return SELECTION_TOKEN.test(cap) ? "Chosen Capability" : titleCase(cap);
  }

  match = path.match(/^system\.skills\.(\{[^}]+\}|[^.]+)\.(?:modifier|value)\.mod$/);
  if (match) {
    const skill = match[1];
    const label = SELECTION_TOKEN.test(skill) ? "Chosen Skill" : (SKILL_LABELS[skill] ?? titleCase(skill));
    return label;
  }

  match = path.match(/^flags\.ptu\.([^.]+)$/);
  if (match) {
    return titleCase(match[1]);
  }

  return path;
}

export function formatSelector(selector) {
  if (typeof selector !== "string" || !selector) return "";
  const cleaned = selector
    .replace(/^\{item\|id\}-/, "")
    .replace(/^\{id\}-/, "")
    .replace(/\{item\|flags\.ptu\.rulesSelections\.[^}]+\}/g, "chosen");

  if (EXACT_SELECTORS[cleaned]) return EXACT_SELECTORS[cleaned];
  if (cleaned.startsWith("skill-")) {
    const raw = cleaned.slice(6);
    return SKILL_LABELS[raw] ?? titleCase(raw);
  }
  return titleCase(cleaned);
}

export function formatSelectors(selectors) {
  const list = Array.isArray(selectors) ? selectors : (selectors ? [selectors] : []);
  return list.map(formatSelector).filter(Boolean).join(", ");
}

function isFormulaExpression(str) {
  return /[{}()*/]/.test(str);
}

export function formatValue(value) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value === "object") return "scaled";
  const str = String(value).trim();
  if (isFormulaExpression(str)) return str.startsWith("-") ? "-X" : "X";
  return str;
}

export function formatSignedValue(value) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value === "object") return "scaled";
  const num = Number(value);
  if (!Number.isNaN(num) && String(value).trim() !== "") {
    return num >= 0 ? `+${num}` : `${num}`;
  }
  const str = String(value).trim();
  if (isFormulaExpression(str)) return str.startsWith("-") ? "-X" : "+X";
  return /^[+-]/.test(str) ? str : `+${str}`;
}

export function formatModeValue(mode, value) {
  const formatted = formatValue(value);
  if (!formatted) return mode ?? "";
  if (formatted === "scaled") return mode ? `${mode} (scaled)` : "scaled";

  switch (mode) {
    case "add":
      return formatSignedValue(value);
    case "subtract": {
      const num = Number(value);
      if (!Number.isNaN(num) && String(value).trim() !== "") {
        return num >= 0 ? `-${num}` : `+${Math.abs(num)}`;
      }
      return formatted.startsWith("-") ? `+${formatted.slice(1)}` : `-${formatted}`;
    }
    case "remove":
      return `remove ${formatted}`;
    case "multiply":
      return `×${formatted}`;
    case "upgrade":
      return `min ${formatted}`;
    case "downgrade":
      return `max ${formatted}`;
    case "override":
      return `= ${formatted}`;
    default:
      return `${mode ?? ""} ${formatted}`.trim();
  }
}

export function formatAffects(affects, selectors) {
  const list = Array.isArray(selectors) ? selectors : (selectors ? [selectors] : []);
  if (list.some((s) => typeof s === "string" && s.endsWith("-received")) && RECEIVED_AFFECTS_LABELS[affects]) {
    return RECEIVED_AFFECTS_LABELS[affects];
  }
  return AFFECTS_LABELS[affects] ?? "";
}

export function formatTrigger(trigger) {
  return TRIGGER_LABELS[trigger] ?? trigger ?? "";
}

export async function resolveUuidName(uuid) {
  if (typeof uuid !== "string" || !uuid || uuid.includes("{")) return "";
  const doc = await fromUuid(uuid);
  return (doc?.name ?? "").replace(/^Effect:\s*/i, "");
}
