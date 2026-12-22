import { ActivatableItemData } from "./base.js";

const { ArrayField, BooleanField, NumberField, StringField } = foundry.data.fields;

function coerceNumber(value, fallback = 0) {
  if (typeof value === "number" && !Number.isNaN(value)) return value;
  if (value === "" || value === null || value === undefined) return fallback;
  const n = Number(value);
  return Number.isNaN(n) ? fallback : n;
}

export class MoveData extends ActivatableItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      type: new StringField({ initial: "Untyped", blank: true }),
      category: new StringField({ initial: "Status", blank: true }),
      damageBase: new StringField({ initial: "", blank: true }),
      ac: new StringField({ initial: "", blank: true }),
      range: new StringField({ initial: "", blank: true }),
      contestType: new StringField({ initial: "", blank: true }),
      stab: new BooleanField({ initial: false }),
      damageBonus: new NumberField({ initial: 0, nullable: true }),
      isStruggle: new BooleanField({ initial: false }),
      isRangedStruggle: new BooleanField({ initial: false }),
      tutorSlotCost: new NumberField({ initial: 0, nullable: true, min: 0 }),
    };
  }

  static migrateData(source) {
    if (source && typeof source === "object") {
      if (typeof source.damageBase === "number") source.damageBase = String(source.damageBase);
      if (source.damageBase === null) source.damageBase = "";
      if (typeof source.ac === "number") source.ac = String(source.ac);
      if (source.ac === null) source.ac = "";
      if (source.damageBonus !== undefined && source.damageBonus !== null) {
        source.damageBonus = coerceNumber(source.damageBonus, 0);
      }
      if (source.tutorSlotCost !== undefined && source.tutorSlotCost !== null) {
        source.tutorSlotCost = Math.max(0, coerceNumber(source.tutorSlotCost, 0));
      }
    }
    return super.migrateData(source);
  }
}

export class FeatData extends ActivatableItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      prerequisites: new ArrayField(new StringField(), { initial: [] }),
      notes: new StringField({ initial: "", blank: true }),
      free: new BooleanField({ initial: false }),
      repeatable: new BooleanField({ initial: false }),
      class: new StringField({ initial: "", blank: true }),
    };
  }

  static migrateData(source) {
    if (source && typeof source === "object" && source.prerequisites === null) {
      source.prerequisites = [];
    }
    return super.migrateData(source);
  }
}

export class EdgeData extends ActivatableItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      prerequisites: new ArrayField(new StringField(), { initial: [] }),
      notes: new StringField({ initial: "", blank: true }),
      free: new BooleanField({ initial: false }),
      repeatable: new BooleanField({ initial: false }),
    };
  }

  static migrateData(source) {
    if (source && typeof source === "object" && source.prerequisites === null) {
      source.prerequisites = [];
    }
    return super.migrateData(source);
  }
}

export class PokeEdgeData extends ActivatableItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      prerequisites: new ArrayField(new StringField(), { initial: [] }),
      cost: new NumberField({ initial: 0, nullable: true }),
      tutorSlotCost: new NumberField({ initial: 1, nullable: true, min: 0 }),
    };
  }

  static migrateData(source) {
    if (source && typeof source === "object") {
      if (source.prerequisites === null) source.prerequisites = [];
      if (source.cost !== undefined && source.cost !== null) source.cost = coerceNumber(source.cost, 0);
      if (source.tutorSlotCost !== undefined && source.tutorSlotCost !== null) {
        source.tutorSlotCost = Math.max(0, coerceNumber(source.tutorSlotCost, 1));
      }
    }
    return super.migrateData(source);
  }
}

export class AbilityData extends ActivatableItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      tier: new StringField({ initial: "", blank: true }),
      tutorSlotCost: new NumberField({ initial: 0, nullable: true, min: 0 }),
    };
  }

  static migrateData(source) {
    if (source && typeof source === "object" && source.tutorSlotCost !== undefined && source.tutorSlotCost !== null) {
      source.tutorSlotCost = Math.max(0, coerceNumber(source.tutorSlotCost, 0));
    }
    return super.migrateData(source);
  }
}

export class CapabilityData extends ActivatableItemData {}

export class ContestMoveData extends ActivatableItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      type: new StringField({ initial: "Cool", blank: true }),
      dice: new NumberField({ initial: 0, nullable: true, integer: true }),
    };
  }

  static migrateData(source) {
    if (source && typeof source === "object" && source.dice !== undefined && source.dice !== null) {
      source.dice = Math.trunc(coerceNumber(source.dice, 0));
    }
    return super.migrateData(source);
  }
}

export class SpiritActionData extends ActivatableItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      cost: new NumberField({ initial: 0, nullable: true, min: 0 }),
      trigger: new StringField({ initial: "", blank: true }),
      active: new BooleanField({ initial: false }),
    };
  }

  static migrateData(source) {
    if (source && typeof source === "object" && source.cost !== undefined && source.cost !== null) {
      source.cost = Math.max(0, coerceNumber(source.cost, 0));
    }
    return super.migrateData(source);
  }
}

export class ItemItemData extends ActivatableItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      quantity: new NumberField({ initial: 1, nullable: true, min: 0 }),
      category: new StringField({ initial: "", blank: true }),
      cost: new NumberField({ initial: 0, nullable: true }),
      consumable: new NumberField({ initial: 0, nullable: true }),
      subtype: new StringField({ initial: "", blank: true }),
      container: new BooleanField({ initial: false }),
      // Kept for legacy type="item" records with system.subtype="pokeball".
      modifier: new NumberField({ initial: 0, nullable: true }),
    };
  }

  static migrateData(source) {
    if (source && typeof source === "object") {
      if (source.quantity !== undefined) source.quantity = Math.max(0, coerceNumber(source.quantity, 1));
      if (source.cost !== undefined) source.cost = coerceNumber(source.cost, 0);
      if (source.consumable !== undefined) {
        source.consumable = typeof source.consumable === "boolean"
          ? (source.consumable ? 1 : 0)
          : coerceNumber(source.consumable, 0);
      }
      if (source.modifier !== undefined) source.modifier = coerceNumber(source.modifier, 0);
    }
    return super.migrateData(source);
  }
}

export class PokeballData extends ItemItemData {}
