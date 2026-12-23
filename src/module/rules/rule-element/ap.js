import { ResolvableValueField } from "../../system/schema-data-fields.js";
import { formatValue } from "../description.js";
import { RuleElementPTU } from "./base.js";

export class ActionPointsRuleElement extends RuleElementPTU {
  /** @override */
  static async description(source) {
    const parts = [];
    const drained = formatValue(source.drainedValue);
    const bound = formatValue(source.boundValue);
    if (drained && Number(drained) !== 0) parts.push(`Drain ${drained}`);
    if (bound && Number(bound) !== 0) parts.push(`Bind ${bound}`);
    return parts.length ? `${parts.join(", ")} AP` : (source?.label ?? "");
  }

  /** @override */
  static defineSchema() {
    return {
      ...super.defineSchema(),
      drainedValue: new ResolvableValueField({ required: false, nullable: false, initial: 0 }),
      boundValue: new ResolvableValueField({ required: false, nullable: false, initial: 0 }),
    };
  }

  #resolveValues() {
    return {
      drained: this.resolveValue(this.drainedValue, 0),
      bound: this.resolveValue(this.boundValue, 0),
    };
  }

  /** @override */
  onCreate(actorUpdates) {
    if (!this.test()) return;

    const { drained, bound } = this.#resolveValues();
    if (typeof drained !== "number") return this.failValidation("drainedValue requires a numeric value field");
    if (typeof bound !== "number") return this.failValidation("boundValue requires a numeric value field");

    const currentApBeforeRule = Number(this.actor.system.ap.value) || 0;
    // this.onCreate() runs **AFTER** this.beforePrepareData(). Therefore, within the PTUTrainerActor.prepareDerivedData(), this Rules
    // drained and bound values are already included. Therefore, the maxAp before this rule can only be calced by adding
    // this rules values up to it again.
    const maxApBeforeRule = (Number(this.actor.system.ap.max) || 0) + drained + bound;
    const currentApAfterRule = Math.clamp(currentApBeforeRule - drained - bound, 0, maxApBeforeRule - drained - bound);
    foundry.utils.mergeObject(actorUpdates, {
      "system.ap.value": currentApAfterRule
    });
  }

  /** @override */
  beforePrepareData() {
    if (this.ignored) return;
    const { drained, bound } = this.#resolveValues();
    this.actor.synthetics.apAdjustments.bound.push({ value: bound, sourceUuid: this.item.uuid });
    this.actor.synthetics.apAdjustments.drained.push({ value: drained, sourceUuid: this.item.uuid });
  }

  /** @override */
  onDayEnd(actorUpdates, itemUpdates, ruleUpdates) {
    if (this.ignored) return;

    // remove drained value
    ruleUpdates.drainedValue = 0;
  }

  /** @override */
  onDelete(actorUpdates) {
    if (this.ignored) return;
    const { drained, bound } = this.#resolveValues();
    const currentApBeforeDeletion = Number(this.actor.system.ap.value) || 0;
    const maxApBeforeDeletion = Number(this.actor.system.ap.max) || 0;

    // Regain previously Bound AP
    const currentApAfterDeletion = Math.clamp(currentApBeforeDeletion + bound, 0, maxApBeforeDeletion + drained + bound);

    foundry.utils.mergeObject(actorUpdates, {
      "system.ap.value": currentApAfterDeletion
    });
  }
}