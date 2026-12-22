import { sluggify } from "../../util/misc.js";
import { PTUAttackCheck } from "../system/check/attack.js";
import { BaseActivity } from "./base.js";

const { SchemaField, StringField } = foundry.data.fields;

export class StatusAttackActivity extends BaseActivity {
  static metadata = Object.freeze({
    type: "statusAttack",
    label: "PTU.Activity.StatusAttack.Label",
    icon: "fa-solid fa-wand-magic-sparkles",
    img: "systems/ptu/static/css/images/icons/move_icon.png",
  });

  static defineSchema() {
    return {
      ...super.defineSchema(),
      attack: new SchemaField({
        type: new StringField({ initial: "", blank: true }),
        category: new StringField({ initial: "", blank: true }),
        ac: new StringField({ initial: "", blank: true }),
      }),
    };
  }

  get effectiveType() {
    if (this.attack?.type) return this.attack.type;
    if (this.item?.type === "move" && this.item.system.type) return this.item.system.type;
    return "Untyped";
  }

  get effectiveCategory() {
    if (this.attack?.category) return this.attack.category;
    if (this.item?.type === "move" && this.item.system.category) return this.item.system.category;
    return "Status";
  }

  get effectiveAc() {
    if (this.attack?.ac !== "" && this.attack?.ac !== undefined && this.attack?.ac !== null) {
      return this.attack.ac;
    }
    if (this.item?.type === "move") return this.item.system.ac ?? "";
    return "2";
  }

  get effectiveFrequencyType() {
    if (this.frequency?.type && this.frequency.type !== "at-will") return this.frequency.type;
    return this.item?.system?.frequency?.type || this.frequency?.type || "at-will";
  }

  get isDamaging() {
    return false;
  }

  get selectorHints() {
    return [
      ...super.selectorHints,
      `{item|id}-${this.activitySlug}-attack`,
    ];
  }

  getAttackSelectors() {
    const item = this.item;
    const category = this.effectiveCategory.toLocaleLowerCase(game.i18n.lang);
    const type = this.effectiveType.toLocaleLowerCase(game.i18n.lang);
    const itemFreq = item?.system?.frequency?.type ?? "at-will";
    const actSlug = this.activitySlug;

    const selectors = [];
    if (item?.id) selectors.push(`${item.id}-attack`);
    if (item?.slug) selectors.push(`${item.slug}-attack`);
    if (item?.id && actSlug) selectors.push(`${item.id}-${actSlug}-attack`);
    if (item?.slug && actSlug) selectors.push(`${item.slug}-${actSlug}-attack`);
    selectors.push(
      `${category}-attack`,
      `${type}-attack`,
      `${itemFreq}-attack`,
      "attack-roll",
      "attack",
      "all"
    );

    const actFreq = this.frequency?.type;
    if (actFreq && actFreq !== itemFreq) selectors.push(`${actFreq}-attack`);
    if (item?.system?.isStruggle) selectors.push("struggle-attack");

    const range = this.effectiveRange;
    if (range?.includes("Melee")) selectors.push("melee-attack");
    else if (range?.includes("Self")) selectors.push("self-attack");
    else selectors.push("ranged-attack");

    return Array.from(new Set(selectors));
  }

  getAttackRollOptions() {
    const itemOpts = new Set(this.item?.getRollOptions("attack") ?? []);
    if (this.attack?.type) {
      const slug = sluggify(this.attack.type);
      for (const opt of [...itemOpts]) {
        if (opt.startsWith("attack:type:")) itemOpts.delete(opt);
      }
      itemOpts.add(`attack:type:${slug}`);
    }
    if (this.attack?.category) {
      const slug = sluggify(this.attack.category);
      for (const opt of [...itemOpts]) {
        if (opt.startsWith("attack:category:")) itemOpts.delete(opt);
      }
      itemOpts.add(`attack:category:${slug}`);
    }
    if (this.attack?.ac !== "" && !Number.isNaN(Number(this.attack?.ac))) {
      for (const opt of [...itemOpts]) {
        if (opt.startsWith("attack:ac:")) itemOpts.delete(opt);
      }
      itemOpts.add(`attack:ac:${this.attack.ac}`);
    }
    for (const opt of this.getRollOptions()) itemOpts.add(opt);
    return Array.from(itemOpts);
  }

  async roll(params = {}) {
    const actor = this.actor;
    if (!actor) return null;

    const selectors = this.getAttackSelectors();
    const rollOptions = [
      ...actor.getRollOptions(selectors),
      ...this.getAttackRollOptions(),
      ...(params.options ?? []),
    ];

    const check = new PTUAttackCheck({
      source: {
        actor,
        item: this.item,
        activity: this,
        token: params.token ?? null,
        options: rollOptions,
      },
      targets: params.targets ?? [...game.user.targets],
      selectors,
      event: params.event,
    });

    return await check.executeAttack(params.callback ?? null, null);
  }

  async _execute(options = {}) {
    return await this.roll({
      event: options.event,
      targets: options.targets,
      token: options.token,
      callback: async (_rolls, _targets, msg) => {
        await this.consume();
        if (msg?.flags?.ptu?.resolved) {
          await msg.update({ "flags.ptu.resolved": false });
        }
      },
    });
  }
}
