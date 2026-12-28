import { default as IconElement } from "../../module/apps/components/icon.js";
import { default as SlideToggleElement } from "../../module/apps/components/slide-toggle.js";
import { default as StatChartElement } from "../../module/apps/components/stat-chart.js";
import { default as PTUItemListControlsElement } from "../../module/apps/components/item-list-controls.js";

export const DefineCustomElements = {
  listen: () => {
    for (const ElementClass of [IconElement, SlideToggleElement, StatChartElement, PTUItemListControlsElement]) {
      if (!window.customElements.get(ElementClass.tagName)) {
        window.customElements.define(ElementClass.tagName, ElementClass);
      }
    }
  }
};

