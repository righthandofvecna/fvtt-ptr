import { getMinLevelFromPredicate } from "../../util/misc.js";
import { CheckModifier, PTUModifier, StatisticModifier } from "../actor/modifiers.js";
import {
  dispatchRuleHookAsync,
  extractApplyEffects,
  extractModifiers,
  extractRollSubstitutions,
} from "../rules/helpers.js";
import { PTUCheck } from "../system/check/check.js";
import { BaseActivity } from "./base.js";

const { NumberField, SchemaField } = foundry.data.fields;

export class CaptureActivity extends BaseActivity {
  static metadata = Object.freeze({
    type: "capture",
    label: "PTU.Activity.Capture.Label",
    icon: "fa-solid fa-circle-dot",
    img: "systems/ptu/static/css/images/icons/pokeball_icon.png",
  });

  static defineSchema() {
    return {
      ...super.defineSchema(),
      capture: new SchemaField({
        ac: new NumberField({ initial: null, nullable: true }),
        modifier: new NumberField({ initial: null, nullable: true }),
      }),
    };
  }

  get effectiveAc() {
    return this.capture?.ac ?? 4;
  }

  get effectiveModifier() {
    return this.capture?.modifier ?? (Number(this.item?.system?.modifier) || 0);
  }

  get effectiveThrowingRange() {
    if (this.range?.override && this.range?.value) {
      const parsed = Number(this.range.value);
      if (!Number.isNaN(parsed)) return parsed;
    }
    return this.actor?.system?.capabilities?.throwingRange ?? -1;
  }

  _buildCaptureSelectors(suffix) {
    const item = this.item;
    const actSlug = this.activitySlug;
    const selectors = [];
    if (item?.id) selectors.push(`${item.id}-${suffix}`);
    if (item?.slug) selectors.push(`${item.slug}-${suffix}`);
    if (item?.id && actSlug) selectors.push(`${item.id}-${actSlug}-${suffix}`);
    if (item?.slug && actSlug) selectors.push(`${item.slug}-${actSlug}-${suffix}`);
    return selectors;
  }

  getThrowSelectors() {
    return Array.from(new Set([
      ...this._buildCaptureSelectors("attack-roll"),
      "attack-roll",
      "pokeball-throw",
      "all",
    ]));
  }

  getCaptureRollSelectors() {
    return Array.from(new Set([
      ...this._buildCaptureSelectors("capture-roll"),
      "capture-roll",
      "capture-check",
      "all",
    ]));
  }

  getApplyCaptureDomains() {
    return Array.from(new Set([
      ...this._buildCaptureSelectors("apply-capture"),
      "apply-capture",
    ]));
  }

  async _execute(options = {}) {
    return await this.roll(options.event, options);
  }

  async roll(event = null, params = {}) {
    const actor = this.actor;
    const item = this.item;
    if (!actor || !item) return null;

    const target = params.target ?? game.user.targets.first();
    if (!target?.actor) return ui.notifications.warn("PTU.Action.CaptureNoTarget", { localize: true });
    if (target.actor.type === "character") return ui.notifications.warn("PTU.Action.CaptureWrongTarget", { localize: true });
    if (!this.validateConsumption({ notify: true })) return null;

    const selectors = this.getThrowSelectors();
    const rollOptions = [
      ...item.getRollOptions(selectors),
      ...item.getRollOptions("item"),
      ...this.getRollOptions(),
      ...(params.options ?? []),
    ];

    const action = foundry.utils.mergeObject(new StatisticModifier(item.slug, []), {
      label: item.name,
      img: this.displayImg,
      domains: selectors,
      item,
      activity: this,
      type: "pokeball",
      options: item.system.options?.value ?? [],
    });

    const context = await actor.getCheckContext({
      item,
      domains: selectors,
      statistic: action,
      target: { token: target },
      options: new Set(rollOptions),
      viewOnly: params.getFormula ?? false,
      category: "Status",
    });

    if (
      game.settings.get("ptu", "automation.failAttackIfOutOfRange")
      && typeof context.target?.distance === "number"
      && context.target.distance > this.effectiveThrowingRange
    ) {
      ui.notifications.warn("PTU.Action.AttackOutOfRange", { localize: true });
      return null;
    }

    const modifiers = [
      new PTUModifier({
        slug: "accuracy-check",
        label: "Accuracy Check",
        modifier: -this.effectiveAc,
      }),
    ];

    if (actor.system.modifiers.acBonus.total != 0) {
      modifiers.push(new PTUModifier({
        slug: "accuracy-bonus",
        label: "Accuracy Bonus",
        modifier: actor.system.modifiers.acBonus.total,
      }));
    }

    modifiers.push(
      ...extractModifiers(actor.synthetics, selectors, {
        injectables: { actor, item, activity: this },
        test: context.options,
      })
    );

    const rollContext = {
      type: "capture-throw",
      actor: context.self.actor,
      token: context.self.token,
      targets: [{ ...context.target, dc: params.dc ?? context.dc, options: context.options ?? [] }],
      item: context.self.item,
      activityId: this.id,
      activitySlug: this.activitySlug,
      domains: selectors,
      options: context.options,
    };
    if (params.getFormula) rollContext.skipDialog = true;

    await dispatchRuleHookAsync(actor.rules, "beforeRoll", { domains: selectors, rollOptions: rollContext.options });
    rollContext.substitutions = extractRollSubstitutions(actor.synthetics.rollSubstitutions, selectors, rollContext.options);

    const callback = async (...args) => {
      await this.consume();
      if (params.callback) return params.callback(...args);
      return this.rollCapture(event, args);
    };
    const roll = await PTUCheck.roll(
      new CheckModifier(game.i18n.localize("PTU.Action.CaptureRoll"), action, modifiers, rollContext.options),
      rollContext,
      event,
      callback
    );

    await dispatchRuleHookAsync(actor.rules, "afterRoll", { domains: selectors, rollOptions: rollContext.options, roll });
    return roll;
  }

  async rollCapture(event, args) {
    const roll = args[0]?.[0];
    const target = (await fromUuid(args[1]?.[0]?.token ?? ""))?.object;
    const diceResult = roll?.dice?.find(d => d.faces === 20)?.total;
    const isCrit = diceResult === 20;
    return this.rollCaptureCheck({ event, target, isCrit });
  }

  async rollCaptureCheck(params = {}) {
    const actor = this.actor;
    const item = this.item;
    if (!actor || !item) return null;

    const selectors = this.getCaptureRollSelectors();
    const target = params.target ?? game.user.targets.first();
    if (!target?.actor) return ui.notifications.warn("PTU.Action.CaptureNoTarget", { localize: true });
    if (target.actor.type === "character") return ui.notifications.warn("PTU.Action.CaptureWrongTarget", { localize: true });

    const rollOptions = [
      ...item.getRollOptions(selectors),
      ...item.getRollOptions("item"),
      ...this.getRollOptions(),
      ...(params.options ?? []),
    ];

    const action = foundry.utils.mergeObject(new StatisticModifier(item.slug, []), {
      label: item.name,
      img: this.displayImg,
      domains: selectors,
      item,
      activity: this,
      type: "pokeball",
      options: item.system.options?.value ?? [],
    });

    const context = await actor.getCheckContext({
      item,
      domains: selectors,
      statistic: action,
      target: { token: target },
      options: new Set(rollOptions),
      viewOnly: params.getFormula ?? false,
    });

    const DCModifiers = [
      new PTUModifier({
        slug: "level-modifier",
        label: "Level Modifier",
        modifier: (-(target.actor.system?.level?.current ?? 0) * 2),
      }),
      new PTUModifier({
        slug: "hp-modifier",
        label: "HP Modifier",
        modifier: (() => {
          const health = target.actor?.system?.health;
          if (!health) return 0;
          const hpPercent = health.totalPercent;
          if (Number(health.value) == 1) return 30;
          if (hpPercent > 75) return -30;
          if (hpPercent >= 50) return -15;
          if (hpPercent >= 25) return 0;
          if (hpPercent > 0) return 15;
          return 0;
        })(),
      }),
    ];

    const evolutions = target.actor.species?.system?.evolutions ?? [];
    if (evolutions.length > 1) {
      const currentEvolution = evolutions.find(e => e.slug == target.actor.species.slug);
      const currentMinLevel = getMinLevelFromPredicate(currentEvolution?.predicate);
      const remaining = new Set(evolutions.filter(e => getMinLevelFromPredicate(e.predicate) > currentMinLevel).map(x => getMinLevelFromPredicate(x.predicate))).size;
      const stageNum = new Set(evolutions.map(x => getMinLevelFromPredicate(x.predicate))).size - remaining;
      const stage = stageNum === 1 ? "1st Stage" : stageNum === 2 ? "2nd Stage" : stageNum === 3 ? "3rd Stage" : `${stageNum}th Stage`;
      if (remaining > 0) {
        DCModifiers.push(new PTUModifier({
          slug: "evolution-stage-modifier",
          label: stage,
          modifier: remaining * 5,
        }));
      }
    }

    if (target.actor.system?.shiny) {
      DCModifiers.push(new PTUModifier({ slug: "shiny-modifier", label: "Shiny Modifier", modifier: -10 }));
    }
    if (target.actor.legendary) {
      DCModifiers.push(new PTUModifier({ slug: "legendary-modifier", label: "Legendary Modifier", modifier: -30 }));
    }

    for (const condition of target.actor.conditions?.contents ?? []) {
      DCModifiers.push(new PTUModifier({
        slug: condition.slug,
        label: `${condition.name} (${condition.persistent ? "persistent condition" : "condition"})`,
        modifier: condition.persistent ? 15 : 8,
      }));
    }

    const injuries = target.actor.system.health?.injuries;
    if (injuries) {
      DCModifiers.push(new PTUModifier({ slug: "injury-modifier", label: "Injury Modifier", modifier: injuries * 5 }));
    }

    for (const stat of Object.values(target.actor.system.stats)) {
      if (stat.stage?.total < 0) {
        DCModifiers.push(new PTUModifier({
          slug: stat.slug,
          label: `${stat.label} Stage Modifier`,
          modifier: Math.abs(Number(stat.stage.total)) * 2,
        }));
      } else if (stat.stage?.total > 0) {
        DCModifiers.push(new PTUModifier({
          slug: stat.slug,
          label: `${stat.label} Stage Modifier`,
          modifier: Number(stat.stage.total) * -2,
        }));
      }
    }

    DCModifiers.push(
      ...extractModifiers(target.actor.synthetics, ["capture-dc", ...selectors], {
        injectables: { actor, item, activity: this },
        test: context.options,
      })
    );

    const DCCheck = new CheckModifier(
      game.i18n.localize("PTU.Action.CaptureDC"),
      action,
      DCModifiers,
      context.options
    );

    const advancement = game.settings.get("ptu", "variant.trainerAdvancement");
    const levelFactor = ["data-revamp", "short-track"].includes(advancement) ? 2 : advancement === "long-track" ? 0.5 : 1;

    const rollModifiers = [
      new PTUModifier({
        slug: "level-modifier",
        label: "Level Modifier",
        modifier: levelFactor * -actor.system.level.current,
      }),
      new PTUModifier({
        slug: "ball-modifier",
        label: "Pokeball Modifier",
        modifier: this.effectiveModifier,
      }),
    ];

    if (params.isCrit) {
      rollModifiers.push(new PTUModifier({
        slug: "critical-capture",
        label: game.i18n.localize("PTU.Action.CriticalCapture"),
        modifier: -10,
      }));
    }

    rollModifiers.push(
      ...extractModifiers(actor.synthetics, selectors, {
        injectables: { actor, item, activity: this },
        test: context.options,
      })
    );

    const rollContext = {
      type: "capture-calculation",
      actor: context.self.actor,
      token: context.self.token,
      targets: [{ ...context.target, dc: { slug: "capture-dc", value: 100 + DCCheck.totalModifier }, options: context.options ?? [] }],
      item: context.self.item,
      activityId: this.id,
      activitySlug: this.activitySlug,
      domains: selectors,
      options: context.options,
      captureModifier: DCCheck,
      title: game.i18n.localize("PTU.Action.CaptureCheck"),
    };
    if (params.getFormula) rollContext.skipDialog = true;

    await dispatchRuleHookAsync(actor.rules, "beforeRoll", { domains: selectors, rollOptions: rollContext.options });
    rollContext.substitutions = extractRollSubstitutions(actor.synthetics.rollSubstitutions, selectors, rollContext.options);

    const roll = await PTUCheck.roll(
      new CheckModifier(game.i18n.localize("PTU.Action.CaptureRoll"), action, rollModifiers, rollContext.options),
      rollContext,
      params.event,
      params.callback
    );

    await dispatchRuleHookAsync(actor.rules, "afterRoll", { domains: selectors, rollOptions: rollContext.options, roll });
    return roll;
  }

  async applyCapture(args) {
    const actor = this.actor;
    const item = this.item;
    if (!actor || !item) return;

    const trainers = game.users.contents.map(c => c.character).filter(c => c?.type === "character");
    if (!trainers.includes(actor)) trainers.unshift(actor);
    else trainers.unshift(trainers.splice(trainers.indexOf(actor), 1)[0]);

    await foundry.applications.api.DialogV2.wait({
      window: { title: game.i18n.localize("PTU.Dialog.CaptureSuccess.Title") },
      content: await foundry.applications.handlebars.renderTemplate("systems/ptu/static/templates/apps/capture-success.hbs", {
        trainers,
        locationOptions: CONFIG.PTU.data.capture.locationOptions,
        location: game.settings.get("ptu", "captureDefaultPartyState") || "party",
      }),
      rejectClose: false,
      buttons: [
        {
          action: "submit",
          icon: "fas fa-check",
          label: game.i18n.localize("PTU.Dialog.CaptureSuccess.Submit"),
          default: true,
          callback: async (_event, _button, dialog) => {
            const formData = Array.from(dialog.element.querySelectorAll("select")).reduce((obj, select) => {
              obj[select.name] = select.value;
              return obj;
            }, {});

            const trainer = game.actors.get(formData.trainer);
            if (!trainer) return ui.notifications.error("PTU.Dialog.CaptureSuccess.TrainerNotFound", { localize: true });

            const user = game.users.find(u => u.character?.id === trainer.id);
            if (!user) return ui.notifications.error("PTU.Dialog.CaptureSuccess.UserNotFound", { localize: true });

            const location = formData.location;
            if (!["party", "box", "available"].includes(location)) return ui.notifications.error("PTU.Dialog.CaptureSuccess.LocationNotFound", { localize: true });

            const pokemon = await fromUuid(args.targets[0].actor);
            if (!pokemon) return ui.notifications.error("PTU.Dialog.CaptureSuccess.PokemonNotFound", { localize: true });

            const trainerFolder = trainer.folder;
            let targetFolderId = trainerFolder?.id;
            if (location !== "available" && trainerFolder) {
              const subFolderName = location === "party" ? "Party" : "Box";
              let subFolder = trainerFolder.children?.find(c => c.folder.name === subFolderName)?.folder;
              if (!subFolder) {
                subFolder = await Folder.create({ name: subFolderName, type: "Actor", folder: trainerFolder.id });
              }
              targetFolderId = subFolder.id;
            }

            const pokemonUpdateData = {
              _id: pokemon.id,
              ownership: {
                default: game.settings.get("ptu", "transferOwnershipDefaultValue") || CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE,
                [user.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER,
              },
              "system.pokeball": item.name,
              "system.boss.is": false,
              "system.boss.turns": 1,
              "system.boss.bars": 0,
              folder: targetFolderId,
            };
            if (location !== "available") {
              pokemonUpdateData["flags.ptu.party"] = {
                trainer: trainer.id,
                boxed: location === "box",
              };
            }

            const docsToUpdate = [pokemonUpdateData];
            const speciesSlug = pokemon.species?.slug;
            if (speciesSlug) {
              docsToUpdate.push({
                _id: trainer.id,
                "system.dex": {
                  seen: trainer.system.dex.seen.filter(s => s !== speciesSlug),
                  owned: [...trainer.system.dex.owned.filter(s => s !== speciesSlug), speciesSlug],
                },
              });
            }

            await Actor.updateDocuments(docsToUpdate);

            const pokemonBossItems = pokemon.items.filter(i => i.system?.keywords?.includes("Boss"));
            if (pokemonBossItems.length > 0) {
              await pokemon.deleteEmbeddedDocuments("Item", pokemonBossItems.map(i => i.id));
            }

            const applyDomains = this.getApplyCaptureDomains();
            const rollOptions = [
              ...trainer.getRollOptions(applyDomains),
              ...pokemon.getSelfRollOptions("target"),
              ...this.getRollOptions(),
            ];
            const captureEffects = await extractApplyEffects({
              affects: "target",
              origin: trainer,
              target: pokemon,
              item,
              activity: this,
              domains: applyDomains,
              options: rollOptions,
            });
            if (captureEffects.length > 0) {
              await pokemon.createEmbeddedDocuments("Item", captureEffects, { render: false });
              pokemon.sheet?.render?.();
            }

            const targetFolder = targetFolderId ? game.folders.get(targetFolderId) : null;
            await ChatMessage.create({
              content: `<span class="statements">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(game.i18n.format("PTU.Dialog.CaptureSuccess.ChatMessage", { pokemon: pokemon.link, trainer: trainer.link, location: targetFolder?.link ?? location }), { async: true })}</span>`,
              speaker: ChatMessage.getSpeaker({ actor: trainer }),
            });
          },
        },
        {
          action: "cancel",
          icon: "fas fa-times",
          label: game.i18n.localize("PTU.Dialog.CaptureSuccess.Cancel"),
        },
      ],
      render: (_event, dialog) => {
        const trainerSelect = dialog.element.querySelector("select[name='trainer']");
        if (!trainerSelect) return;
        const applyTrainerStyle = () => {
          const styleValue = trainerSelect.options[trainerSelect.selectedIndex]?.dataset.style;
          trainerSelect.style.setProperty("--trainer-img", styleValue ?? "");
        };
        trainerSelect.addEventListener("change", applyTrainerStyle);
        applyTrainerStyle();
      },
    });
  }
}
