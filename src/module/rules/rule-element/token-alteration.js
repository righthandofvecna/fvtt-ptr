import { isObject } from "../../../util/misc.js";
import { ResolvableValueField } from "../../system/schema-data-fields.js";
import { RuleElementPTU, isBracketedValue } from "./base.js";

export class TokenAlterationRuleElement extends RuleElementPTU {
  /** @override */
  static async description(source) {
    const parts = [];
    if (source.name) parts.push(`Name: ${source.name}`);
    if (source.img) parts.push("Image");
    if (source.scale) parts.push(`Scale: ${source.scale}×`);
    if (source.tint) parts.push(`Tint: ${source.tint}`);
    if (typeof source.alpha === "number") parts.push(`Alpha: ${source.alpha}`);
    if (source.light) parts.push("Light");
    return parts.join(", ") || (source?.label ?? "");
  }

  /** @override */
  static defineSchema() {
    const { fields } = foundry.data;
    return {
      ...super.defineSchema(),
      name: new fields.StringField({ required: false, nullable: true, blank: false, initial: null }),
      img: new ResolvableValueField({ required: false, nullable: true, initial: null }),
      scale: new fields.NumberField({ required: false, nullable: true, positive: true, initial: null }),
      tint: new fields.StringField({ required: false, nullable: true, blank: false, initial: null }),
      alpha: new fields.NumberField({ required: false, nullable: true, initial: null }),
      light: new fields.ObjectField({ required: false, nullable: true, initial: null }),
    };
  }

  constructor(data, item, options = {}) {
    super(data, item, options);

    if (!(typeof this.img === "string" || isBracketedValue(this.img))) {
      this.img = null;
    }
    if (typeof this.tint === "string" && !isBracketedValue(this.tint)) {
      try {
        this.tint = Color.from(this.tint).toString();
      } catch {
        this.tint = null;
      }
    }
  }

  /** @override */
  afterPrepareData() {
    if (!this.test()) return;

    const { tokenOverrides } = this.actor.synthetics;

    if (typeof this.name === "string") {
      const name = this.resolveInjectedProperties(this.name);
      if (typeof name === "string") {
        tokenOverrides.name = name;
      }
    }

    const texture = {};
    if (this.img !== null) {
      let src = this.img;
      if (!this.#srcIsValid(src)) src = this.resolveValue(this.img, 0, { evaluate: false });
      if (this.#srcIsValid(src)) texture.src = src;
    }
    if (this.scale) {
      texture.scaleX = this.scale;
      texture.scaleY = this.scale;
    }
    if (this.tint) {
      texture.tint = this.tint;
    }

    if (Object.keys(texture).length > 0) {
      tokenOverrides.texture = {
        ...(tokenOverrides.texture ?? {}),
        ...texture,
      };
    }

    if (typeof this.alpha === "number") {
      tokenOverrides.alpha = this.alpha;
    }

    if (this.light) {
      const light = this.#resolveLightData();
      if (light) tokenOverrides.light = light;
    }
  }

  #resolveLightData() {
    if (!isObject(this.light)) return null;
    const light = foundry.utils.deepClone(this.light);

    for (const key of ["dim", "bright"]) {
      if (light[key] !== undefined) {
        const resolvedValue = this.resolveValue(light[key]);
        if (typeof resolvedValue === "number") {
          light[key] = resolvedValue;
        }
      }
    }

    try {
      new foundry.data.LightData(light);
    } catch (error) {
      if (error instanceof Error) this.failValidation(error.message);
      return null;
    }

    return light;
  }

  #srcIsValid(src) {
    if (typeof src !== "string") return false;
    if (src.includes("{")) return false;
    const extension = /(?<=\.)([a-z0-9]{3,4})(\?[a-zA-Z0-9]+)?$/i.exec(src)?.at(1);
    return !!extension && (extension in CONST.IMAGE_FILE_EXTENSIONS || extension in CONST.VIDEO_FILE_EXTENSIONS);
  }
}
