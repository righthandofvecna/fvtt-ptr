import { RuleElementPTU } from "./base.js";

/** Cache of asynchronously resolved compendium species documents keyed by UUID. */
const _speciesUuidCache = new Map();

export class TemporarySpeciesRuleElement extends RuleElementPTU {
    /** @override */
    static defineSchema() {
        const { fields } = foundry.data;
        return {
            ...super.defineSchema(),
            species: new fields.ObjectField({ required: false, nullable: true, initial: null }),
            uuid: new fields.StringField({ required: false, nullable: true, blank: false, initial: null }),
        };
    }

    constructor(data, item, options = {}) {
        const rawSpecies = data.species;
        const isActorInstance = rawSpecies instanceof CONFIG.PTU.Actor.documentClasses.pokemon;
        super(isActorInstance ? { ...data, species: null } : data, item, options);

        this._resolvedSpecies = null;

        if (isActorInstance) {
            this._resolvedSpecies = rawSpecies;
        } else if (this.species && typeof this.species === "object" && this.species.type === "pokemon") {
            this._resolvedSpecies = new CONFIG.PTU.Actor.documentClasses.pokemon(this.species);
        } else if (typeof this.uuid === "string") {
            const resolvedUuid = this.resolveInjectedProperties(this.uuid);
            const cached = _speciesUuidCache.get(resolvedUuid);
            if (cached) {
                this._resolvedSpecies = cached;
            } else {
                const syncDoc = fromUuidSync(resolvedUuid);
                if (syncDoc?.system) {
                    this._resolvedSpecies = syncDoc;
                } else if (resolvedUuid.startsWith("Compendium.")) {
                    fromUuid(resolvedUuid).then((actor) => {
                        if (actor?.system) {
                            _speciesUuidCache.set(resolvedUuid, actor);
                            this._resolvedSpecies = actor;
                            this.actor.refreshPreparedData?.();
                        }
                    });
                }
            }
        }
    }

    /** @override */
    beforePrepareData() {
        if (!this.test()) return;
        if (!this._resolvedSpecies) {
            // If a compendium fetch is still in flight, wait quietly for the refresh callback
            if (typeof this.uuid === "string" && this.uuid.startsWith("Compendium.")) return;
            return this.failValidation("Missing species field");
        }
        this.actor.synthetics.speciesOverride.species = this._resolvedSpecies;
    }
}