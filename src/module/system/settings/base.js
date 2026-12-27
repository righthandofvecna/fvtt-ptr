const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

class PTUSettingsMenu extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["ptu-settings-menu"],
    position: {
      width: 550,
      height: "auto",
    },
    window: {
      resizable: false,
    },
    form: {
      handler: PTUSettingsMenu.#onSubmitForm,
      submitOnChange: true,
      closeOnSubmit: false,
    },
    actions: {
      reset: PTUSettingsMenu.#onResetAction,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/config/settings/menu.hbs",
    },
  };

  constructor(options = {}) {
    const id = `${new.target.namespace}-settings`;
    const title = `PTU.Settings.${new.target.namespace.titleCase()}.Name`;
    super({ ...options, id, window: { ...options.window, title } });
    this.cache = {};
  }

  static get namespace() {
    return "";
  }

  static get prefix() {
    return `${this.namespace}.`;
  }

  get namespace() {
    return this.constructor.namespace;
  }

  get prefix() {
    return this.constructor.prefix;
  }

  static get SETTINGS() {
    return [];
  }

  static get settings() {
    return {};
  }

  static registerSettings() {
    const settings = this.settings;
    for (const setting of this.SETTINGS) {
      game.settings.register("ptu", `${this.prefix}${setting}`, {
        ...settings[setting],
        scope: settings[setting].scope ?? "world",
        config: false,
      });
    }
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const settings = this.constructor.settings;
    return {
      ...context,
      settings: settingsToSheetData(settings, this.cache, this.prefix),
      instructions: `PTU.Settings.${this.namespace.titleCase()}.Hint`,
    };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    wireFilePickers(this.element);
  }

  static #onResetAction(event) {
    return this._onReset(event);
  }

  async _onReset(event) {
    event.preventDefault();
    const settings = this.constructor.settings;
    for (const key of this.constructor.SETTINGS) {
      this.cache[key] = settings[key].default;
    }
    return this.render();
  }

  static async #onSubmitForm(event, form, formData) {
    return this._updateObject(event, formData.object);
  }

  async _updateObject(event, data) {
    let requiresClientReload = false;
    let requiresWorldReload = false;
    const settings = this.constructor.settings;
    for (const key of this.constructor.SETTINGS) {
      if (settings[key]?.hidden) continue;
      const settingKey = `${this.prefix}${key}`;
      const value = data[key];
      this.cache[key] = value;
      if (event.type === "submit") {
        const current = game.settings.get("ptu", settingKey);
        if (current === value) continue;

        requiresClientReload ||= settings[key].scope === "client" && Boolean(settings[key].requiresReload);
        requiresWorldReload ||= settings[key].scope !== "client" && Boolean(settings[key].requiresReload);
        await game.settings.set("ptu", settingKey, value);
      }
    }
    if (requiresClientReload || requiresWorldReload) {
      foundry.applications.settings.SettingsConfig.reloadConfirm({ world: requiresWorldReload });
    }

    if (event.type === "submit") {
      this.close();
    } else {
      this.render();
    }
  }
}

function settingsToSheetData(settings, cache, prefix = "") {
  return Object.entries(settings).filter(([, setting]) => !setting.hidden).reduce((result, [key, setting]) => {
    const lookupKey = `${prefix}${key}`;
    const value = key in cache ? cache[key] : game.settings.get("ptu", lookupKey);
    cache[key] = value;
    result[key] = {
      ...setting,
      key,
      value,
      isSelect: Boolean(setting.choices),
      isCheckbox: setting.type === Boolean,
      isText: setting.type === String,
      isNumber: setting.type === Number,
      filepicker: setting.type === String && setting.filePicker,
    };

    return result;
  }, {});
}

function wireFilePickers(root) {
  for (const button of root.querySelectorAll("button.file-picker")) {
    const target = button.dataset.target;
    const input = target ? root.querySelector(`input[name="${target}"]`) : null;
    button.addEventListener("click", () => {
      new foundry.applications.apps.FilePicker.implementation({
        type: button.dataset.type ?? "image",
        current: input?.value ?? "",
        callback: (path) => {
          if (!input) return;
          input.value = path;
          input.dispatchEvent(new Event("change", { bubbles: true }));
        },
      }).render({ force: true });
    });
  }
}

export { PTUSettingsMenu, settingsToSheetData, wireFilePickers };
