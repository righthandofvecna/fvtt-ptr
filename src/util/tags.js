function transformWhitelist(whitelist) {
  return Array.isArray(whitelist)
    ? whitelist
    : Object.entries(whitelist)
      .map(([key, locPath]) => ({
        id: key,
        value: game.i18n.localize(typeof locPath === "string" ? locPath : locPath.label),
      }))
      .sort((a, b) => a.value.localeCompare(b.value, game.i18n.lang));
}

/**
 * @param {HTMLInputElement} input 
 * @param {Object} options
 * @param {Object} options.whitelist
 * @param {number} options.maxTags
 * @param {boolean} options.enforceWhitelist 
 */
function tagify(input, {whitelist, maxTags, enforceWhitelist = true} = {}) {
  if (!input) {
    return null;
  }
  if (input.hasAttribute("name") && input.dataset.dtype !== "JSON") {
    throw Error("Usable only on input elements with JSON data-dtype");
  }
  if (input.__tagify || input.previousElementSibling?.classList.contains("tagify")) {
    return input.__tagify ?? null;
  }

  const whitelistTransformed = whitelist ? transformWhitelist(whitelist) : [];
  const maxItems = whitelist ? Object.keys(whitelistTransformed).length : undefined;

  const tagify = new Tagify(input, {
    enforceWhitelist: !!whitelist && enforceWhitelist,
    keepInvalidTags: false,
    skipInvalid: !!whitelist,
    maxTags: maxTags ?? maxItems,
    dropdown: {
      enabled: 0,
      maxItems,
      searchKeys: ["id", "value"],
    },
    whitelist: whitelistTransformed,
  });

  // Add the name to the tags html as an indicator for refreshing
  if (input.name) {
    tagify.DOM.scope.dataset.name = input.name;
  }

  // Work around a tagify bug on Firefox
  // https://github.com/yairEO/tagify/issues/1115
  tagify.DOM.input.blur();

  return tagify;
}

function normalizeEmptyTagify(form) {
  for (const input of form.querySelectorAll("tags ~ input")) {
    if (input.value === "") input.value = "[]";
  }
}

function parseTagList(value) {
  if (Array.isArray(value)) return value.map(s => s?.value ?? s).filter(Boolean);
  if (typeof value !== "string") return [];
  const trimmed = value.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed.map(s => s?.value ?? s).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return trimmed.split(",").map(s => s.trim()).filter(Boolean);
}

export { tagify, normalizeEmptyTagify, parseTagList }