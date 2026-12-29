/**
 * PTU Integration Test Suite
 *
 * Entry point: imports all test files (which self-register) and exposes the
 * public API that is attached to `game.ptu.tests` in GamePTU.onReady().
 *
 * Usage from a Foundry macro:
 *   game.ptu.tests.run()   // open dialog and run all tests
 *   game.ptu.tests.open()  // open dialog without running
 */
import { TestRegistry } from "./registry.js";
import { TestRunner } from "./runner.js";
import { PTUTestApp } from "./app.js";

import "./rule-elements/ae-like.test.js";
import "./rule-elements/apply-effect.test.js";
import "./rule-elements/ephemeral-effect.test.js";
import "./rule-elements/grant-item.test.js";
import "./rule-elements/reminder.test.js";
import "./rule-elements/type-overwrite.test.js";

import "./items/item-use.test.js";
import "./items/grants-disambiguation.test.js";
import "./sheets/actor-sheet-v2.test.js";
import "./activities/data.test.js";
import "./activities/sheets.test.js";

/** Singleton app instance reused across opens. */
let _app = null;

function getApp() {
  if (!_app || _app._state < 0) _app = new PTUTestApp();
  return _app;
}

let _localTestsLoaded = false;

async function loadLocalTestDir(FP, dir) {
  const result = await FP.browse("data", dir);
  for (const file of result.files.filter(f => f.endsWith(".test.js"))) {
    await import(foundry.utils.getRoute(`/${file}`));
  }
  for (const subdir of result.dirs) {
    await loadLocalTestDir(FP, subdir);
  }
}

async function loadLocalTests() {
  if (_localTestsLoaded || !game.user?.isGM) return;

  try {
    const FP = foundry.applications.apps.FilePicker.implementation;
    const base = await FP.browse("data", "systems/ptu/src/tests");
    if (base.dirs.includes("systems/ptu/src/tests/local")) {
      await loadLocalTestDir(FP, "systems/ptu/src/tests/local");
    }
    _localTestsLoaded = true;
  } catch (err) {
    console.warn("PTU | Failed to load local tests:", err);
  }
}

/**
 * Public API attached to `game.ptu.tests`.
 */
const PTUTests = {
  /** The registry of all registered tests. */
  registry: TestRegistry,

  /** A bare runner for programmatic use (no UI). */
  runner: new TestRunner(),

  /**
     * Open the test suite dialog without running tests.
     * @returns {Promise<PTUTestApp>}
     */
  async open() {
    await loadLocalTests();
    const app = getApp();
    app.render({ force: true });
    return app;
  },

  /**
     * Open the test suite dialog and immediately run all tests.
     * @returns {Promise<PTUTestApp>}
     */
  async run() {
    await loadLocalTests();
    const app = getApp();
    await app.render({ force: true });
    await app.runAll();
    return app;
  },
};

export { PTUTests, PTUTestApp, TestRegistry, TestRunner };
