const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const ACTION_COST_ICONS = {
  standard: "systems/ptu/static/images/icons/StandardAction.svg",
  rapid: "systems/ptu/static/images/icons/RapidAction.svg",
  shift: "systems/ptu/static/images/icons/ShiftAction.svg",
  free: "systems/ptu/static/images/icons/FreeAction.svg",
  extended: "systems/ptu/static/images/icons/ExtendedAction.svg",
};

export function buildActionCostIcons(actionCost) {
  if (!actionCost) return [];
  return Object.entries(ACTION_COST_ICONS)
    .filter(([key]) => actionCost[key])
    .map(([key, src]) => ({
      key,
      src,
      label: game.i18n.localize(CONFIG.PTU.data.actionCosts[key]?.label ?? key),
    }));
}

export class ActivityChoiceDialog extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ptu", "ptu-activity-choice"],
    position: { width: 380, height: "auto" },
    window: {
      resizable: false,
    },
    actions: {
      choose: ActivityChoiceDialog.#onChoose,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/activity/choice-dialog.hbs",
    },
  };

  constructor(item, options = {}) {
    super(options);
    this.item = item;
    this.chosen = null;
  }

  get title() {
    return this.item?.name ?? game.i18n.localize("PTU.Activity.Choice.Title");
  }

  async _prepareContext(_options) {
    const activities = (this.item?.visibleActivities ?? []).map(activity => {
      const freq = CONFIG.PTU.data.frequencies[activity.frequency?.type];
      const maxUses = Math.max(1, activity.frequency?.max ?? 1);
      const used = Number(activity.runtimeFlags?.used ?? 0);
      const remaining = freq?.limited ? Math.max(0, maxUses - used) : null;
      const actionCostIcons = buildActionCostIcons(activity.effectiveActionCost);

      return {
        id: activity.id,
        name: activity.displayName,
        img: activity.displayImg,
        icon: activity.metadata.icon,
        typeLabel: game.i18n.localize(activity.metadata.label),
        freqLabel: freq ? game.i18n.localize(freq.label) : "",
        remaining,
        maxUses: freq?.limited ? maxUses : null,
        onCooldown: activity.onCooldown,
        eot: Boolean(freq?.eot && (activity.runtimeFlags?.eot ?? 0) > 0),
        actionCostIcons,
        flavor: activity.description?.chatFlavor ?? "",
      };
    });

    return {
      item: this.item,
      activities,
    };
  }

  static #onChoose(_event, target) {
    const activityId = target.dataset.activityId;
    this.chosen = this.item?.system?.activities?.get(activityId) ?? null;
    this.close();
  }

  static create(item, options = {}) {
    return new Promise(resolve => {
      const dialog = new this(item, options);
      dialog.addEventListener("close", () => resolve(dialog.chosen), { once: true });
      dialog.render({ force: true });
    });
  }
}
