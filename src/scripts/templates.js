export function registerTemplates() {
  return foundry.applications.handlebars.loadTemplates([

    // Actor Sheet Partials
    // "systems/ptu/templates/partials/active-effects.hbs",
    "systems/ptu/static/templates/partials/mod-field.hbs",
    "systems/ptu/static/templates/partials/item-display-partial.hbs",

    // Item Sheet Partials
    "systems/ptu/static/templates/partials/rules/rule-partial.hbs",
    "systems/ptu/static/templates/partials/rules/rules-list.hbs",
    "systems/ptu/static/templates/partials/rules/rule-warnings.hbs",
    "systems/ptu/static/templates/partials/species-item-partial.hbs",
    "systems/ptu/static/templates/partials/item-frequency-partial.hbs",
    "systems/ptu/static/templates/partials/dev-automation.hbs",

    // Rule Element Dialog
    "systems/ptu/static/templates/apps/rule-element-dialog.hbs",

    // Activity Templates
    "systems/ptu/static/templates/activity/choice-dialog.hbs",
    "systems/ptu/static/templates/activity/identity.hbs",
    "systems/ptu/static/templates/activity/activation.hbs",
    "systems/ptu/static/templates/activity/effect.hbs",

    // Item Sheet V2 Templates
    "systems/ptu/static/templates/item-v2/header.hbs",
    "systems/ptu/static/templates/item-v2/overview.hbs",
    "systems/ptu/static/templates/item-v2/details.hbs",
    "systems/ptu/static/templates/item-v2/activities.hbs",
    "systems/ptu/static/templates/item-v2/rules.hbs",
    "systems/ptu/static/templates/item-v2/details/_frequency.hbs",
    "systems/ptu/static/templates/item-v2/details/_common.hbs",
    "systems/ptu/static/templates/item-v2/details/move.hbs",
    "systems/ptu/static/templates/item-v2/details/feat.hbs",
    "systems/ptu/static/templates/item-v2/details/edge.hbs",
    "systems/ptu/static/templates/item-v2/details/pokeedge.hbs",
    "systems/ptu/static/templates/item-v2/details/ability.hbs",
    "systems/ptu/static/templates/item-v2/details/capability.hbs",
    "systems/ptu/static/templates/item-v2/details/contestmove.hbs",
    "systems/ptu/static/templates/item-v2/details/spiritaction.hbs",
    "systems/ptu/static/templates/item-v2/details/item.hbs",
    "systems/ptu/static/templates/item-v2/details/effect.hbs",
    "systems/ptu/static/templates/item-v2/details/condition.hbs",
    "systems/ptu/static/templates/item-v2/details/recipe.hbs",
    "systems/ptu/static/templates/item-v2/details/reference.hbs",
    "systems/ptu/static/templates/item-v2/details/dexentry.hbs",

    // Species Sheet V2 Templates
    "systems/ptu/static/templates/species-v2/header.hbs",
    "systems/ptu/static/templates/species-v2/overview.hbs",
    "systems/ptu/static/templates/species-v2/capabilities.hbs",
    "systems/ptu/static/templates/species-v2/evolutions.hbs",
    "systems/ptu/static/templates/species-v2/moves.hbs",
    "systems/ptu/static/templates/species-v2/abilities.hbs",
    "systems/ptu/static/templates/species-v2/held-items.hbs",

    // Actor Sheet V2 Templates
    "systems/ptu/static/templates/actor-v2/sidebar.hbs",
    "systems/ptu/static/templates/actor-v2/tabs.hbs",
    "systems/ptu/static/templates/actor-v2/partials/_activities.hbs",
    "systems/ptu/static/templates/actor-v2/partials/_item-row.hbs",
    "systems/ptu/static/templates/actor-v2/partials/_type-pills.hbs",
    "systems/ptu/static/templates/actor-v2/tabs/stats.hbs",
    "systems/ptu/static/templates/actor-v2/tabs/moves.hbs",
    "systems/ptu/static/templates/actor-v2/tabs/features.hbs",
    "systems/ptu/static/templates/actor-v2/tabs/inventory.hbs",
    "systems/ptu/static/templates/actor-v2/tabs/spirit.hbs",
    "systems/ptu/static/templates/actor-v2/tabs/contests.hbs",
    "systems/ptu/static/templates/actor-v2/tabs/effects.hbs",
    "systems/ptu/static/templates/actor-v2/tabs/details.hbs",

    // Token Panel partials
    "systems/ptu/static/templates/partials/token-panel/tab-strip-tabs-partial.hbs",
    "systems/ptu/static/templates/partials/token-panel/items-body-partial.hbs",
    "systems/ptu/static/templates/partials/token-panel/status-blocks-partial.hbs",

    // Token Sheet partials
    "systems/ptu/static/templates/config/token/appearance-partial.hbs",
    "systems/ptu/static/templates/config/token/identity-partial.hbs",

    "systems/ptu/static/templates/apps/compendium-browser/filters.hbs",
    "systems/ptu/static/templates/apps/compendium-browser/browser-settings.hbs",

    // GitHub Sync
    "systems/ptu/static/templates/apps/github-sync.hbs",
    // Chat templates
    "systems/ptu/static/templates/chat/reminder.hbs",
    // Item rule templates
    "systems/ptu/static/templates/item/rules/reminder.hbs",

    // Charactermancer Partials
    // "systems/ptu/templates/partials/charactermancer-evolution-partial.hbs",
    // "/systems/ptu/templates/partials/charactermancer/stat-block-partial.hbs"
  ]);
};