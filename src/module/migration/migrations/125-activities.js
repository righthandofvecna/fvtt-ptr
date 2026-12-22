import { MigrationBase } from "../base.js";
import { initializeActivitiesForSource } from "../../activity/migration-helper.js";

export class Migration125Activities extends MigrationBase {
  static version = 0.125;

  async updateItem(source) {
    initializeActivitiesForSource(source);
  }
}
