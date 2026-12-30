import { getItemFromCompendium, formatSlug, getMinLevelFromPredicate } from "../../../util/misc.js";
import { calculateStatTotal } from "../../actor/helpers.js";
import { PTUPokemonActor } from "../../actor/index.js"
import { PokemonGenerator } from "../../actor/pokemon/generator.js";
import { PTUPredicate } from "../../system/predication.js";

class LevelUpData {
  constructor(pokemon, { newExp, newLevel }) {
    if (!(pokemon instanceof PTUPokemonActor)) throw new Error("LevelUpData must be constructed with a PTUPokemonActor");

    this.pokemon = pokemon;
    this.newExp = newExp;
    this.newLevel = newLevel;

    this.evolution = undefined;

    this.stats = {}
    for (const [stat, value] of Object.entries(this.pokemon.system.stats)) {
      this.stats[stat] = {
        value: value.value,
        oldLevelUp: value.levelUp,
        oldTotal: value.total,
        newLevelUp: 0,
        stage: value.stage,
        mod: value.mod,
        baseMod: this.pokemon.system.modifiers?.baseStats?.[stat]?.total ?? 0,
        altered: ((value.stage?.value ?? 0) + (value.stage?.mod ?? 0)) !== 0 || ((value.mod.value ?? 0) + (value.mod.mod ?? 0)) !== 0
      }

      if (this.evolving) {
        this.stats[stat].newTotal = value.base;
      }
      else {
        this.stats[stat].newTotal = value.total;
      }
    }

    if (!this.pokemon.species) throw new Error("Pokemon must have a species to level up");

    this.#setMoves(this.pokemon.species);

    this.#setAbilities(this.pokemon.species);
  }

  #setAbilities(species) {
    const currentAbilities = this.pokemon.itemTypes.ability;
    const speciesChanged = species.slug !== this.pokemon.species.slug;
    const tiers = [
      { key: "basic", unlocked: true },
      { key: "advanced", unlocked: this.newLevel >= 20 },
      { key: "high", unlocked: this.newLevel >= 40 },
    ];
    const currentByTier = {
      basic: currentAbilities.find(a => a.flags.ptu?.abilityChosen === "basic"),
      advanced: currentAbilities.find(a => a.flags.ptu?.abilityChosen === "advanced"),
      high: currentAbilities.find(a => a.flags.ptu?.abilityChosen === "high"),
    };
    const originalCurrent = this.abilities?.originalCurrent ?? { ...currentByTier };

    this.abilities = {
      basic: [],
      advanced: [],
      high: [],
      current: currentByTier,
      originalCurrent,
      index: {
        basic: this.abilities?.index?.basic ?? -1,
        advanced: this.abilities?.index?.advanced ?? -1,
        high: this.abilities?.index?.high ?? -1,
      },
      helpText: {
        basic: "select",
        advanced: tiers[1].unlocked ? "select" : "locked",
        high: tiers[2].unlocked ? "select" : "locked",
      },
      remove: [],
    };

    for (const { key, unlocked } of tiers) {
      if (!unlocked) continue;
      const tierAbilities = species.system.abilities[key];
      const baseAbilities = this.pokemon.species.system.abilities[key];
      for (const ability of tierAbilities) {
        if (this.abilities.current[key] && currentAbilities.some(a => a.slug === ability.slug)) {
          if (this.abilities.index[key] === -1) {
            this.abilities.index[key] = tierAbilities.findIndex(a => a.slug === ability.slug);
          }
          continue;
        }
        // If the species is evolving, swap the selected ability slot if it changed
        if (this.abilities.index[key] !== -1 && speciesChanged) {
          if (baseAbilities[this.abilities.index[key]]?.slug === ability.slug) continue;
          this.abilities.remove.push(this.abilities.current[key]);
          this.abilities.current[key] = ability;
          this.abilities.index[key] = tierAbilities.findIndex(a => a.slug === ability.slug);
          continue;
        }
        this.abilities[key].push(ability);
      }
    }

    const currentSlugs = new Set(
      Object.values(this.abilities.current)
        .filter((ability) => ability?.slug)
        .map((ability) => ability.slug)
    );

    const addUniqueOptions = (targetTier, sourceAbilities) => {
      for (const ability of sourceAbilities) {
        if (!ability?.slug) continue;
        if (currentSlugs.has(ability.slug)) continue;
        if (this.abilities[targetTier].some((candidate) => candidate.slug === ability.slug)) continue;
        this.abilities[targetTier].push(ability);
      }
    };

    if (tiers[1].unlocked) {
      addUniqueOptions("advanced", species.system.abilities.basic);
    }

    if (tiers[2].unlocked) {
      addUniqueOptions("high", species.system.abilities.basic);
      addUniqueOptions("high", species.system.abilities.advanced);
    }
  }

  #setMoves(species) {
    const availableMoves = species.system.moves.level.filter(move => (move.level > this.level.current && move.level <= this.newLevel) || move.level == "Evo").map(move => ({
      uuid: move.uuid,
      slug: move.slug,
    }));
    const knownMoves = this.pokemon.moves.filter(m => !m.grantedBy).map(move => ({
      uuid: move.uuid,
      slug: move.slug,
    }));

    this.moves = {
      known: knownMoves,
      available: availableMoves.filter(m => !knownMoves.some(km => km.slug === m.slug)),
      limit: this.pokemon.system.movePool?.max ?? 6,
    }
  }

  get level() {
    return {
      current: this.pokemon.system.level.current,
      new: this.newLevel
    }
  }

  get ballStyle() {
    return this.pokemon._sheet.ballStyle;
  }

  async refresh() {
    // Build roll options from the actor's own prepared options, but with
    // self:level:* updated to reflect the *new* level so that evolution
    // gates are evaluated correctly before the actor data is committed.
    const rollOptions = new Set([
      ...this.pokemon.getRollOptions(["evolution"]).filter(o => !o.startsWith("self:level:")),
      `self:level:${this.level.new}`,
    ]);

    if (!this.evolutions) {
      this.evolutions = {
        available: [],
        current: {
          uuid: this.pokemon.species.uuid,
          slug: this.pokemon.species.slug,
          level: this.level.current
        },
      }

      for (let i = 0; i < this.pokemon.species.system.evolutions.length; i++) {
        console.log("Current roll options:", Array.from(rollOptions));
        const evolution = this.pokemon.species.system.evolutions[i];

        if (evolution.slug === this.pokemon.species.slug) {
          this.evolutions.available.push({
            uuid: evolution.uuid,
            slug: evolution.slug,
            level: getMinLevelFromPredicate(evolution.predicate),
            label: formatSlug(evolution.slug)
          });
          continue;
        }
        // skip non-self evolutions if evolution is forbidden
        if (rollOptions.has("self:evolution-forbidden")) continue;

        // Skip evolutions whose predicate does not pass at the new level.
        if (!PTUPredicate.test(evolution.predicate ?? [], rollOptions)) continue;

        if (this.pokemon.species.system.evolutions.findIndex(e => e.slug === (this.evolution?.slug ?? this.pokemon.species.slug)) < i) {
          this.evolutions.available.push({
            uuid: evolution.uuid,
            slug: evolution.slug,
            level: getMinLevelFromPredicate(evolution.predicate),
            label: formatSlug(evolution.slug)
          });
        }
      }

      if (this.evolutions.available.length > 0) {
        const lastStage = this.evolutions.available[this.evolutions.available.length - 1]
        const otherStages = this.evolutions.available.filter(e => e.level === lastStage.level);
        if (otherStages.length > 1) {
          // Multiple evolutions at this level; default to "stay as you are" so the
          // player makes an explicit choice rather than being pre-selected into a random form.
          this.evolutions.current = this.evolutions.available.find(e => e.slug === this.pokemon.species.slug)
                        ?? this.evolutions.available[0];
        }
        else {
          this.evolutions.current = lastStage;
        }
      }
    }

    if (this.evolution?.slug !== this.evolutions.current.slug) {
      this.evolution = await getItemFromCompendium({uuid: this.evolutions.current.uuid, type: "species", name: this.evolutions.current.slug});
      if (this.evolution) {
        this.evolutions.current.image = await PokemonGenerator.getImage(this.evolution, { gender: this.pokemon.system.gender, shiny: this.pokemon.system.shiny });

        this.#setMoves(this.evolution);

        this.#setAbilities(this.evolution);

        for (const key of Object.keys(this.stats)) {
          this.stats[key].newLevelUp = 0;
          this.stats[key].value = this.evolution.system.stats[key] + this.stats[key].baseMod;
        }
      }
      else console.warn("Could not find evolution", this.evolutions.current.uuid, this.evolutions.current.slug);
    }

    const leftoverLevelUpPoints = (10 + this.level.new + (this.pokemon.system.modifiers.statPoints.total ?? 0)) - Object.values(this.stats).reduce((a, v) => v.oldLevelUp + v.newLevelUp + a, 0);
    const actualLevel = Math.max(1, this.level.new - Math.max(0, Math.clamp(0, leftoverLevelUpPoints, leftoverLevelUpPoints - (this.pokemon.system.modifiers.statPoints.total ?? 0))));

    const evolving = (this.evolution?.slug ?? this.pokemon.species.slug) !== this.pokemon.species.slug;
    const actualStats = Object.entries(this.stats).reduce((stats, [stat, value]) => {
      stats[stat] = {
        value: value.value,
        levelUp: evolving ? value.newLevelUp : value.newLevelUp + value.oldLevelUp,
        stage: value.stage,
        mod: value.mod
      }
      return stats;
    }, {});

    const results = calculateStatTotal({
      level: actualLevel,
      actorStats: actualStats,
      nature: this.pokemon.nature,
      isTrainer: false,
      twistedPower: this.pokemon.rollOptions.all["self:ability:twisted-power"],
      hybridArmor: this.pokemon.rollOptions.all["self:ability:hybrid-armor"],
    });

    //calculate final stats
    for (const stat of Object.keys(this.stats)) {
      this.stats[stat].newTotal = results.stats[stat].total;
    }

    //detect tapped stats: adding 1 more point to this stat yields no increase in final total
    for (const stat of Object.keys(this.stats)) {
      const tappedActualStats = foundry.utils.deepClone(actualStats);
      tappedActualStats[stat].levelUp += 1;
      const tappedResult = calculateStatTotal({
        level: actualLevel + 1, // level up by 1 to simulate the effect of adding a point to a stat at the next level, which is when tapping would occur
        actorStats: tappedActualStats,
        nature: this.pokemon.nature,
        isTrainer: false,
        twistedPower: this.pokemon.rollOptions.all["self:ability:twisted-power"],
        hybridArmor: this.pokemon.rollOptions.all["self:ability:hybrid-armor"],
      });
      this.stats[stat].tapped = tappedResult.stats[stat].total <= this.stats[stat].newTotal;
    }

    //calculate remaining level up points
    this.levelUpPoints = (10 + this.level.new + (this.pokemon.system.modifiers.statPoints.total ?? 0)) - results.pointsSpend;
  }

  clearAbility(tier) {
    const current = this.abilities.current[tier];
    if (!current) return;

    this.abilities.current[tier] = null;
    const category = current.category ?? tier;
    if (!this.abilities[category]?.some((ability) => ability.slug === current.slug)) {
      this.abilities[category].push({
        uuid: current.uuid,
        slug: current.slug,
        category
      });
    }
  }

  async finalize() {
    const movesToAdd = [], movesToRemove = [];
    for (const move of this.moves.available) {
      if (move.uuid.startsWith("Actor")) {
        movesToRemove.push((await fromUuid(move.uuid)).toObject());
      }
    }
    for (const move of this.moves.known) {
      if (!move.uuid.startsWith("Actor")) {
        movesToAdd.push(foundry.utils.mergeObject(
          (await fromUuid(move.uuid)).toObject(),
          {flags:{ptu:{learnedFrom:"level"}}},
          { inplace: false }
        ));
      }
    }

    const abilities = [];
    for (const [tier, ability] of Object.entries(this.abilities.current)) {
      if (!ability) continue;
      abilities.push({
        uuid: ability.uuid,
        slug: ability.slug,
        tier: tier
      });
    }

    const selectedAbilitySlugs = new Set(abilities.map((ability) => ability.slug));
    const removedFromOriginal = Object.values(this.abilities.originalCurrent ?? {}).filter((ability) => {
      if (!ability?.slug) return false;
      return !selectedAbilitySlugs.has(ability.slug);
    });

    const abilityRemovals = [...removedFromOriginal, ...this.abilities.remove]
      .filter(Boolean)
      .reduce((acc, ability) => {
        const key = ability.id ?? ability._id ?? ability.slug ?? ability.uuid;
        if (!key || acc.seen.has(key)) return acc;
        acc.seen.add(key);
        acc.values.push(ability.toObject?.() ?? ability);
        return acc;
      }, { seen: new Set(), values: [] }).values;

    return {
      changed: {
        system: {
          stats: {
            ...Object.entries(this.stats).reduce((stats, [stat, value]) => {
              stats[stat] = {
                levelUp: (this.evolution?.slug ?? this.pokemon.species.slug) !== this.pokemon.species.slug ? value.newLevelUp : value.newLevelUp + value.oldLevelUp,
              }
              return stats;
            }, {})
          }
        }
      },
      moves: {
        add: movesToAdd,
        remove: movesToRemove
      },
      abilities: {
        add: abilities,
        remove: abilityRemovals
      },
      evolution: this.evolution
    };
  }
}

export { LevelUpData }