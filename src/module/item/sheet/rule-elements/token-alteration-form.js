import { RuleElementForm } from "./base.js";

class TokenAlterationForm extends RuleElementForm {
  /** @override */
  get template() {
    return "systems/ptu/static/templates/item/rules/token-alteration.hbs";
  }

  /** @override */
  async getData() {
    const data = await super.getData();
    const img = this.rule.img;
    const previewValid =
      typeof img === "string" &&
      img.length > 0 &&
      !img.includes("{");

    const light = this.rule.light ?? {};
    const animation = light.animation ?? {};

    return {
      ...data,
      previewValid,
      lightValue: {
        dim: light.dim ?? "",
        bright: light.bright ?? "",
        angle: light.angle ?? "",
        color: light.color ?? "",
        alpha: light.alpha ?? "",
        animation: {
          type: animation.type ?? "",
          speed: animation.speed ?? "",
          intensity: animation.intensity ?? "",
          reverse: animation.reverse ?? false,
        },
      },
      predicationIsMultiple:
        Array.isArray(this.rule.predicate) &&
        this.rule.predicate.every((p) => typeof p === "string"),
    };
  }

  /** @override */
  activateListeners(html) {
    html.querySelector("[data-action=browse-image]")?.addEventListener("click", () => {
      new FilePicker({
        type: "image",
        callback: (path) => this.updateItem({ img: path }),
        current: this.rule.img ?? "",
      }).browse(this.rule.img ?? "");
    });

    html.querySelector("[data-action=toggle-predicate]")?.addEventListener("click", () => {
      const predicate = this.rule.predicate;
      const newValue = Array.isArray(predicate)
        ? { and: predicate.length ? predicate : [] }
        : predicate?.and?.length ? predicate.and : [];
      this.updateItem({ predicate: newValue });
    });

    const imgRow = html.querySelector(".image-value-row");
    if (imgRow) {
      imgRow.addEventListener("dragover", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      imgRow.addEventListener("drop", (event) => {
        event.preventDefault();
        event.stopPropagation();
        try {
          const dropData = JSON.parse(event.dataTransfer.getData("text/plain"));
          const src = dropData.img ?? dropData.src ?? dropData.path ?? null;
          if (typeof src === "string") this.updateItem({ img: src });
        } catch {
          const text = event.dataTransfer.getData("text/plain");
          if (text && !text.startsWith("{")) this.updateItem({ img: text });
        }
      });
    }
  }

  /** @override */
  _updateObject(formData) {
    if (!formData.name) delete formData.name;
    if (!formData.img) delete formData.img;

    const scale = this.coerceNumber(formData.scale ?? "");
    if (typeof scale === "number" && scale > 0) formData.scale = scale;
    else delete formData.scale;

    if (!formData.tint) delete formData.tint;

    const alpha = this.coerceNumber(formData.alpha ?? "");
    if (typeof alpha === "number") formData.alpha = alpha;
    else delete formData.alpha;

    const light = formData.light;
    if (light && typeof light === "object") {
      for (const key of ["dim", "bright", "angle", "alpha"]) {
        const coerced = this.coerceNumber(light[key] ?? "");
        if (typeof coerced === "number") light[key] = coerced;
        else delete light[key];
      }

      if (!light.color) delete light.color;

      const anim = light.animation;
      if (anim && typeof anim === "object") {
        if (!anim.type) {
          delete light.animation;
        } else {
          for (const key of ["speed", "intensity"]) {
            const coerced = this.coerceNumber(anim[key] ?? "");
            if (typeof coerced === "number") anim[key] = coerced;
            else delete anim[key];
          }
          if (!anim.reverse) delete anim.reverse;
        }
      }

      if (!Object.keys(light).length) delete formData.light;
    } else {
      delete formData.light;
    }
  }
}

export { TokenAlterationForm };
