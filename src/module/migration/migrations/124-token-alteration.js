import { MigrationBase } from "../base.js";

const VALUE_KEY_MAP = {
  TokenImage: "img",
  TokenName: "name",
  TokenLight: "light",
};

export class Migration124TokenAlteration extends MigrationBase {
  static version = 0.124;

  async updateItem(source) {
    const rules = source.system?.rules;
    if (!Array.isArray(rules)) return;

    for (const rule of rules) {
      const targetField = VALUE_KEY_MAP[rule?.key];
      if (!targetField) continue;

      rule.key = "TokenAlteration";
      if ("value" in rule) {
        if (rule.value !== undefined && rule.value !== null && rule[targetField] === undefined) {
          rule[targetField] = rule.value;
        }
        delete rule.value;
      }
    }
  }
}
