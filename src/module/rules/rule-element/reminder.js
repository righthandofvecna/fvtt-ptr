import { formatAffects, formatSelectors } from "../description.js";
import { RuleElementPTU } from "./base.js";
import { PredicateField } from "../../system/schema-data-fields.js";

/**
 * Reminder rule element
 * Registers reminder constructors onto actor.synthetics.reminders so the runtime can create
 * private chat messages to owners when selectors trigger.
 */
class ReminderRuleElement extends RuleElementPTU {
  /** @override */
  static async description(source) {
    const affects = formatAffects(source.affects ?? "origin", source.selectors);
    const selectors = formatSelectors(source.selectors);
    const header = [affects, selectors ? `on ${selectors}` : ""].filter(Boolean).join(" ");
    const msg = typeof source.message === "string" ? source.message.trim() : "";
    if (!msg) return header || (source?.label ?? "");
    const preview = msg.length > 50 ? `${msg.slice(0, 47)}...` : msg;
    return header ? `${header}: ${preview}` : preview;
  }

  /** @override */
  static defineSchema() {
    const { fields } = foundry.data;

    return {
      ...super.defineSchema(),
      selectors: new fields.ArrayField(
        new fields.StringField({ required: true, blank: false, initial: undefined })
      ),
      affects: new fields.StringField({ required: true, choices: ["origin", "target"], initial: "origin" }),
      message: new fields.StringField({ required: true, nullable: false, blank: false, initial: "{actor|name}: {item|name} can be used." }),
      frequency: new fields.StringField({ required: false, nullable: true, initial: "always" }),
      ignoreCooldown: new fields.BooleanField({ required: false, nullable: false, initial: false }),
      messagePredicate: new PredicateField(),
    };
  }

  /** @override */
  beforePrepareData() {
    if (this.ignored) return;

    const selectors = this.resolveSelectors();
    if (selectors.length === 0) return this.failValidation("must have at least one selector");

    // Stable ID for mute-map keys; computed once, shared across all selector buckets.
    const reminderId = this.ruleId;

    for (const selector of selectors) {
      const construct = async (options = {}) => {
        if (!this.test()) return null;
        if (!this.ignoreCooldown && this.item?.onCooldown) return null;
        if (!this.resolveInjectedProperties(this.messagePredicate).test(options.test ?? this.actor.getRollOptions())) return null;

        // Enforce frequency / mute
        if (this.frequency !== "always") {
          const mutedMap = this.actor.getFlag?.("ptu", "mutedReminders") ?? {};
          const muteEntry = mutedMap[reminderId];
          if (muteEntry) {
            if (this.frequency === "once-per-combat" && muteEntry.combatId === (game.combat?.id ?? null)) return null;
            if (this.frequency === "once-per-rest") return null;
          }
        }

        const content = this.resolveInjectedProperties(this.message);
        if (!content) return null;

        const speaker = ChatMessage.getSpeaker({ actor: this.actor, token: this.token });
        const recipients = game.users.filter((u) => this.actor.testUserPermission(u, "OWNER")).map((u) => u.id);

        return {
          content,
          template: this.message,
          speaker,
          whisper: recipients,
          flags: { ptu: { reminder: { actor: this.actor?.uuid, item: this.item?.uuid, ruleKey: this.key, sourceIndex: this.sourceIndex, id: reminderId } } },
        };
      };

      const synthetics = (this.actor.synthetics.reminders ??= {});
      const bucket = (synthetics[selector] ??= { target: {}, origin: {} });
      bucket[this.affects][reminderId] = construct;
    }
  }
}

export { ReminderRuleElement };
