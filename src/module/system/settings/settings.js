/* --------------------------------------------------------------------- */
/*  System Setting Initialization                                        */
/* --------------------------------------------------------------------- */

import { MigrationRunner } from "../../migration/runner/index.js";
import { AutomationSettings } from "./automation.js";
import { GenerationSettings } from "./generation.js";
import { HomebrewSettings } from "./homebrew.js";
import { MetagameSettings } from "./metagame.js";
import { TypeSettings } from "./types.js";
import { VariantSettings } from "./variant.js";
import { DevelopmentSettings } from "./development.js";

export function registerSettings() {

    game.settings.registerMenu("ptu", "variant", {
        name: "PTU.Settings.Variant.Name",
        label: "PTU.Settings.Variant.Label",
        hint: "PTU.Settings.Variant.Hint",
        icon: "fas fa-book",
        type: VariantSettings,
        restricted: true
    })
    VariantSettings.registerSettings();

    game.settings.registerMenu("ptu", "automation", {
        name: "PTU.Settings.Automation.Name",
        label: "PTU.Settings.Automation.Label",
        hint: "PTU.Settings.Automation.Hint",
        icon: "fas fa-robot",
        type: AutomationSettings,
        restricted: true
    })
    AutomationSettings.registerSettings();

    game.settings.registerMenu("ptu", "generation", {
        name: "PTU.Settings.Generation.Name",
        label: "PTU.Settings.Generation.Label",
        hint: "PTU.Settings.Generation.Hint",
        icon: "fas fa-dice-d20",
        type: GenerationSettings,
        restricted: true
    })
    GenerationSettings.registerSettings();

    game.settings.registerMenu("ptu", "metagame", {
        name: "PTU.Settings.Metagame.Name",
        label: "PTU.Settings.Metagame.Label",
        hint: "PTU.Settings.Metagame.Hint",
        icon: "fas fa-gamepad",
        type: MetagameSettings,
        restricted: true
    });
    MetagameSettings.registerSettings();

    game.settings.registerMenu("ptu", "homebrew", {
        name: "PTU.Settings.Homebrew.Name",
        label: "PTU.Settings.Homebrew.Label",
        hint: "PTU.Settings.Homebrew.Hint",
        icon: "fas fa-flask",
        type: HomebrewSettings,
        restricted: true
    });
    HomebrewSettings.registerSettings();

    game.settings.registerMenu("ptu", "type", {
        name: "PTU.Settings.Type.Name",
        label: "PTU.Settings.Type.Label",
        hint: "PTU.Settings.Type.Hint",
        icon: "fas fa-shield-alt",
        type: TypeSettings,
        restricted: true
    })
    TypeSettings.registerSettings();

    game.settings.register("ptu", "devMode", {
        name: "Development Mode",
        hint: "Enables certain behavior that is undesirable for normal play, but useful for development.",
        scope: "world",
        config: true,
        type: Boolean,
        requiresReload: true
    });

    if (game.settings.get("ptu", "devMode")) {
        game.settings.registerMenu("ptu", "development", {
            name: "PTU.Settings.Development.Name",
            label: "PTU.Settings.Development.Label",
            hint: "PTU.Settings.Development.Hint",
            icon: "fas fa-cogs",
            type: DevelopmentSettings,
            restricted: true
        });
    };
    DevelopmentSettings.registerSettings();

    game.settings.register("ptu", "leagueBattle", {
        name: "League Battle Initiative",
        hint: "Sort player characters in inverted order before pokémon in combat.",
        scope: "world",
        config: false,  // Don't show in normal settings menu
        type: Boolean,
        default: false,
        onChange: async (value) => {
            // Reset and re-sort all active combats when the setting changes
            for (const combat of game.combats) {
                // Use resetAll() to clear all initiatives and trigger a re-sort
                // This is the same method used by the "Reset Initiative" button
                await combat.resetAll();
            }
        }
    });

    game.settings.register("ptu", "skipRollDialog", {
        name: "Skip roll dialog",
        hint: "Skip the roll dialog and automatically roll the dice.",
        scope: "client",
        config: true,
        type: Boolean,
        default: false
    })

    game.settings.register("ptu", "autoRollDamage", {
        name: "Auto roll damage",
        hint: "Automatically roll damage when a move is used.",
        scope: "client",
        config: true,
        type: Boolean,
        default: true
    });

    game.settings.register("ptu", "tokens.autoscale", {
        name: "Scale Tokens According to Size",
        hint: "If enabled, tokens will be scaled to 1.0 or (if belonging to a small creature) 0.6",
        scope: "world",
        config: true,
        type: Boolean,
        default: true
    });

    game.settings.register("ptu", "advancementPendingIndicator", {
        name: "PTU.Settings.User.AdvancementPendingIndicator.Name",
        hint: "PTU.Settings.User.AdvancementPendingIndicator.Hint",
        type: Boolean,
        default: true,
        scope: "user",
        config: true,
        requiresReload: true,
    })

    game.settings.register("ptu", "lowHpReminder", {
        name: "Low HP Reminder",
        hint: "Show a whispered reminder with available healing options whenever a trainer or Pokémon's HP is updated to below 50%.",
        type: Boolean,
        default: true,
        scope: "user",
        config: true,
    })

    // Session tracking: which player-owned Pokemon were interacted with this session
    game.settings.register("ptu", "session.interactedPokemon", {
        scope: "world",
        config: false,
        type: Array,
        default: []
    });

    game.settings.register("ptu", "training.lastSession", {
        scope: "client",
        config: false,
        type: Object,
        default: { trainerId: null, pokeUuids: [], trainingOption: "none" }
    })

    game.settings.register("ptu", "transferOwnershipDefaultValue", {
        name: "Transfer Ownership Preference",
        hint: "After ownership of a mon is transfered, would you like for it to also set default permissions for other players?",
        scope: "world",
        config: true,
        type: Number,
        choices: {
            [CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE]: "None",
            [CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED]: "Limited",
            [CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER]: "Observer",
            [CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER]: "Owner"
        },
        default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE,
    })

    game.settings.register("ptu", "captureDefaultPartyState", {
        name: "Capture Default Party State",
        hint: "When a pokemon is captured, should it be added to the party?",
        scope: "world",
        config: true,
        type: String,
        choices: {
            "party": "Party",
            "box": "Box",
            "available": "Available"
        },
        default: "available"
    });

    game.settings.register("ptu", "keywordJournals", {
        name: "PTU.Settings.Homebrew.KeywordJournals.Name",
        hint: "PTU.Settings.Homebrew.KeywordJournals.Hint",
        scope: "world",
        config: true,
        type: new foundry.data.fields.SetField(new foundry.data.fields.StringField()),
        default: new Set(),
        requiresReload: true
    });

    game.settings.register("ptu", "compendiumBrowserPacks", {
        name: "Compendium Browser Packs",
        hint: "Settings to exclude packs from loading.",
        scope: "world",
        config: false,
        default: {},
        type: Object,
        onChange: () => game.ptu.compendiumBrowser.initCompendiumList()
    });

    game.settings.register("ptu", "contentSetsEnabled", {
        name: "Content Sets Enabled",
        hint: "When enabled, only the highest-priority version of each item will be shown in the Compendium Browser.",
        scope: "world",
        config: false,
        default: true,
        type: Boolean,
        onChange: () => {
            game.ptu.compendiumBrowser.packLoader.reset();
            game.ptu.compendiumBrowser.initCompendiumList();
            globalThis.QuickInsert?.forceIndex();
        }
    });

    game.settings.register("ptu", "enabledContentSets", {
        name: "Enabled Content Sets",
        hint: "Which content sets are currently active.",
        scope: "world",
        config: false,
        default: {
            "blessed-and-damned": true,
            "do-porygon-dream-of-mareep": true,
            "game-of-throhs": true,
            "shadow-playtest": game.settings.get("ptu", "homebrew.shadowType"),
            "class-rework": true,
            "weather-playtest": true,
            "friendship-spirit": game.settings.get("ptu", "variant.spiritPlaytest"),
            "rework-2": true,
        },
        type: Object,
        onChange: () => {
            game.ptu.compendiumBrowser.packLoader.reset();
            game.ptu.compendiumBrowser.initCompendiumList();
            globalThis.QuickInsert?.forceIndex();
        }
    });

    game.settings.register("ptu", "compendiumBrowserSources", {
        name: "Included Sources",
        hint: "Settings to display only entries with specified sources in the compendium browser.",
        scope: "world",
        config: false,
        default: {
            ignoreAsGM: true,
            showEmptySources: true,
            showUnknownSources: true,
            sources: {}
        },
        type: Object,
        onChange: () => {
            game.ptu.compendiumBrowser.packLoader.reset();
            game.ptu.compendiumBrowser.initCompendiumList();
        }
    });

    game.settings.register("ptu", "worldNotesFolder", {
        name: "World Notes Folder ID",
        scope: "world",
        config: false,
        default: null,
        type: String,
    });

    game.settings.register("ptu", "worldSystemVersion", {
        name: "World System Version",
        scope: "world",
        config: false,
        default: game.system.version,
        type: String,
    });

    game.settings.register("ptu", "worldSchemaVersion", {
        name: "World Schema Version",
        hint: "Records the schema version for documents in the PTR system (don't modify this unless you know what you are doing).",
        scope: "world",
        config: true,
        default: MigrationRunner.MINIMUM_SAFE_VERSION,
        type: Number,
        requiresReload: true
    });

    game.settings.register("ptu", "weatherEffects", {
        name: "Weather & Global Effects",
        scope: "world",
        config: false,
        default: [],
        type: Object,
        onChange: () => {
            game.ptu.weather.updateGameState();
        }
    });








    game.settings.register("ptu", "heldItemChances", {
        name: "Held Item Generation Chances",
        scope: "world",
        config: false,
        type: Object,
        default: {}
    });

    // DO NOT DELETE THIS SETTING
    // They are required for backwards compatibility and importing of the old data
    game.settings.register("ptu", "customSpeciesData", {
        name: "Custom Species Data",
        scope: "world",
        config: false,
        type: Object,
        default: {
            data: [],
            flags: {
                init: false,
                migrated: false
            }
        }
    });
    // DO NOT DELETE THIS SETTING
    // They are required for backwards compatibility and importing of the old data
    game.settings.register("ptu", "customSpeciesBackup", {
        name: "Custom Species data backup",
        scope: "world",
        config: false,
        type: Object,
        default: []
    });












    // Move Master Settings



    game.settings.register("ptu", "customItemIconDirectory", {
        name: "Custom Item Icons Directory",
        hint: "The directory where the user can upload item image files to be used for custom items. Must end with a /",
        scope: "world",
        config: false,
        type: String,
        default: "item_icons/",
        filePicker: true,

    });

    // Always leave homebrow options at the bottom:


    game.settings.register("autoanimations", "playonDamageCore", {
        name: "Play Animation on Damage Rolls",
        hint: "Automatically play animations on damage rolls",
        scope: "world",
        config: true,
        type: Boolean,
        default: true
    })

    game.settings.register("autoanimations", "disableAEAnimations", {
        name: "Disable Active Effect Animations",
        hint: "Disable Active Effect Animations",
        scope: "world",
        config: true,
        type: Boolean,
        default: false
    })

    game.settings.register("autoanimations", "disableGrantedAuraEffects", {
        name: "Disable Granted Aura Effects",
        hint: "Disable Granted Aura Effects",
        scope: "world",
        config: true,
        type: Boolean,
        default: false
    })

    game.settings.register("autoanimations", "disableNestedEffects", {
        name: "Disable Nested Effects",
        hint: "Disable Nested Effects to save on performance",
        scope: "world",
        config: true,
        type: Boolean,
        default: false
    })

}

export function SetAccessabilityFont(enabled) {
    if (enabled) {
        document.querySelector(':root').style.setProperty('--pkmnFontStyle', 'sans-serif')
    } else {
        document.querySelector(':root').style.setProperty('--pkmnFontStyle', 'Pokemon GB')
    }
}

const debouncedReload = foundry.utils.debounce(() => window.location.reload(), 100);