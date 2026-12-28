import { PTUItem } from '../index.js';
class PTUItemItem extends PTUItem {

  get container() {
    const id = this.flags?.ptu?.containerId ?? "";
    if (!id || id === this.id) return null;
    return this.actor?.items.get(id) ?? null;
  }

  get isContainer() {
    return this.system.container;
  }

  get contents() {
    if (!this.isContainer || !this.actor) return [];
    const items = [
      ...(this.actor.itemTypes?.item ?? []),
      ...(this.actor.itemTypes?.pokeball ?? []),
    ];
    return items
      .filter((i) => i.id !== this.id && i.flags?.ptu?.containerId === this.id)
      .sort((a, b) => (a.sort || 0) - (b.sort || 0));
  }

  get nestedItems() {
    return this._mergeNestedItems(this.contents);
  }

  get isNestedInParent() {
    return Boolean(this.container || super.isNestedInParent);
  }

  get canStack() {
    return this.system.quantity !== undefined && (this.system?.frequency?.type ?? "at-will") == "at-will";
  }

  prepareBaseData() {
    super.prepareBaseData();

    if (this.enabled) {
      this.flags.ptu.rollOptions.all[`item:equipped`] = true;
      this.flags.ptu.rollOptions.item[`item:equipped`] = true;
    }
  }

  /** @override */
  async _preDelete(options, user) {
    if (this.isContainer && this.actor) {
      const updates = this.contents.map((item) => ({
        _id: item.id,
        "flags.ptu.-=containerId": null,
      }));
      if (updates.length > 0) {
        await this.actor.updateEmbeddedDocuments("Item", updates, { render: false });
      }
    }
    return super._preDelete(options, user);
  }

  async purchase() {
    const actor = (() => {
      const character = game.user.character;
      if(character) return character;

      const token = canvas.tokens.controlled[0];
      if(token) return token.actor;

      return null;
    })();
    if(!actor) return ui.notifications.error("No actor selected");

    const amount = this.system.cost;
        
    if ((actor.system.money ?? 0) < amount) return ui.notifications.error(`${actor.name} does not have enough money to pay for ${this.name} (Cost: ${amount} Poké, Current: ${actor.system.money})`);
    await actor.update({
      "system.money": actor.system.money - amount,
    });

    // If duplicate item gets added instead increase the quantity
    const existingItem = actor.items.get(this._id) ?? actor.items.getName(this.name);
    if (existingItem && existingItem.system.quantity !== undefined) {
      const quantity = Math.ceil(Number(foundry.utils.duplicate(existingItem.system.quantity)) || 0, 0);
      await existingItem.update({ "system.quantity": quantity + 1 });
    }
    else {
      await Item.create(this.toObject(), {parent: actor});
    }
    return ui.notifications.info(`${actor.name} Paid ${amount} Poké for ${this.name} (New Total: ${actor.system.money})`);
  }
}

export { PTUItemItem }