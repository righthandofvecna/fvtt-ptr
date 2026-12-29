import { RuleElementForm } from './index.js';

const DELETE_BEHAVIOR_PRESETS = {
  normal: { granter: "cascade", grantee: "detach" },
  keep: { granter: "detach", grantee: "detach" },
  linked: { granter: "cascade", grantee: "cascade" },
  protected: { granter: "cascade", grantee: "restrict" },
};

const DELETE_BEHAVIOR_HINTS = {
  normal: "PTU.RuleEditor.GrantItem.DeleteBehavior.NormalHint",
  keep: "PTU.RuleEditor.GrantItem.DeleteBehavior.KeepHint",
  linked: "PTU.RuleEditor.GrantItem.DeleteBehavior.LinkedHint",
  protected: "PTU.RuleEditor.GrantItem.DeleteBehavior.ProtectedHint",
  custom: "PTU.RuleEditor.GrantItem.DeleteBehavior.CustomHint",
};

function getDeleteBehavior(onDeleteActions) {
  const granter = onDeleteActions?.granter ?? "cascade";
  const grantee = onDeleteActions?.grantee ?? "detach";
  for (const [key, preset] of Object.entries(DELETE_BEHAVIOR_PRESETS)) {
    if (preset.granter === granter && preset.grantee === grantee) return key;
  }
  return "custom";
}

class GrantItemForm extends RuleElementForm {
  /** @override */
  get template() {
    return "systems/ptu/static/templates/item/rules/grant-item.hbs";
  }

  /** @override */
  async getData() {
    const data = await super.getData();
    const uuid = this.rule.uuid ? String(this.rule.uuid) : null;
    const granted = uuid ? await fromUuid(uuid) : null;

    if (this.rule.predicate === undefined) this.updateItem({ predicate: [] })

    const deleteBehavior = getDeleteBehavior(this.rule.onDeleteActions);

    return {
      ...data, 
      granted, 
      allowduplicate: Boolean(this.rule.allowduplicate ?? true),
      predicationIsMultiple: Array.isArray(this.rule.predicate) && this.rule.predicate.every(p => typeof p === "string"),
      deleteBehavior,
      deleteBehaviorIsCustom: deleteBehavior === "custom",
      deleteBehaviorHint: DELETE_BEHAVIOR_HINTS[deleteBehavior],
    };
  }

  /** @override */
  async activateListeners(html) {
    // Add events for toggle buttons
    html.querySelector("[data-action=toggle-predicate]")?.addEventListener("click", () => {
      const predicate = this.rule.predicate;
      const newValue = Array.isArray(predicate) ? {"and": predicate.length ? predicate : []} : predicate?.["and"]?.length ? predicate["and"] : [];
      this.updateItem({ predicate: newValue });
    });

    const deleteBehaviorSelect = html.querySelector(`select[name="system.rules.${this.index}.deleteBehavior"]`);
    const deleteBehaviorHint = html.querySelector("[data-delete-behavior-hint]");
    if (deleteBehaviorSelect && deleteBehaviorHint) {
      deleteBehaviorSelect.addEventListener("change", () => {
        const key = DELETE_BEHAVIOR_HINTS[deleteBehaviorSelect.value];
        deleteBehaviorHint.textContent = key ? game.i18n.localize(key) : "";
      });
    }

    html.querySelector("[data-action=modification-add]")?.addEventListener("click", () => {
      const modifications = [...(this.rule.modifications ?? []), { key: "", operation: "override", value: "" }];
      this.updateItem({ modifications });
    });

    for (const btn of html.querySelectorAll("[data-action=modification-delete]")) {
      btn.addEventListener("click", (event) => {
        const idx = Number(event.target.closest("[data-idx]")?.dataset.idx);
        const modifications = [...(this.rule.modifications ?? [])];
        modifications.splice(idx, 1);
        this.updateItem({ modifications });
      });
    }
  }

  /** @override */
  _updateObject(formData) {
    if (typeof formData.uuid === "string") {
      formData.uuid = formData.uuid.trim();
      if (formData.uuid === "") delete formData.uuid;
    }

    // Optional but defaults to false
    if (!formData.replaceSelf) delete formData.replaceSelf;
    if (!formData.reevaluateOnUpdate) delete formData.reevaluateOnUpdate;

    // Optional but defaults to true
    if (formData.allowduplicate) delete formData.allowduplicate;

    const { deleteBehavior } = formData;
    delete formData.deleteBehavior;
    if (deleteBehavior === "normal") {
      delete formData.onDeleteActions;
    } else if (deleteBehavior && DELETE_BEHAVIOR_PRESETS[deleteBehavior]) {
      formData.onDeleteActions = { ...DELETE_BEHAVIOR_PRESETS[deleteBehavior] };
    }

    if(Array.isArray(formData.predicate) && formData.predicate.every(p => !!p.value)) {
      formData.predicate = formData.predicate.map(s => s.value).filter(s => !!s)
    }

    // Normalize modifications: Foundry serialises nested inputs as an object keyed by index
    if (formData.modifications && !Array.isArray(formData.modifications)) {
      formData.modifications = Object.values(formData.modifications);
    }
    // if (Array.isArray(formData.modifications)) {
    //     formData.modifications = formData.modifications.filter(m => m?.key?.trim());
    // }
  }
}

export { GrantItemForm }