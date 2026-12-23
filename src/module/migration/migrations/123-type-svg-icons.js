import { MigrationBase } from "../base.js";

const SVG_TYPES = new Set([
  "bug", "dark", "dragon", "electric", "fairy", "fighting", "fire",
  "flying", "ghost", "grass", "ground", "ice", "normal", "nuclear",
  "poison", "psychic", "rock", "shadow", "steel", "untyped", "water",
  "physical", "special", "status",
]);

const CATEGORIES = new Set(["physical", "special", "status"]);

const ICON_PATTERN = /^\/?systems\/ptu\/(?:static\/)?css\/images\/types2\/([A-Za-z]+)IC_Icon\.png$/;
const BAR_PATTERN = /^\/?systems\/ptu\/(?:static\/)?css\/images\/types2\/([A-Za-z]+)IC\.png$/;
const CATEGORY_BAR_PATTERN = /^\/?systems\/ptu\/(?:static\/)?css\/images\/categories\/([A-Za-z]+)\.png$/;

function migrateIconPath(path) {
  if (typeof path !== "string") return path;
  const match = ICON_PATTERN.exec(path);
  if (!match) return path;
  const type = match[1].toLowerCase();
  if (!SVG_TYPES.has(type)) return path;
  return `systems/ptu/static/images/svg/types/${type}_bkg.svg`;
}

function migrateBarPath(path) {
  if (typeof path !== "string") return path;
  const barMatch = BAR_PATTERN.exec(path);
  if (barMatch) {
    const type = barMatch[1].toLowerCase();
    if (SVG_TYPES.has(type)) return `/systems/ptu/static/images/svg/types/${type}_bar.svg`;
  }
  const catMatch = CATEGORY_BAR_PATTERN.exec(path);
  if (catMatch) {
    const category = catMatch[1].toLowerCase();
    if (CATEGORIES.has(category)) return `/systems/ptu/static/images/svg/types/${category}_bar.svg`;
  }
  return path;
}

export class Migration123TypeSvgIcons extends MigrationBase {
  static version = 0.123;

  async updateItem(source) {
    if (source.img) source.img = migrateIconPath(source.img);
    if (source.flags?.ptu?.phantomData?.img) {
      source.flags.ptu.phantomData.img = migrateIconPath(source.flags.ptu.phantomData.img);
    }
  }

  async updateActor(source) {
    if (source.img) source.img = migrateIconPath(source.img);
    if (source.prototypeToken?.texture?.src) {
      source.prototypeToken.texture.src = migrateIconPath(source.prototypeToken.texture.src);
    }
  }

  async updateToken(tokenData) {
    if (tokenData.texture?.src) {
      tokenData.texture.src = migrateIconPath(tokenData.texture.src);
    }
  }

  async updateMacro(source) {
    if (source.img) source.img = migrateIconPath(source.img);
  }

  async migrate() {
    if (!game.settings?.settings?.has("ptu.type.typeEffectiveness")) return;
    const raw = game.settings.get("ptu", "type.typeEffectiveness");
    if (!raw || typeof raw !== "object") return;

    const updated = foundry.utils.deepClone(raw);
    let changed = false;

    for (const entry of Object.values(updated)) {
      if (!entry?.images) continue;
      const nextIcon = migrateIconPath(entry.images.icon);
      if (nextIcon !== entry.images.icon) {
        entry.images.icon = nextIcon;
        changed = true;
      }
      const nextBar = migrateBarPath(entry.images.bar);
      if (nextBar !== entry.images.bar) {
        entry.images.bar = nextBar;
        changed = true;
      }
    }

    if (changed) {
      await game.settings.set("ptu", "type.typeEffectiveness", updated);
    }
  }
}
