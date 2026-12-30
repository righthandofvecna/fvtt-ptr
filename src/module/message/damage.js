import { dispatchReminders, dispatchRuleHookAsync, extractApplyEffects, extractEphemeralEffects, extractHealOnDamageDealt } from "../rules/helpers.js";
import { applyPostAttackEffects, buildItemDomains, createEffectsAndNotify, stampLinkedGroup } from "../rules/pipeline.js";
import { DamageRoll } from "../system/damage/roll.js";
import {
  combineStrikeOutcomes,
  doubleStrikeRollIndex,
  tripleStrikeRollIndex,
  summarizeStrikes,
} from "../system/damage/double-strike.js";
import { uuidToKey } from "../../util/misc.js";
import { ChatMessagePTU } from "./base.js";

class DamageMessagePTU extends ChatMessagePTU {

  get outcomes() {
    return this.flags?.ptu?.context?.outcomes ?? null;
  }

  async renderDamageHTML($html) {
    const outcomes = this.outcomes;
    if (this.isMultiStrike) this._renderDoubleStrikeRolls($html);
    if (!outcomes) return await this._renderNoneTargetDamage($html);

    if (!this.isMultiStrike && Object.values(this.outcomes).some(o => o == "crit-hit")) {
      const $el = $html.find(".dice-shadow.crit");
      if ($el.hasClass("hidden")) $el.removeClass("hidden");
    }

    return await this._renderTargetDamage($html);
  }

  get isDoubleStrike() {
    return !!this.flags?.ptu?.context?.doubleStrike;
  }

  get isTripleStrike() {
    return !!this.flags?.ptu?.context?.tripleStrike;
  }

  get isMultiStrike() {
    return this.isDoubleStrike || this.isTripleStrike;
  }

  /**
     * Only show the Double/Triple Strike damage rolls that are relevant to the current (per-strike) target outcomes.
     */
  _renderDoubleStrikeRolls($html) {
    if (!this.outcomes) return $html;
    const targets = (this.targetsData ??= this.targets) ?? [];
    if (targets.length === 0) return $html;

    const used = new Set();
    for (const target of targets) {
      const summary = summarizeStrikes(target.strikes, target.outcome);
      if (summary.hits > 0) {
        used.add(this.isTripleStrike ? tripleStrikeRollIndex(summary) : doubleStrikeRollIndex(summary));
      }
    }
    if (used.size === 0) used.add(0);

    const showAll = game.settings.get("ptu", "metagame.alwaysShowCrits") === true;
    $html.find(".dice-shadow[data-double-strike-index]").each((_, el) => {
      const index = Number(el.dataset.doubleStrikeIndex);
      el.classList.toggle("hidden", !(showAll || used.has(index)));
    });
    return $html;
  }

  async _renderNoneTargetDamage($html) {
    if (this.flags?.ptu?.context?.damageApplied === true) return $html;

    const $last = $html.find(".dice-roll").last();
    const $parent = $last.parent();

    const $content = $("<div></div>")
      .addClass("flavor-text")
      .addClass("pb-1")
      .addClass("pt-1")
      .append(
        $("<div></div>")
          .addClass("message-buttons")
          .append(
            $("<button></button>")
              .addClass("button")
              .attr("mode", "full")
              .attr("title", game.i18n.localize("PTU.Action.Apply"))
              .text(game.i18n.localize("PTU.Action.Apply"))
              .prepend(
                $("<i></i>")
                  .addClass("fas fa-heart-broken")
              )
              .click(async (event) => {
                event.preventDefault();
                const $el = $(event.currentTarget);
                const mode = $el.data("mode");

                const targets = (() => {
                  if (this.targets) return this.targetsData ??= this.targets;
                  return this.targetsData ??= game.user.targets.size > 0 ? [...game.user.targets] : (canvas.tokens.controlled ?? []);
                })();
                return applyDamageFromMessage({ message: this, targets, mode, promptModifier: event.shiftKey })
              })
          )
      );

    $parent.append($content);

    return $html;
  }

  async _renderTargetDamage($html) {
    if (!this.targets?.length) return $html;

    const $content = $html.find(".message-content");

    this.targetsData ??= this.targets;

    const damageHTML = await foundry.applications.handlebars.renderTemplate("systems/ptu/static/templates/chat/damage/damage-selector.hbs", { targets: this.targetsData });

    const $headerSpan = $("<span></span>")
      .addClass("flavor-text")
      .append(
        $("<div></div>")
          .addClass("header-bar")
          .addClass("pb-1")
          .addClass("pt-1")
          .append(
            $("<h3></h3>")
              .addClass("action sub-action")
              .text(game.i18n.localize("PTU.Action.DamageSelector"))
              .css("color", "white")
          )
      )

    const $damageContent = $("<div></div>")
      .addClass("damage-content")
      .html(damageHTML);

    this._applyListeners($damageContent);

    $content.append([$headerSpan, $damageContent]);

    return $html;
  }

  async _updateSelectors() {
    const $damageContent = this.element.find(".damage-content");
    const damageHTML = await foundry.applications.handlebars.renderTemplate("systems/ptu/static/templates/chat/damage/damage-selector.hbs", { targets: this.targetsData });
    $damageContent.html(damageHTML);

    this._applyListeners($damageContent);
  }

  _applyListeners($html) {
    $html.find(".mon-list-item").each((i, el) => {
      const $el = $(el);
      if ($el.hasClass("disabled")) return;

      // Double Strike: toggle the outcome of a single strike
      $el.find("i[data-strike]").click(async (event) => {
        const uuid = $el.data("uuid");
        const target = this.targetsData.find(t => t.actor.uuid === uuid);
        if (!target || !Array.isArray(target.strikes)) return;

        const $icon = $(event.currentTarget);
        const index = Number($icon.data("strike"));
        const isActive = !$icon.hasClass("fa-times-circle");
        const strikes = [...target.strikes];
        if ($icon.closest(".crit").length > 0) strikes[index] = isActive ? "hit" : "crit-hit";
        else strikes[index] = isActive ? "miss" : "hit";

        target.strikes = strikes;
        target.outcome = combineStrikeOutcomes(strikes);
        const targetKey = uuidToKey(target.token.uuid);
        await this.update({
          [`flags.ptu.context.strikeOutcomes.${targetKey}`]: strikes,
          [`flags.ptu.context.outcomes.${targetKey}`]: target.outcome,
        })
      })

      $el.find(".hit .fa-certificate:not([data-strike])").click(async () => {
        const uuid = $el.data("uuid");
        const target = this.targetsData.find(t => t.actor.uuid === uuid);
        if (!target) return;
        target.outcome = "miss";
        await this.update({
          [`flags.ptu.context.outcomes.${uuidToKey(target.token.uuid)}`]: "miss",
        })
      })
      $el.find(".crit .fa-crosshairs:not([data-strike])").click(async () => {
        const uuid = $el.data("uuid");
        const target = this.targetsData.find(t => t.actor.uuid === uuid);
        if (!target) return;
        target.outcome = "hit";
        await this.update({
          [`flags.ptu.context.outcomes.${uuidToKey(target.token.uuid)}`]: "hit",
        })
      })
      $el.find(".hit .fa-times-circle:not([data-strike])").click(async () => {
        const uuid = $el.data("uuid");
        const target = this.targetsData.find(t => t.actor.uuid === uuid);
        if (!target) return;
        target.outcome = "hit";
        await this.update({
          [`flags.ptu.context.outcomes.${uuidToKey(target.token.uuid)}`]: "hit",
        })
      })
      $el.find(".crit .fa-times-circle:not([data-strike])").click(async () => {
        const uuid = $el.data("uuid");
        const target = this.targetsData.find(t => t.actor.uuid === uuid);
        if (!target) return;
        target.outcome = "crit-hit";
        await this.update({
          [`flags.ptu.context.outcomes.${uuidToKey(target.token.uuid)}`]: "crit-hit",
        })
      })

      $el.find(".tooltip").tooltipster({
        theme: `tooltipster-shadow ball-themes ball-theme-default`
      })
    });
    $html.find(".button").click(async (event) => {
      event.preventDefault();
    });

    $html.find(".applicators i.tooltip").click(async (event) => {
      event.preventDefault();
      const $el = $(event.currentTarget);
      const uuid = $el.closest(".mon-list-item[data-uuid]").data("uuid");
      const mode = $el.data("mode");

      const target = this.targetsData.find(t => t.actor.uuid === uuid);
      if (!target) return;
      if (target.outcome === "miss" || target.outcome === "crit-miss") return ui.notifications.info(game.i18n.localize("PTU.Notifications.CannotApplyOnMiss"));

      return applyDamageFromMessage({ message: this, targets: [target], mode, promptModifier: event.shiftKey })
    });

    $html.find(".message-buttons .button[data-mode]").click(async (event) => {
      event.preventDefault();
      const $el = $(event.currentTarget);
      const mode = $el.data("mode");

      const targets = this.targetsData.filter(target => target.outcome !== "miss" && target.outcome !== "crit-miss");
      return applyDamageFromMessage({ message: this, targets, mode, promptModifier: event.shiftKey })
    });
  }
}

async function applyDamageFromMessage({ message, targets, mode = "full", addend = 0, promptModifier = false, skipIWR = false }) {
  if (promptModifier) return shiftAdjustDamage(message, targets, mode);

  const [effectiveness, multiplier] = getMAFromMode(mode);

  const originAttackOptions = message.flags.ptu.attack ?? {};
  const originActor = await fromUuid(originAttackOptions.actor);
  const originItem = originActor?.items.get(originAttackOptions.id) ?? originActor?.system?.attacks?.get(originAttackOptions.id) ?? null;
  const activity = originAttackOptions.activityId
    ? originItem?.system?.activities?.get(originAttackOptions.activityId) ?? message.activity
    : message.activity;

  const baseMessageOptions = message.flags.ptu.context?.options ?? [];
  const messageRollOptions = activity
    ? Array.from(new Set([...baseMessageOptions, ...activity.getRollOptions()]))
    : baseMessageOptions;
  const originRollOptions = messageRollOptions
    .filter(o => o.startsWith("self:"))
    .map(o => o.replace(/^self/, "origin"));

  // One shared group ID for all linked effects from this single damage application.
  const linkedGroupId = foundry.utils.randomID();

  let totalActualDamageDealt = 0;
  const processedTargets = [];
  const faintedTargets = [];

  // Build domains that cover both -damage-received AND -apply-effects selectors, so ApplyEffect
  // rule elements registered under either suffix are found during damage application.
  const itemDomainsReceived = buildItemDomains(originItem, "damage-received", activity);
  const itemDomainsApplyEffects = buildItemDomains(originItem, "apply-effects", activity);
  const itemDomainsDealt = buildItemDomains(originItem, "damage-dealt", activity);
  const targetDomains = [
    "damage-received",
    "apply-effects",
    ...itemDomainsReceived,
    ...itemDomainsApplyEffects,
  ];

  for (const token of targets) {
    if (!token.actor) continue;

    const rollIndex = message.flags.ptu.context?.tripleStrike
      ? tripleStrikeRollIndex(summarizeStrikes(token.strikes, token.outcome))
      : message.flags.ptu.context?.doubleStrike
        ? doubleStrikeRollIndex(summarizeStrikes(token.strikes, token.outcome))
        : token.outcome == "crit-hit" ? 1 : 0;

    const roll = message.rolls.at(rollIndex);
    if (!(roll instanceof DamageRoll)) return ui.notifications.error(game.i18n.localize("PTU.Notifications.InvalidRoll"));

    const damage = {
      total: (multiplier * roll.total) + addend,
      totalCritImmune: (multiplier * roll.critImmuneTotal) + addend,
    }

    const ephemeralEffects = [
      ...await extractEphemeralEffects({
        affects: "target",
        origin: message.actor,
        target: token.actor,
        item: message.item,
        activity,
        domains: targetDomains,
        options: messageRollOptions
      }),
      // Ephemeral Effects on the target that it wishes to apply to itself
      // F.e. Type Brace
      ...await extractEphemeralEffects({
        affects: "origin",
        origin: message.actor,
        target: token.actor,
        item: message.item,
        activity,
        domains: targetDomains,
        options: messageRollOptions
      })
    ];

    const contextClone = token.actor.getContextualClone(originRollOptions, ephemeralEffects);
    const applicationRollOptions = new Set([
      ...messageRollOptions.filter(o => !/^(?:self|target):/.test(o)),
      ...originRollOptions,
      ...contextClone.getSelfRollOptions()
    ]);

    const preHp = token.actor.system.health?.value ?? 0;
    const hpDamage = await contextClone.applyDamage({
      damage,
      token,
      item: message.item,
      activity,
      effectiveness,
      rollOptions: applicationRollOptions,
      skipIWR
    });
    const postHp = token.actor.system.health?.value ?? 0;
    if (preHp > 0 && postHp <= 0) {
      faintedTargets.push({ actor: token.actor, rollOptions: applicationRollOptions });
    }
    totalActualDamageDealt += Math.max(0, hpDamage ?? 0);

    processedTargets.push({ actor: token.actor, createOn: contextClone, outcome: token.outcome });
  }

  // Apply effects and fire reminders via shared pipeline.
  await applyPostAttackEffects({
    origin: message.actor,
    item: message.item,
    activity,
    targets: processedTargets,
    targetDomains,
    originDomains: ["damage-dealt", "apply-effects", ...itemDomainsDealt, ...itemDomainsApplyEffects],
    messageOptions: messageRollOptions,
    roll: Number(message.flags.ptu.context.accuracyRollResult ?? 0),
    linkedGroupId,
  });

  for (const fainted of faintedTargets) {
    const context = {
      origin: message.actor,
      target: fainted.actor,
      item: message.item,
      activity,
      rollOptions: fainted.rollOptions,
    };
    await dispatchRuleHookAsync(fainted.actor.rules, "onFaint", { ...context, role: "target" });
    if (message.actor) {
      const faintTargetEffects = await extractApplyEffects({
        affects: "target",
        origin: message.actor,
        target: fainted.actor,
        item: message.item,
        activity,
        domains: ["faint"],
        options: fainted.rollOptions,
      });
      for (const e of faintTargetEffects) {
        foundry.utils.setProperty(e, "flags.ptu.originActorUUID", message.actor.uuid);
      }
      stampLinkedGroup(faintTargetEffects, linkedGroupId);
      if (faintTargetEffects.length > 0) {
        await createEffectsAndNotify(fainted.actor, faintTargetEffects);
      }
    }
    await dispatchReminders({
      affects: "target",
      origin: message.actor,
      target: fainted.actor,
      item: message.item,
      activity,
      domains: ["faint"],
      options: fainted.rollOptions,
    });
    if (message.actor && message.actor.uuid !== fainted.actor.uuid) {
      await dispatchRuleHookAsync(message.actor.rules, "onFaint", { ...context, role: "origin" });
      const faintOriginEffects = await extractApplyEffects({
        affects: "origin",
        origin: message.actor,
        target: fainted.actor,
        item: message.item,
        activity,
        domains: ["faint"],
        options: fainted.rollOptions,
      });
      for (const e of faintOriginEffects) {
        foundry.utils.setProperty(e, "flags.ptu.originActorUUID", fainted.actor.uuid);
      }
      const faintSelfEffects = await extractApplyEffects({
        affects: "origin",
        origin: message.actor,
        target: message.actor,
        item: message.item,
        activity,
        domains: ["faint"],
        options: fainted.rollOptions,
      });
      const allFaintOriginEffects = [...faintOriginEffects, ...faintSelfEffects];
      stampLinkedGroup(allFaintOriginEffects, linkedGroupId);
      if (allFaintOriginEffects.length > 0) {
        await createEffectsAndNotify(message.actor, allFaintOriginEffects);
      }
      await dispatchReminders({
        affects: "origin",
        origin: message.actor,
        target: fainted.actor,
        item: message.item,
        activity,
        domains: ["faint"],
        options: fainted.rollOptions,
      });
    }
  }

  // Drain / recoil: heal or damage the origin based on total damage dealt
  if (totalActualDamageDealt > 0 && message.actor) {
    try {
      const healEntries = await extractHealOnDamageDealt({
        origin: message.actor,
        item: message.item,
        domains: ["damage-dealt", ...itemDomainsDealt],
        options: messageRollOptions,
        damageTotal: totalActualDamageDealt,
      });

      for (const { amount } of healEntries) {
        if (!amount) continue;
        const originToken = message.actor.getActiveTokens(true, true)[0]?.document ?? null;
        // Negative amount = heal (drain), positive = recoil damage
        await message.actor.applyDamage({
          damage: -amount,
          token: originToken,
          item: message.item,
          effectiveness: 1,
          skipIWR: true,
        });
      }
    }
    catch (err) {
      console.error("PTU | Failed to apply drain / recoil:", err);
    }
  }
}

function getMAFromMode(mode) {
  switch (mode) {
    case "full": return [1, 1];
    case "half": return [1, 0.5];
    case "weak": return [2, 1];
    case "resist": return [0.5, 1];
    case "flat": return [-1, 1];
  }
}

async function shiftAdjustDamage(message, targets, mode) {
  const [_effectiveness, multiplier] = getMAFromMode(mode);
  new Dialog({
    title: game.i18n.localize("PTU.UI.ShiftModifyDamageTitle"),
    content: `<form>
                <div class="form-group">
                    <label>${game.i18n.localize("PTU.UI.ShiftModifyDamageLabel")}</label>
                    <input type="number" name="modifier" value="" placeholder="0">
                </div>
                <div class="form-group">
                    <label>${game.i18n.localize("PTU.UI.ShiftModifySkipIWRLabel")}</label>
                    <input type="checkbox" name="skipIWR" value="" placeholder="0">
                </div>
                </form>
                <script type="text/javascript">
                $(function () {
                    $(".form-group input").focus();
                });
                </script>`,
    buttons: {
      ok: {
        label: "Ok",
        callback: async ($dialog) => {
          // In case of healing, multipler will have negative sign. The user will expect that positive
          // modifier would increase healing value, while negative would decrease.
          const adjustment = (Number($dialog.find("[name=modifier]").val()) || 0) * Math.sign(multiplier);
          const skip = $dialog.find("[name=skipIWR]").is(":checked");
          applyDamageFromMessage({
            message,
            targets,
            mode,
            addend: adjustment,
            promptModifier: false,
            skipIWR: skip
          });
        },
      },
    },
    default: "ok",
    close: () => {
    },
  }).render(true);
}

export { DamageMessagePTU, applyDamageFromMessage }