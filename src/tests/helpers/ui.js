import { assert, assertDefined } from "./assert.js";
import { safeDelete } from "./env.js";

export async function openApp(app, apps) {
  apps?.push(app);
  await app.render({ force: true });
  assertDefined(app.element, `${app.constructor?.name ?? "Application"} failed to render an element`);
  assert(app.element.isConnected, `${app.constructor?.name ?? "Application"} element is not connected to the DOM`);
  return app.element;
}

export async function closeApps(apps) {
  for (let i = apps.length - 1; i >= 0; i--) {
    const app = apps[i];
    if (!app?.rendered) continue;
    await safeDelete(() => app.close({ force: true }));
  }
}

export function assertScrollable(el, label, { requireMaxHeight = false } = {}) {
  assertDefined(el, `${label}: expected element to exist`);
  const style = getComputedStyle(el);
  assert(
    style.overflowY === "auto" || style.overflowY === "scroll",
    `${label}: expected overflow-y auto/scroll, got "${style.overflowY}"`
  );
  if (requireMaxHeight) {
    assert(style.maxHeight !== "none", `${label}: expected max-height to be constrained (got "none")`);
  }
}

export function assertClickable(el, label) {
  assertDefined(el, `${label}: expected element to exist`);
  assert(!el.disabled, `${label}: expected element not to be disabled`);
  const style = getComputedStyle(el);
  assert(style.pointerEvents !== "none", `${label}: expected pointer-events !== "none"`);
}

export function assertNoFlexShrink(el, label) {
  assertDefined(el, `${label}: expected element to exist`);
  const style = getComputedStyle(el);
  assert(style.flexShrink === "0", `${label}: expected flex-shrink "0", got "${style.flexShrink}"`);
}

export async function setSheetEditMode(sheet, editing) {
  const toggle = sheet.element?.querySelector(".window-header .mode-slider");
  assertDefined(toggle, `${sheet.constructor?.name ?? "Sheet"}: mode slider toggle not found`);
  toggle.checked = editing;
  await sheet._onChangeSheetMode({ currentTarget: toggle });
  return sheet.element;
}

export function nextFrame() {
  return new Promise(resolve => requestAnimationFrame(() => resolve()));
}
