import { typeEffectiveness } from "../../../scripts/config/data/effectiveness.js";
import { attachTypeMatrixHighlights, prepareTypeMatrixContext } from "../../apps/type-matrix.js";
import { PTUSettingsMenu, wireFilePickers } from "./base.js";

const { DialogV2 } = foundry.applications.api;

const NEXT_EFFECTIVENESS = { 0: 0.5, 0.5: 1, 1: 2, 2: 2 };
const PREV_EFFECTIVENESS = { 2: 1, 1: 0.5, 0.5: 0, 0: 0 };

const TypeSettingsConfig = {
  typeEffectiveness: {
    name: "PTU.Settings.Type.TypeEffectiveness.Name",
    hint: "PTU.Settings.Type.TypeEffectiveness.Hint",
    type: Object,
    default: typeEffectiveness,
  },
};

export class TypeSettings extends PTUSettingsMenu {
  static namespace = "type";

  static DEFAULT_OPTIONS = {
    position: {
      width: 820,
      height: 920,
    },
    window: {
      resizable: true,
    },
    actions: {
      add: TypeSettings.#onAddType,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/config/settings/types.hbs",
    },
  };

  static get settings() {
    return TypeSettingsConfig;
  }

  static get SETTINGS() {
    return Object.keys(TypeSettingsConfig);
  }

  /** @override */
  async _prepareContext(options) {
    const data = await super._prepareContext(options);

    if (this.cache.types === undefined) {
      this.cache.types = game.settings.get("ptu", "type.typeEffectiveness") || this.constructor.settings.typeEffectiveness.default;
    }

    return {
      ...data,
      ...prepareTypeMatrixContext(this.cache.types),
    };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;

    attachTypeMatrixHighlights(html);

    const cycleEffectiveness = (map) => (event) => {
      event.preventDefault();
      const { offensive, defensive } = event.currentTarget.dataset;
      if (!offensive || !defensive) return;

      this.#updateTypes((types) => {
        const current = types[defensive].effectiveness[offensive];
        const next = map[current];
        if (next !== undefined && next !== current) {
          types[defensive].effectiveness[offensive] = next;
        }
      });
    };

    for (const cell of html.querySelectorAll(".type")) {
      cell.addEventListener("click", cycleEffectiveness(NEXT_EFFECTIVENESS));
      cell.addEventListener("contextmenu", cycleEffectiveness(PREV_EFFECTIVENESS));
    }

    for (const el of html.querySelectorAll(".type[data-type]")) {
      el.addEventListener("dblclick", async (event) => {
        event.preventDefault();
        const type = event.currentTarget.dataset.type;
        const typeData = this.cache.types[type];
        await this.createTypeDialog({
          barImg: typeData.images.bar,
          iconImg: typeData.images.icon,
          name: type,
        }, true);
      });
    }
  }

  static #onAddType() {
    return this.createTypeDialog();
  }

  #updateTypes(mutator) {
    const types = foundry.utils.duplicate(this.cache.types);
    mutator(types);
    if (!foundry.utils.equals(this.cache.types, types)) {
      this.cache.types = types;
      this.render();
    }
  }

  /** @override */
  async _onReset(event) {
    event.preventDefault();
    const confirmed = await DialogV2.confirm({
      window: { title: game.i18n.localize("PTU.Settings.Type.Reset.Title") },
      content: game.i18n.localize("PTU.Settings.Type.Reset.Content"),
      rejectClose: false,
    });
    if (confirmed) {
      this.cache.types = this.constructor.settings.typeEffectiveness.default;
      this.render();
    }
  }

  /** @override */
  async _updateObject(event) {
    if (event.type === "submit") {
      const current = game.settings.get("ptu", "type.typeEffectiveness");
      if (!foundry.utils.equals(current, this.cache.types)) {
        await game.settings.set("ptu", "type.typeEffectiveness", this.cache.types);
        foundry.applications.settings.SettingsConfig.reloadConfirm({ world: true });
      }
      this.close();
    } else {
      this.render();
    }
  }

  async createTypeDialog(typeData, exists = false) {
    if (typeData?.name === "Untyped") return;

    const buttons = [
      {
        action: "submit",
        icon: "fas fa-check",
        label: game.i18n.localize("PTU.Settings.Type.Submit"),
        callback: (_event, _button, dialog) => {
          const formData = {};
          for (const input of dialog.element.querySelectorAll("input")) {
            formData[input.name] = input.value;
          }

          this.#updateTypes((types) => {
            if (exists) {
              types[typeData.name].images = {
                bar: formData.barImg,
                icon: formData.iconImg,
              };
              return;
            }
            const newName = formData.name.titleCase();
            types[newName] = {
              images: {
                bar: formData.barImg,
                icon: formData.iconImg,
              },
              effectiveness: foundry.utils.duplicate(types.Untyped.effectiveness),
            };
            for (const type of Object.keys(types)) {
              types[type].effectiveness[newName] = 1;
            }
            const untyped = foundry.utils.duplicate(types.Untyped);
            delete types.Untyped;
            types.Untyped = untyped;
          });
        },
      },
    ];

    if (exists && this.constructor.settings.typeEffectiveness.default[typeData.name] === undefined) {
      buttons.push({
        action: "delete",
        icon: "fas fa-trash",
        label: game.i18n.localize("PTU.Settings.Type.Delete.Label"),
        callback: async () => {
          const confirmed = await DialogV2.confirm({
            window: { title: game.i18n.localize("PTU.Settings.Type.Delete.Title") },
            content: game.i18n.localize("PTU.Settings.Type.Delete.Content"),
            rejectClose: false,
          });
          if (!confirmed) return;
          this.#updateTypes((types) => {
            delete types[typeData.name];
            for (const type of Object.keys(types)) {
              delete types[type].effectiveness[typeData.name];
            }
          });
        },
      });
    }

    buttons.push({
      action: "cancel",
      icon: "fas fa-times",
      label: game.i18n.localize("DIALOG.DeleteItem.Cancel"),
      default: true,
    });

    const content = await foundry.applications.handlebars.renderTemplate(
      "systems/ptu/static/templates/config/settings/add-type.hbs",
      { ...typeData, exists }
    );

    return DialogV2.wait({
      window: {
        title: exists
          ? game.i18n.localize("PTU.Settings.AddType.ExistsLabel")
          : game.i18n.localize("PTU.Settings.AddType.Label"),
      },
      content,
      buttons,
      rejectClose: false,
      render: (_event, dialog) => wireFilePickers(dialog.element),
    });
  }
}
