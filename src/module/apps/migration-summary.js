import { MigrationList } from "../migration/index.js";
import { MigrationRunner } from "../migration/runner/index.js";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

class MigrationSummary extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "migration-summary",
    position: {
      width: 400,
      height: "auto",
    },
    window: {
      title: "PTU.Migrations.Summary.Title",
    },
    actions: {
      close: MigrationSummary.#onClose,
      remigrate: MigrationSummary.#onRemigrate,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/apps/migration-summary.hbs",
    },
  };

  #isRemigrating = false;
  #troubleshoot = false;

  constructor(options = {}) {
    const existing = foundry.applications.instances.get("migration-summary");
    if (existing instanceof MigrationSummary) {
      if (options.troubleshoot !== undefined) existing.#troubleshoot = Boolean(options.troubleshoot);
      return existing;
    }
    super(options);
    this.#troubleshoot = Boolean(options.troubleshoot);
  }

  /** @override */
  get title() {
    return this.#troubleshoot
      ? game.i18n.localize("PTU.Migrations.Summary.Troubleshoot.Title")
      : game.i18n.localize("PTU.Migrations.Summary.Title");
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const latestSchemaVersion = MigrationRunner.LATEST_SCHEMA_VERSION;
    const actors = {
      successful: game.actors.filter((actor) => actor.schemaVersion === latestSchemaVersion).length,
      total: game.actors.size,
      failures: game.actors.filter((actor) => actor.schemaVersion !== latestSchemaVersion),
    };
    const items = {
      successful: game.items.filter((item) => item.schemaVersion === latestSchemaVersion || item.type === "dexentry").length,
      total: game.items.size,
      failures: game.items.filter((item) => item.schemaVersion !== latestSchemaVersion && item.type !== "dexentry"),
    };
    const canRemigrate =
      this.#troubleshoot || actors.successful < actors.total || items.successful < items.total;

    const helpResourcesText = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
      game.i18n.localize("PTU.Migrations.Summary.HelpResources"),
      { async: true }
    );

    return {
      ...context,
      options: { ...this.options, troubleshoot: this.#troubleshoot },
      systemVersion: game.system.version,
      latestSchemaVersion,
      actors,
      items,
      canRemigrate,
      helpResources: canRemigrate && !this.#isRemigrating,
      remigrateDisabled: !canRemigrate || this.#isRemigrating,
      helpResourcesText,
    };
  }

  static #onClose() {
    this.close();
  }

  static async #onRemigrate(_event, target) {
    const { LATEST_SCHEMA_VERSION, RECOMMENDED_SAFE_VERSION } = MigrationRunner;
    const lowestVersions = {
      actor: game.actors.size > 0
        ? Math.min(...game.actors.map((a) => a.schemaVersion ?? 0))
        : LATEST_SCHEMA_VERSION,
      item: game.items.size > 0
        ? Math.min(...game.items.map((a) => a.schemaVersion ?? 0))
        : LATEST_SCHEMA_VERSION,
    };
    const lowestSchemaVersion = Math.max(
      Math.min(lowestVersions.actor, lowestVersions.item),
      RECOMMENDED_SAFE_VERSION
    );

    for (const el of this.element.querySelectorAll(".docs-successful")) {
      el.textContent = "...";
    }

    this.#isRemigrating = true;
    this.#troubleshoot = false;
    target.disabled = true;
    try {
      await remigrate({ from: lowestSchemaVersion });
    } catch (error) {
      console.error("PTU | Re-migration failed:", error);
    } finally {
      this.#isRemigrating = false;
      this.render();
    }
  }
}

export { MigrationSummary };

export async function remigrate(versionRange) {
  if (!game.ready) {
    return ui.notifications.warn("PTU.Migrations.WorldNotReady", { localize: true });
  }
  if (game.user.role !== CONST.USER_ROLES.GAMEMASTER) {
    return ui.notifications.error("PTU.Migrations.OnlyGMCanUse", { localize: true });
  }

  const migrations = MigrationList.constructRange(versionRange.from, versionRange.to);
  if (migrations.length === 0 || versionRange.from < MigrationRunner.RECOMMENDED_SAFE_VERSION) {
    return ui.notifications.error(
      game.i18n.format("PTU.Migrations.OutsideSchemaRange", {
        minimum: MigrationRunner.RECOMMENDED_SAFE_VERSION,
        maximum: MigrationRunner.LATEST_SCHEMA_VERSION,
      })
    );
  }
  const runner = new MigrationRunner(migrations);
  await runner.runMigration(true);
}
