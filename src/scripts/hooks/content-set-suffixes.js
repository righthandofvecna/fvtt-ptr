import { getContentSetShortSuffix } from "../../util/content-sets.js";

function annotateDirectoryEntries(html, getContentSet) {
  if (!html) return;
  const showSuffixes = !game.settings.get("ptu", "contentSetsEnabled");

  html.querySelectorAll("li[data-entry-id]").forEach((el) => {
    const nameEl = el.querySelector(".entry-name");
    if (!nameEl) return;

    const existing = nameEl.querySelector(".content-set-suffix");
    const suffix = showSuffixes ? getContentSetShortSuffix(getContentSet(el.dataset.entryId)) : null;

    if (!suffix) {
      existing?.remove();
      return;
    }

    if (existing) {
      existing.textContent = ` ${suffix}`;
      return;
    }

    const span = document.createElement("span");
    span.className = "content-set-suffix";
    span.textContent = ` ${suffix}`;
    nameEl.appendChild(span);
  });
}

export const ContentSetSuffixes = {
  listen() {
    Hooks.on("renderItemDirectory", (_app, html) => {
      annotateDirectoryEntries(html, (id) => game.items.get(id)?.system?.contentSet);
    });

    Hooks.on("renderCompendium", async (app, html) => {
      const pack = app.collection;
      if (pack?.documentName !== "Item") return;

      if (!game.settings.get("ptu", "contentSetsEnabled")) {
        await pack.getIndex({ fields: ["system.contentSet"] });
      }

      annotateDirectoryEntries(html, (id) => pack.index.get(id)?.system?.contentSet);
    });
  }
};
