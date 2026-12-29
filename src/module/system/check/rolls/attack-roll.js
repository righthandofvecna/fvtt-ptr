import { CheckRoll } from "./roll.js";

export class AttackRoll extends CheckRoll {
  static CHAT_TEMPLATE = "systems/ptu/static/templates/chat/attack/attack-roll.hbs";

  /** @override */
  async render(options = {}) {
    if(!this._evaluated) await this.evaluate();
    const { isPrivate, flavor: _flavor, template } = options;

    const attack = this.options.attack ?? options.attack ?? null;

    const actor = await (async () => {
      if(!attack) return null;
      const actor = await fromUuid(attack.actor);
      return actor;
    })();

    const item = await (async () => {
      if(!actor) return null;
      return actor.attacks.get(attack.id) ?? null;
    })();

    const targets = await (async () => {
      const data = this.options.targets ?? options.targets ?? [];
      if(!data?.length > 0) return [];

      const targets = [];
      for(const target of data) {
        if(typeof target?.actor === "object") {
          const actor = game.actors.get(target.actor._id) ?? null;
          targets.push({...(target.actor.toObject?.() ?? target.actor), token: target.token, dc: target.dc, isPrivate: actor?.isPrivate});
          continue;
        }
        const actor = await fromUuid(target.actor ?? "");
        if(!actor) continue;
        targets.push({...(actor.toObject?.() ?? actor), uuid: target.actor, token: target.token, dc: target.dc, isPrivate: actor.isPrivate});
      }
      return targets;
    })();

    const activity = attack?.activityId
      ? item?.system?.activities?.get(attack.activityId) ?? null
      : null;

    const rawEffect = activity?.description?.value?.trim()
      ? activity.description.value
      : (item?.system?.effect ?? "");
    const effect = rawEffect
      ? await foundry.applications.ux.TextEditor.implementation.enrichHTML(rawEffect, { async: true, relativeTo: item })
      : null;

    const tags = await (async () => {
      if(!item) return [];

      const tags = [];
      if(rawEffect) tags.push({slug: "effect", label: game.i18n.localize("PTU.Tags.Effect"), value: rawEffect });
      if(item.system.frequency?.type) tags.push({slug: "frequency", label: game.i18n.localize("PTU.Tags.Frequency"), value: item.system.frequency.type });
      if(item.system.range) tags.push({slug: "range", label: game.i18n.localize("PTU.Tags.Range"), value: item.system.range });
      return tags;
    })();

    const chatData = {
      formula: isPrivate ? "???" : (this.options.modifierValue ? `${this.formula}${this.options.modifierValue > 0 ? '+' : ''}${this.options.modifierValue}` : this.formula),
      user: game.user.id,
      tooltip: isPrivate ? "" : await this.getTooltip(),
      total: isPrivate ? "?" : Math.round(this.total * 100) / 100,
      attack: this.options.attack ?? options.attack ?? null,
      item,
      effect,
      canRollDamage: this.roller === game.user || game.user.isGM,
      self: actor,
      targets,
      outcome: isPrivate ? null : this.options.outcome ?? options.outcome ?? null,
      outcomes: isPrivate ? null : this.options.outcomes ?? options.outcomes ?? null,
      strike: this.options.strike ?? null,
      tags
    }

    const content = await foundry.applications.handlebars.renderTemplate(template ?? AttackRoll.CHAT_TEMPLATE, chatData);
    return foundry.applications.ux.TextEditor.implementation.enrichHTML(content, {async: true, relativeTo: this })
  }

  /**
     * @override
     * Supports multi-strike attacks (f.e. Double Strike) by attaching additional rolls to the same message.
     */
  async toMessage(messageData = {}, options = {}) {
    const extraRolls = (options.extraRolls ?? []).filter(r => r);
    if (extraRolls.length === 0) return super.toMessage(messageData, options);

    const create = options.create ?? true;
    const message = await super.toMessage(messageData, { ...options, create: false });
    message.rolls = [this, ...extraRolls];
    return create ? await CONFIG.ChatMessage.documentClass.create(message) : message;
  }
}