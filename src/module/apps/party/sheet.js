import { Progress } from "../../../util/progress.js";
import { bindDropZone, getDropData } from "../../../util/misc.js";

const { HandlebarsApplicationMixin, ApplicationV2, DialogV2 } = foundry.applications.api;

export function averageLevelOfMons(monArray) {
  return (
    monArray.reduce((a, b) => a + (b.attributes.level.current ?? 0), 0) / monArray.length
  ).toFixed(1);
}

export function bindOuterPartyDrop(sheet) {
  if (!sheet.isEditable) return;
  bindDropZone(sheet.element, (event) => {
    if (event.target.closest(".party-list.droppable")) return;
    sheet._onDrop(event);
  });
}

export function bindPartyDragDrop(sheet, html) {
  if (!sheet.isEditable) return;
  for (const item of html.querySelectorAll(".party-list .party-item.draggable")) {
    item.addEventListener("dragstart", (event) => sheet._onDragStart(event));
  }
  for (const list of html.querySelectorAll(".party-list.droppable")) {
    bindDropZone(list, (event) => sheet._onDrop(event), { dragoverClass: "dragover" });
  }
}

export function bindOpenActorDblClick(html, selector) {
  for (const el of html.querySelectorAll(selector)) {
    el.addEventListener("dblclick", async (event) => {
      event.preventDefault();
      const actor = await fromUuid(event.currentTarget.dataset.actorUuid);
      actor?.sheet?.render(true);
    });
  }
}

class PTUPartySheet extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ptu", "sheet", "party"],
    position: {
      width: 637,
      height: 600,
    },
    window: {
      title: "PTU.PartySheet.Title",
      resizable: true,
      controls: [
        { icon: "fas fa-download", label: "Download Party", action: "downloadParty" },
      ],
    },
    actions: {
      downloadParty: PTUPartySheet.#onDownloadParty,
      splitTrainerFolder: PTUPartySheet.#onSplitTrainerFolder,
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/apps/party-sheet.hbs",
      scrollable: [""],
    },
  };

  constructor({ actor, ...options } = {}) {
    if (!actor) throw new Error("PTU.PartySheet.NoActor");
    super(options);

    this.trainer = null;
    this.party = null;
    this._prepare(actor, options.strict);
  }

  get isEditable() {
    return Boolean(this.trainer?.isOwner);
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);

    const sharedTrainers = this.#getSharedFolderTrainers();
    const sharedFolderWarning = sharedTrainers.length > 0
      ? {
        folderName: this.trainer.folder.name,
        otherTrainerNames: sharedTrainers.map(a => a.name).join(", "),
        isGM: game.user.isGM,
      }
      : null;

    const partyBreakdown = game.settings.get("ptu", "showPartyBreakdown")
      ? this.#computePartyBreakdown()
      : null;

    const boxes = {
      party: {
        contents: this.party,
        apl: this.party?.length > 0 ? averageLevelOfMons(this.party) : undefined,
      },
      boxed: {
        contents: this.boxed,
        apl: this.boxed?.length > 0 ? averageLevelOfMons(this.boxed) : undefined,
      },
    };
    if (this.available?.length > 0) {
      boxes.available = {
        contents: this.available,
        apl: averageLevelOfMons(this.available),
      };
    }

    for (const child of this.trainer.folder.children) {
      if ([this.folders.party?.id, this.folders.box?.id].includes(child.folder.id)) continue;

      const slug = CONFIG.PTU.util.sluggify(child.folder.name);
      boxes[slug] = {
        contents: child.entries.filter(actor => actor.type == "pokemon"),
      };
      boxes[slug].apl = boxes[slug].contents?.length > 0 ? averageLevelOfMons(boxes[slug].contents) : undefined;
      this.folders[slug] = child.folder;
    }

    return {
      ...context,
      trainer: this.trainer,
      sharedFolderWarning,
      partyBreakdown,
      boxes,
    };
  }

  #computePartyBreakdown() {
    if (!this.party?.length) return null;

    const typeChart = CONFIG.PTU.data.typeEffectiveness;
    const useNuclear = game.settings.get("ptu", "homebrew.nuclearType");
    const useShadow = game.settings.get("ptu", "homebrew.shadowType");
    const activeTypes = Object.keys(typeChart).filter(type => {
      if (type === "Untyped") return false;
      if (type === "Nuclear" && !useNuclear) return false;
      if (type === "Shadow" && !useShadow) return false;
      return true;
    });

    const members = this.party.map(mon => {
      const moves = mon.moves;
      const moveTypes = new Set(
        moves
          .filter(m => m.system.category === "Physical" || m.system.category === "Special")
          .map(m => m.system.type)
          .filter(t => t && t !== "Untyped")
      );
      const hasPhysical = moves.some(m => m.system.category === "Physical");
      const hasSpecial = moves.some(m => m.system.category === "Special");

      return {
        mon,
        moveTypes,
        hasPhysical,
        hasSpecial,
        atk: mon.system.stats.atk.total ?? 0,
        spatk: mon.system.stats.spatk.total ?? 0,
        def: mon.system.stats.def.total ?? 0,
        spdef: mon.system.stats.spdef.total ?? 0,
        iwrAll: mon.iwr.all
      };
    });

    const toTypeBadge = (type, extra = {}) => ({
      name: type,
      slug: type.toLowerCase(),
      icon: typeChart[type].images.icon.replace("_bkg.svg", "_icon.svg"),
      ...extra
    });

    const defensiveGaps = [];
    for (const type of activeTypes) {
      const key = type.toLowerCase();
      let weakCount = 0;
      let neutralCount = 0;
      let resisted = false;

      for (const { iwrAll } of members) {
        const eff = iwrAll[key] ?? 1;
        if (eff < 1) {
          resisted = true;
          break;
        }
        if (eff > 1) weakCount++;
        else neutralCount++;
      }

      if (resisted) continue;

      const parts = [];
      if (weakCount > 0) parts.push(`${weakCount} weak`);
      if (neutralCount > 0) parts.push(`${neutralCount} neutral`);
      defensiveGaps.push(toTypeBadge(type, {
        weakCount,
        allWeak: weakCount === members.length,
        tooltip: `${type}: no party resistances (${parts.join(", ")})`
      }));
    }

    const offensiveGaps = [];
    for (const defendingType of activeTypes) {
      const chart = typeChart[defendingType]?.effectiveness ?? {};
      const hasSuperEffective = members.some(({ moveTypes }) => {
        for (const moveType of moveTypes) {
          if ((chart[moveType] ?? 1) > 1) return true;
        }
        return false;
      });

      if (!hasSuperEffective) {
        offensiveGaps.push(toTypeBadge(defendingType, {
          tooltip: `No supereffective damaging move against ${defendingType}`
        }));
      }
    }

    let attackSkew = null;
    if (members.every(m => m.atk > m.spatk && m.hasPhysical)) {
      attackSkew = {
        label: "All Physical Attackers",
        icon: "/systems/ptu/static/images/svg/types/physical_bkg.svg",
        kind: "physical",
        detail: "Every party member has higher Attack than Sp. Atk and knows a Physical move."
      };
    } else if (members.every(m => m.spatk > m.atk && m.hasSpecial)) {
      attackSkew = {
        label: "All Special Attackers",
        icon: "/systems/ptu/static/images/svg/types/special_bkg.svg",
        kind: "special",
        detail: "Every party member has higher Sp. Atk than Attack and knows a Special move."
      };
    }

    let defenseSkew = null;
    if (members.every(m => m.def > m.spdef)) {
      defenseSkew = {
        label: "All Physical Defenders",
        icon: "/systems/ptu/static/images/svg/types/physical_bkg.svg",
        kind: "physical",
        detail: "Every party member has higher Defense than Sp. Def."
      };
    } else if (members.every(m => m.spdef > m.def)) {
      defenseSkew = {
        label: "All Special Defenders",
        icon: "/systems/ptu/static/images/svg/types/special_bkg.svg",
        kind: "special",
        detail: "Every party member has higher Sp. Def than Defense."
      };
    }

    const statMoveCallouts = [];
    for (const { mon, atk, spatk, hasPhysical, hasSpecial } of members) {
      if (atk > spatk && !hasPhysical) {
        statMoveCallouts.push({
          uuid: mon.uuid,
          name: mon.name,
          img: mon.img,
          missingCategory: "Physical",
          missingIcon: "/systems/ptu/static/images/svg/types/physical_bkg.svg",
          detail: `Atk ${atk} > Sp. Atk ${spatk}, no Physical moves`
        });
      } else if (spatk > atk && !hasSpecial) {
        statMoveCallouts.push({
          uuid: mon.uuid,
          name: mon.name,
          img: mon.img,
          missingCategory: "Special",
          missingIcon: "/systems/ptu/static/images/svg/types/special_bkg.svg",
          detail: `Sp. Atk ${spatk} > Atk ${atk}, no Special moves`
        });
      }
    }

    const hasIssues = Boolean(
      defensiveGaps.length ||
      offensiveGaps.length ||
      attackSkew ||
      defenseSkew ||
      statMoveCallouts.length
    );

    return {
      defensiveGaps,
      offensiveGaps,
      attackSkew,
      defenseSkew,
      statMoveCallouts,
      hasIssues
    };
  }

  _prepare(actor, strict = true) {
    this.#setTrainer(actor, strict);
    if (!this.trainer) return;
    this.#loadFolders(strict);
    if (!this.folders) return;
    this.#loadParty(strict);
    this.#loadBox(strict);
    this.#loadAvailable(strict);
  }

  #setTrainer(actor, strict) {
    // If the actor is a pokemon, we need to get the trainer
    if (actor.type == "pokemon") {
      // if a trainer is set, get the actor
      if (actor.flags?.ptu?.party?.trainer) {
        this.trainer = game.actors.get(actor.flags.ptu.party.trainer);

        return;
      }

      // Otherwise, try find the trainer from the user
      if (game.user.character && game.user.character.type == "trainer") {
        this.trainer = game.user.character;
        return;
      }

      // Otherwise, attempt to find the trainer from ownership permissions
      const pool = [];
      for (const [owner, value] of Object.entries(actor.ownership)) {
        if (owner == "default" || value < 3) continue;

        const user = game.users.get(owner);
        if (!user) continue;

        if (user.character && user.character.type == "character") {
          pool.push(user.character);
        }
      }
      if (pool.length == 1) {
        this.trainer = pool[0];
        return;
      }

      if (strict) {
        ui.notifications.error("PTU.PartySheet.NoTrainer", { localize: true });
        throw new Error("PTU.PartySheet.NoTrainer");
      }
      return;
    }

    // Otherwise the actor is our trainer
    this.trainer = actor;
  }

  #loadFolders(strict) {
    // Get available folders from the trainer's folder
    const trainerFolder = this.trainer.folder;
    if (!trainerFolder) {
      if (strict) {
        ui.notifications.error("PTU.PartySheet.NoFolder", { localize: true });
        throw new Error("PTU.PartySheet.NoFolder");
      }
      return;
    };

    const party = trainerFolder.children.find(folder => folder.folder.name == "Party")?.folder ?? game.folders.find(folder => folder.name == "Party" && folder._source.folder == trainerFolder.id);
    const box = trainerFolder.children.find(folder => folder.folder.name == "Box")?.folder ?? game.folders.find(folder => folder.name == "Box" && folder._source.folder == trainerFolder.id);

    this.folders = {
      root: trainerFolder,
      party,
      box
    }

    if (!party) {
      // Create the party folder
      Folder.create({ name: "Party", type: "Actor", folder: trainerFolder.id })
        .then(folder => {
          this.folders.party = folder;
        })
      // Move all pokemon in the trainer's folder to the party folder
        .then(async () => {
          const partyFolder = this.folders.party;
          const party = game.actors.filter(actor =>
            actor.type == "pokemon" &&
                        actor.flags?.ptu?.party?.trainer == this.trainer.id &&
                        !actor.flags?.ptu?.party?.boxed);

          const available = trainerFolder.contents.filter(actor => actor.type == "pokemon" && !actor.flags?.ptu?.party?.trainer) ?? [];
          for (const mon of available) {
            if (mon.folder.id == partyFolder.id) continue;
            await mon.update({
              "folder": partyFolder.id,
              "flags.ptu.party.trainer": this.trainer.id,
              "flags.ptu.party.boxed": false
            });
          };
          for (const mon of party) {
            if (mon.folder.id == partyFolder.id) continue;
            await mon.update({ "folder": partyFolder.id });
          }

          this.#loadAvailable();
          this.#loadParty();
          await this.render(true);
        })
    }
    if (!box) {
      // Create the box folder
      Folder.create({ name: "Box", type: "Actor", folder: trainerFolder.id })
        .then(folder => {
          this.folders.box = folder;
        })
      // Move all pokemon with the boxed flag to the box folder
        .then(async () => {
          const box = this.folders.box;
          const boxed = game.actors.filter(actor =>
            actor.type == "pokemon" &&
                        actor.flags?.ptu?.party?.trainer == this.trainer.id &&
                        actor.flags?.ptu?.party?.boxed);
          for (const mon of boxed) {
            if (mon.folder.id == box.id) continue;
            await mon.update({ "folder": box.id });
          }

          this.#loadAvailable();
          this.#loadBox();
          await this.render(true);
        })
    }
  }

  #loadParty() {

    // If the trainer has a party folder, get the pokemon from the folder
    if (this.folders.party) {
      const party = this.folders.party.contents.filter(actor => actor.type == "pokemon");
      this.party = party;
      return;
    }
    // Otherwise, get the pokemon from the flag
    const party = game.actors.filter(actor =>
      actor.type == "pokemon" &&
            actor.flags?.ptu?.party?.trainer == this.trainer.id &&
            !actor.flags?.ptu?.party?.boxed);

    this.party = party;
  }

  #loadBox() {
    // If the trainer has a box, get the pokemon from the box
    if (this.folders.box) {
      const boxed = this.folders.box.contents.filter(actor => actor.type == "pokemon");
      this.boxed = boxed;
      return;
    }
    // Otherwise, get the pokemon from the flag
    const boxed = game.actors.filter(actor =>
      actor.type == "pokemon" &&
            actor.flags?.ptu?.party?.trainer == this.trainer.id &&
            actor.flags?.ptu?.party?.boxed);

    this.boxed = boxed;
  }

  #loadAvailable() {
    // Load available pokemon located in the trainer's folder
    const folder = this.folders.root;

    const available = folder.contents.filter(actor => actor.type == "pokemon" && !actor.flags?.ptu?.party?.trainer) ?? [];
    this.available = available;
  }

  static #onDownloadParty() {
    this.downloadParty();
  }

  static async #onSplitTrainerFolder(event, target) {
    event.preventDefault();
    target.disabled = true;
    try {
      await this.#moveTrainerToNewFolder();
    } catch (err) {
      target.disabled = false;
      throw err;
    }
  }

  /** @override */
  _onFirstRender(context, options) {
    super._onFirstRender(context, options);
    bindOuterPartyDrop(this);
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;
    bindPartyDragDrop(this, html);
    bindOpenActorDblClick(html, ".party-item[data-actor-uuid], .breakdown-callout[data-actor-uuid]");
  }

  #getSharedFolderTrainers() {
    const trainerFolder = this.trainer?.folder;
    if (!trainerFolder) return [];
    return trainerFolder.contents.filter(
      actor => actor.type === "character" && actor.id !== this.trainer.id
    );
  }

  async #moveTrainerToNewFolder() {
    if (!game.user.isGM || !this.trainer?.folder) return;

    const trainerFolder = this.trainer.folder;
    const partyFolder = this.folders.party
      ?? trainerFolder.children.find(c => c.folder.name === "Party")?.folder;
    const boxFolder = this.folders.box
      ?? trainerFolder.children.find(c => c.folder.name === "Box")?.folder;

    const newFolder = await Folder.create({
      name: this.trainer.name,
      type: "Actor",
      folder: trainerFolder.folder?.id ?? null
    });

    await this.trainer.update({ folder: newFolder.id });
    if (partyFolder) await partyFolder.update({ folder: newFolder.id });
    if (boxFolder) await boxFolder.update({ folder: newFolder.id });

    ui.notifications.info(`Moved ${this.trainer.name} to a new "${newFolder.name}" folder.`);

    this._prepare(this.trainer, false);
    this.render(true);
  }

  /** @override */
  _onDragStart(event) {
    const li = event.currentTarget;
    const { actorUuid, partyStatus, actorIndex } = li.dataset;

    event.dataTransfer.setData('text/plain', JSON.stringify({
      uuid: actorUuid,
      type: partyStatus,
      index: actorIndex
    }));
  }

  async _onDrop(event) {
    event.preventDefault();
    const data = getDropData(event);
    if (!data) return;

    if (data.type == "Actor" && data.uuid) {
      if (this.handledDrop) return;
      const actor = await fromUuid(data.uuid);

      if (!actor) return;
      if (actor.type != "pokemon") return;

      // If the actor is already in the party, do nothing
      if (actor.flags?.ptu?.party?.trainer == this.trainer.id) return;

      const { partyStatus } = event.currentTarget?.dataset ?? {};

      this.handledDrop = true;
      // If the drop was targeted on a specific area, add the actor to that area
      if (partyStatus) {
        switch (partyStatus) {
          case "available": {
            const folder = this.folders.root;

            if (actor.folder?.id != folder.id) {
              await actor.update({ folder: folder.id });
            }
            if (actor.flags?.ptu?.party?.trainer) {
              await actor.unsetFlag("ptu", "party");
            }

            this.available.push(actor);
            this.handledDrop = false;
            return this.render();
          }
          case "party": {
            let folder = this.folders.party;
            if (!folder) {
              folder = await Folder.create({ name: "Party", type: "Actor", folder: this.folders.root.id });
            }

            if (actor.folder?.id != folder.id) {
              await actor.update({ folder: folder.id });
            }
            await actor.setFlag("ptu", "party", { trainer: this.trainer.id, boxed: false });

            this.party.push(actor);
            this.available = this.available.filter(a => a.uuid != actor.uuid);
            this.handledDrop = false;
            return this.render();
          }
          case "boxed": {
            let folder = this.folders.box;
            if (!folder) {
              folder = await Folder.create({ name: "Box", type: "Actor", folder: this.folders.root.id });
            }

            if (actor.folder?.id != folder.id) {
              await actor.update({ folder: folder.id });
            }
            await actor.setFlag("ptu", "party", { trainer: this.trainer.id, boxed: true });

            this.boxed.push(actor);
            this.available = this.available.filter(a => a.uuid != actor.uuid);
            this.handledDrop = false;
            return this.render();
          }
          default: {
            const folder = this.folders[partyStatus];
            if(!folder) return ui.notifications.error("Invalid folder");

            if (actor.folder?.id != folder.id) {
              await actor.update({ folder: folder.id });
            }
            await actor.setFlag("ptu", "party", { trainer: this.trainer.id, boxed: true });

            this.handledDrop = false;
            return this.render();
          }
        }

      }
      else {
        // Otherwise, add the actor to the party if there is space
        if (this.party.length < 6) {
          let folder = this.folders.party;
          if (!folder) {
            folder = await Folder.create({ name: "Party", type: "Actor", folder: this.folders.root.id });
          }

          if (actor.folder?.id != folder.id) {
            await actor.update({ folder: folder.id });
          }
          await actor.setFlag("ptu", "party", { trainer: this.trainer.id, boxed: false });

          this.party.push(actor);
          this.available = this.available.filter(a => a.uuid != actor.uuid);
        }
        else {
          let folder = this.folders.box;
          if (!folder) {
            folder = await Folder.create({ name: "Box", type: "Actor", folder: this.folders.root.id });
          }

          if (actor.folder?.id != folder.id) {
            await actor.update({ folder: folder.id });
          }
          await actor.setFlag("ptu", "party", { trainer: this.trainer.id, boxed: true });

          this.boxed.push(actor);
          this.available = this.available.filter(a => a.uuid != actor.uuid);
        }

        this.handledDrop = false;
        return this.render();
      }
    }

    // If there is no partyStatus this already ran so ignore
    if (!event.currentTarget?.dataset?.partyStatus) return;

    const { uuid, type, index } = data;
    const { partyStatus } = event.currentTarget.dataset;
    const actor = await fromUuid(uuid);

    if (!actor) return;
    if (actor.type != "pokemon") return;

    switch (partyStatus) {
      case "available": {
        const folder = this.folders.root;

        if (actor.folder?.id != folder.id) {
          await actor.update({ folder: folder.id });
        }
        if (actor.flags?.ptu?.party?.trainer) {
          await actor.unsetFlag("ptu", "party");
        }

        this[type].splice(index, 1);
        this.available.push(actor);
        return this.render();
      }
      case "party": {
        let folder = this.folders.party;
        if (!folder) {
          folder = await Folder.create({ name: "Party", type: "Actor", folder: this.folders.root.id });
        }

        if (actor.folder?.id != folder.id) {
          await actor.update({ folder: folder.id });
        }
        await actor.setFlag("ptu", "party", { trainer: this.trainer.id, boxed: false });

        this[type].splice(index, 1);
        this.party.push(actor);
        return this.render();
      }
      case "boxed": {
        let folder = this.folders.box;
        if (!folder) {
          folder = await Folder.create({ name: "Box", type: "Actor", folder: this.folders.root.id });
        }

        if (actor.folder?.id != folder.id) {
          await actor.update({ folder: folder.id });
        }
        await actor.setFlag("ptu", "party", { trainer: this.trainer.id, boxed: true });

        this[type].splice(index, 1);
        this.boxed.push(actor);
        return this.render();
      }
      default: {
        const folder = this.folders[partyStatus];
        if(!folder) return ui.notifications.error("Invalid folder");

        if (actor.folder?.id != folder.id) {
          await actor.update({ folder: folder.id });
        }
        await actor.setFlag("ptu", "party", { trainer: this.trainer.id, boxed: true });

        this[type]?.splice?.(index, 1);
        return this.render();
      }
    }
  }

  downloadParty() {
    const exportSource = {
      world: game.world.id,
      system: game.system.id,
      coreVersion: game.version,
      systemVersion: game.system.version
    };
        
    const data = {
      trainer: this.trainer.toCompendium(null, {}),
      party: this.party.map(p => {
        const actorData = p.toCompendium(null, {});
        // Store export source in a custom namespace to avoid V13 read-only property
        if (!actorData.flags.ptu) actorData.flags.ptu = {};
        actorData.flags.ptu.exportSource = exportSource;
        return actorData;
      }),
      boxed: this.boxed.map(p => {
        const actorData = p.toCompendium(null, {});
        // Store export source in a custom namespace to avoid V13 read-only property
        if (!actorData.flags.ptu) actorData.flags.ptu = {};
        actorData.flags.ptu.exportSource = exportSource;
        return actorData;
      }),
    }
        
    // Store export source in a custom namespace to avoid V13 read-only property
    if (!data.trainer.flags.ptu) data.trainer.flags.ptu = {};
    data.trainer.flags.ptu.exportSource = exportSource;

    const filename = ["fvtt", "ptuParty", this.trainer.name?.slugify(), foundry.utils.randomID()].filterJoin("-");
    saveDataToFile(JSON.stringify(data, null, 2), "text/json", `${filename}.json`);
  }

  static async importParty() {
    const text = await (async () => {
      if (window.showOpenFilePicker) {
        const [fileHandler] = await window.showOpenFilePicker({
          types: [
            {
              description: "JSON Files",
              accept: {
                "text/json": [".json"]
              }
            }
          ],
          excludeAcceptAllOption: true,
          multiple: false
        });
        const file = await fileHandler.getFile();
        if (!file) return;
        if (!file.name.startsWith("fvtt-ptuParty-")) {
          ui.notifications.error("Invalid file type. Please select a PTU Party file.");
          return;
        }
        return await file.text();
      }

      const input = document.createElement('input');
      input.type = 'file';
      let resolve = undefined;
      const promise = new Promise((r, _reject) => { resolve = r; });
      input.onchange = function () {
        input.files[0].arrayBuffer().then(function (arrayBuffer) {
          const text = new TextDecoder().decode(arrayBuffer);
          resolve(text);
        });
      }
      input.click();
      return await promise;
    })();
    const json = JSON.parse(text);

    const { trainer, party, boxed } = json;

    let folder = game.folders.get(trainer.folder);
    if (!folder) {
      folder = game.folders.getName(trainer.name);
      if (folder) trainer.folder = folder.id;
    }
    // Check if folder exists; in which case this is a overwrite
    if (folder) {
      const existingActor = folder.contents.find(a => a.name == trainer.name);
      if (existingActor) {
        // Prompt user to overwrite
        const confirmed = await DialogV2.confirm({
          window: { title: "Overwrite Party" },
          content: "It appears you're trying to import a party that already exists. Would you like to overwrite it?",
        });
        if (!confirmed) return;

        // Log the existing party to the console in case of an accident
        const partySheet = new PTUPartySheet({ actor: existingActor });
        const _data = {
          trainer: partySheet.trainer,
          party: partySheet.party,
          boxed: partySheet.boxed
        }

        // Delete existing party
        await existingActor.delete();
        for (const actor of partySheet.party) {
          await actor.delete();
        }
        for (const actor of partySheet.boxed) {
          await actor.delete();
        }
      }
    }
    else {
      folder = await Folder.create({
        name: trainer.name,
        type: "Actor",
      })

      trainer.folder = folder.id;
    }

    // Create the new party
    const totalCount = party.length + boxed.length + 1;
    const progress = new Progress({ steps: totalCount });

    progress.advance(`Importing Party: Trainer ${trainer.name}`)
    const newTrainer = await CONFIG.Actor.documentClass.create(trainer);
    for (const actor of party) {
      progress.advance(`Importing Party: Party Pokemon ${actor.name}`)
      if (actor.folder) {
        let partyFolder = game.folders.get(actor.folder);
        if (!partyFolder) {
          partyFolder = folder.children.find(folder => folder.folder.name == "Party")?.folder;
          if (!partyFolder) {
            partyFolder = await Folder.create({ name: "Party", type: "Actor", folder: folder.id });
          }
        }
        actor.folder = partyFolder.id;

      }
      await CONFIG.Actor.documentClass.create(actor);
    }
    for (const actor of boxed) {
      progress.advance(`Importing Party: Boxed Pokemon ${actor.name}`)
      if (actor.folder) {
        let boxFolder = game.folders.get(actor.folder);
        if (!boxFolder) {
          boxFolder = folder.children.find(folder => folder.folder.name == "Box")?.folder;
          if (!boxFolder) {
            boxFolder = await Folder.create({ name: "Box", type: "Actor", folder: folder.id });
          }
        }
        actor.folder = boxFolder.id;
      }
      await CONFIG.Actor.documentClass.create(actor);
    }
    progress.close("Importing Party: Completed!")

    const partySheet = new PTUPartySheet({ actor: newTrainer });
    partySheet.render(true);
  }
}

export { PTUPartySheet }