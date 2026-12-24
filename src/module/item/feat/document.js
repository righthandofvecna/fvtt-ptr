import { PTUItem } from "../index.js";

class PTUFeat extends PTUItem {
  get category() {
    if (this.system.keywords?.includes("Class")) return "class";
    return "feat";
  }

  get isClass() {
    return this.category === "class";
  }

  get classItem() {
    if (this.isClass || !this.system.class) return null;
    const target = this.system.class.trim().toLowerCase();
    return this.actor?.items.find((item) => item.type === "feat" && item.isClass && item.name.trim().toLowerCase() === target) ?? null;
  }

  get classFeatures() {
    if (!this.isClass) return [];
    const name = this.name.trim().toLowerCase();
    return (this.actor?.itemTypes?.feat ?? [])
      .filter((feat) => !feat.isClass && feat.system.class?.trim().toLowerCase() === name)
      .sort((a, b) => (a.sort || 0) - (b.sort || 0));
  }

  get nestedItems() {
    return this._mergeNestedItems(this.classFeatures);
  }

  get isNestedInParent() {
    return Boolean(this.classItem || super.isNestedInParent);
  }

  /** @override */
  prepareActorData() {
    const { actor } = this;
    const prefix = this.isClass ? "class" : "feat";
    const slug = this.slug;
    actor.rollOptions.all[`${prefix}:${slug}`] = true;
  }

  /** @override */
  getRollOptions(prefix = "feat") {
    return [
      ...super.getRollOptions(prefix),
      `${prefix}:category:${this.category}`,
    ];
  }
}

export { PTUFeat };