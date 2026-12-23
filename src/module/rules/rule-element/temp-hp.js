import { ResolvableValueField } from "../../system/schema-data-fields.js";
import { formatSignedValue } from "../description.js";
import { RuleElementPTU } from "./base.js";

export class TempHPRuleElement extends RuleElementPTU {
  /** @override */
  static async description(source) {
    const value = formatSignedValue(source.value);
    return value ? `${value} Temp HP` : (source?.label ?? "");
  }

  /** @override */
  static defineSchema() {
    const { fields } = foundry.data;
    return {
      ...super.defineSchema(),
      value: new ResolvableValueField({ required: true, nullable: false, initial: undefined }),
      removeOnDelete: new fields.BooleanField({ required: false, nullable: false, initial: true }),
    };
  }

  /** @override */
  onCreate(actorUpdates) {
    if (!this.test()) return;

    const updatedActorData = foundry.utils.mergeObject(this.actor._source, actorUpdates, { inplace: false });
    const value = this.resolveValue(this.value);

    if (typeof value !== "number") return this.failValidation("Temporary HP requires a non-zero value field");

    const currentTempHP = Number(foundry.utils.getProperty(updatedActorData, "system.tempHp.value")) || 0;
    if (value > currentTempHP) {
      foundry.utils.mergeObject(actorUpdates, {
        "system.tempHp.value": value,
        "system.tempHp.max": value,
        "system.tempHp.source": this.item.uuid
      });
      this.broadcast(value, currentTempHP);
    }
  }

  /** @override */
  onDelete(actorUpdates) {
    if (this.ignored || !this.removeOnDelete) return;
    const updatedActorData = foundry.utils.mergeObject(this.actor._source, actorUpdates, { inplace: false });

    if (foundry.utils.getProperty(updatedActorData, "system.tempHp.source") === this.item.uuid) {
      foundry.utils.mergeObject(actorUpdates, {
        "system.tempHp.value": 0,
        "system.tempHp.-=source": null
      });
      this.broadcast(0, this.actor.system.tempHp.value);
    }
  }
    
  broadcast(newQuantity, oldQuantity) {
    const singularOrPlural =
            newQuantity === 1
              ? "PTU.Broadcast.TempHP.SingleNew"
              : "PTU.Broadcast.TempHP.PluralNew";
    const wasAt = oldQuantity > 0 ? game.i18n.format("PTU.Broadcast.TempHP.WasAt", { oldQuantity }) : "";
    const [actor, item] = [this.actor.name, this.item.name];
    const content = game.i18n.format(singularOrPlural, { actor, newQuantity, wasAt, item });
    const recipients = game.users.filter((u) => this.actor.testUserPermission(u, "OWNER")).map((u) => u.id);
    const speaker = ChatMessage.getSpeaker({ actor: this.actor, token: this.token });
    ChatMessage.create({ content, speaker, whisper: recipients });
  }
}