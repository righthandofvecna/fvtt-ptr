import { resolveDbFormula } from "../../util/value-resolver.js";
import { uuidToKey } from "../../util/misc.js";
import { PTUDamageCheck } from "../system/check/damage.js";
import { StatusAttackActivity } from "./status-attack.js";

const { NumberField, SchemaField, StringField } = foundry.data.fields;

export class AttackActivity extends StatusAttackActivity {
  static metadata = Object.freeze({
    type: "attack",
    label: "PTU.Activity.Attack.Label",
    icon: "fa-solid fa-swords",
    img: "systems/ptu/static/css/images/icons/move_icon.png",
  });

  static defineSchema() {
    return {
      ...super.defineSchema(),
      damage: new SchemaField({
        base: new StringField({ initial: "", blank: true }),
        bonus: new NumberField({ initial: null, nullable: true }),
      }),
    };
  }

  get effectiveCategory() {
    if (this.attack?.category) return this.attack.category;
    if (this.item?.type === "move" && this.item.system.category) return this.item.system.category;
    return "Physical";
  }

  get effectiveDamageBaseRaw() {
    if (this.damage?.base !== "" && this.damage?.base !== undefined && this.damage?.base !== null) {
      return String(this.damage.base).trim();
    }
    if (this.item?.type === "move") return String(this.item.system.damageBase ?? "").trim();
    return "";
  }

  get effectiveDamageBonus() {
    if (this.damage?.bonus !== null && this.damage?.bonus !== undefined) {
      return Number(this.damage.bonus) || 0;
    }
    if (this.item?.type === "move") return Number(this.item.system.damageBonus) || 0;
    return 0;
  }

  get isDamaging() {
    const raw = this.effectiveDamageBaseRaw;
    if (!raw || raw === "--") return false;
    if (!Number.isNaN(Number(raw))) return true;
    if (/[^0-9 +\-*/()]/i.test(raw) && !/\{\{.*\}\}/.test(raw)) return false;
    return true;
  }

  get damageBase() {
    if (!this.isDamaging) return null;
    const raw = this.effectiveDamageBaseRaw;
    const isStab = !this.item?.system?.isStruggle && Boolean(this.actor?.types?.includes(this.effectiveType));
    if (Number.isNaN(Number(raw))) {
      return {
        preStab: null,
        postStab: null,
        isStab,
        isFormula: true,
        formula: raw,
      };
    }
    const preStab = Number(raw);
    const postStab = preStab + (isStab ? 2 : 0);
    return {
      preStab,
      postStab,
      isStab: preStab !== postStab,
      isFormula: false,
    };
  }

  get dbPreviewNumber() {
    const db = this.damageBase;
    if (!db) return null;
    if (!db.isFormula) return db.postStab;
    const resolved = resolveDbFormula(db.formula, {});
    if (resolved === null) return null;
    return resolved + (db.isStab ? 2 : 0);
  }

  get selectorHints() {
    return [
      ...super.selectorHints,
      `{item|id}-${this.activitySlug}-damage`,
      `{item|id}-${this.activitySlug}-damage-dealt`,
    ];
  }

  getDamageSelectors() {
    return this.getAttackSelectors().map(s =>
      s === "attack" ? "damage" : s.replace(/-attack$/, "-damage").replace(/^attack-roll$/, "damage-roll")
    );
  }

  async rollDamage(params = {}) {
    const actor = this.actor;
    if (!actor) return null;

    const domains = this.getDamageSelectors();
    const accuracyRollResult = params.rollResult;

    const preTargets = params.targets?.length > 0 ? params.targets : [...game.user.targets];
    const targets = [];
    let outcomes = {};
    let strikeOutcomes = {};
    if (preTargets.length > 0 && !(preTargets[0] instanceof Actor)) {
      for (const target of preTargets) {
        if (!target.token?.object) continue;
        targets.push(target.token.object);
        const key = uuidToKey(target.token.uuid);
        outcomes[key] = target.outcome;
        if (Array.isArray(target.strikes)) strikeOutcomes[key] = [...target.strikes];
      }
      if (targets.length === 0) {
        targets.push(...game.user.targets);
      }
    } else if (preTargets.length > 0) {
      for (const target of preTargets) {
        const tok = target.getActiveTokens?.()?.[0];
        if (tok) targets.push(tok);
      }
    }
    if (Object.keys(outcomes).length === 0) {
      outcomes = null;
      strikeOutcomes = null;
    }

    const check = new PTUDamageCheck({
      source: {
        actor,
        item: this.item,
        activity: this,
        token: params.token ?? null,
        options: [...(params.options ?? []), ...this.getRollOptions()],
      },
      targets,
      outcomes,
      strikeOutcomes,
      selectors: domains,
      event: params.event,
      accuracyRollResult,
    });

    return await check.executeDamage(params.callback ?? null, null);
  }

  async _execute(options = {}) {
    return await this.roll({
      event: options.event,
      targets: options.targets,
      token: options.token,
      callback: async (_rolls, _targets, msg, event) => {
        await this.consume();

        if (!this.isDamaging) {
          if (msg?.flags?.ptu?.resolved) await msg.update({ "flags.ptu.resolved": false });
          return;
        }

        if (!game.settings.get("ptu", "autoRollDamage")) return;

        const result = await this.rollDamage({
          event,
          options: msg.context?.options ?? [],
          actor: msg.actor,
          targets: msg.targets,
          rollResult: msg.context?.rollResult ?? null,
        });
        if (result === null && msg) {
          await msg.update({ "flags.ptu.resolved": false });
        }
      },
    });
  }
}
