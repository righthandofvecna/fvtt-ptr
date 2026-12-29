import { TestRegistry } from "../registry.js";
import { createTestTrainer, deleteTestActor } from "../helpers/actors.js";
import { assertEqual } from "../helpers/assert.js";
import { PTUActorSheetV2 } from "../../module/actor/sheet-v2/sheet.js";
import { buildStatChartData } from "../../module/actor/sheet-v2/context.js";
import { filterMoves } from "../../module/actor/sheet-v2/filters.js";

const CATEGORY = "actor-sheet-v2";

TestRegistry.register(CATEGORY, "PTUActorSheetV2 | prepares character context and stat chart payload", async () => {
  const trainer = await createTestTrainer();
  try {
    const sheet = new PTUActorSheetV2({ document: trainer });
    const ctx = await sheet._prepareContext({});

    assertEqual(ctx.isCharacter, true, "Sheet context should identify character");
    const chart = JSON.parse(buildStatChartData(trainer));
    assertEqual(chart.axes.length, 6, "Stat chart should have 6 axes");
    assertEqual(chart.datasets.length, 3, "Stat chart should include base, allocated, and total datasets");
  } finally {
    await deleteTestActor(trainer);
  }
});

TestRegistry.register(CATEGORY, "filterMoves | matches positive and negated tokens", () => {
  const sampleMoves = [
    { id: "m1", system: { category: "Physical", type: "Fire", keywords: ["Dash"], actionCost: { standard: true }, frequency: { type: "at-will" } }, onCooldown: false },
    { id: "m2", system: { category: "Special", type: "Water", keywords: [], actionCost: { standard: true }, frequency: { type: "eot" } }, onCooldown: true },
  ];
  const phys = filterMoves(sampleMoves, new Set(["cat:physical"]), ["Fire"]);
  assertEqual([...phys].join(","), "m1", "Physical filter should match m1 only");
  const notCooldown = filterMoves(sampleMoves, new Set(["!state:cooldown"]), ["Fire"]);
  assertEqual([...notCooldown].join(","), "m1", "Negated cooldown filter should exclude m2");
});
