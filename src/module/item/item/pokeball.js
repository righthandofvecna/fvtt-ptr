import { PTUItemItem } from "./document.js";

class PokeballItem extends PTUItemItem {
  get captureActivity() {
    return this.system.activities?.getByType?.("capture")?.[0] ?? null;
  }

  get range() {
    return this.captureActivity?.effectiveThrowingRange
      ?? this.actor?.system?.capabilities?.["Throwing Range"]
      ?? -1;
  }

  get ac() {
    return this.captureActivity?.effectiveAc ?? 4;
  }

  get modifier() {
    return this.captureActivity?.effectiveModifier ?? Number(this.system.modifier ?? 0);
  }

  async roll(event, params = {}) {
    return this.captureActivity?.roll(event, params) ?? null;
  }

  async rollCapture(event, args) {
    return this.captureActivity?.rollCapture(event, args) ?? null;
  }

  async applyCapture(args) {
    return this.captureActivity?.applyCapture(args) ?? null;
  }
}

export { PokeballItem };
