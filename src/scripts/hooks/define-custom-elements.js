import { default as IconElement } from "../../module/apps/components/icon.js";
import { default as SlideToggleElement } from "../../module/apps/components/slide-toggle.js";
import { default as StatChartElement } from "../../module/apps/components/stat-chart.js";

export const DefineCustomElements = {
  listen: () => {
    if (!window.customElements.get(IconElement.tagName)) {
      window.customElements.define(IconElement.tagName, IconElement);
    }
    if (!window.customElements.get(SlideToggleElement.tagName)) {
      window.customElements.define(SlideToggleElement.tagName, SlideToggleElement);
    }
    if (!window.customElements.get(StatChartElement.tagName)) {
      window.customElements.define(StatChartElement.tagName, StatChartElement);
    }
  }
};

