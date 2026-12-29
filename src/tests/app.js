import { TestRegistry } from "./registry.js";
import { TestRunner } from "./runner.js";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

/**
 * AppV2 dialog that displays and runs PTU integration tests.
 *
 * Open via:
 *   game.ptu.tests.open()   – open/bring to front without running
 *   game.ptu.tests.run()    – open and immediately run all tests
 */
export class PTUTestApp extends HandlebarsApplicationMixin(ApplicationV2) {

  static DEFAULT_OPTIONS = {
    id: "ptu-test-suite",
    classes: ["ptu", "test-suite"],
    position: {
      width: 700,
      height: 600,
    },
    window: {
      title: "PTU Test Suite",
      minimizable: true,
      resizable: true,
    },
    actions: {
      runAll: async function() {
        await this.runAll();
      },
      runCategory: async function(event, target) {
        const category = target.dataset.category;
        if (!category) return;
        await this._runTests(TestRegistry.forCategory(category));
      },
      runTest: async function(event, target) {
        const key = target.dataset.key;
        if (!key) return;
        const [category, ...nameParts] = key.split("::");
        const name = nameParts.join("::");
        const entry = TestRegistry.forCategory(category).find(e => e.name === name);
        if (!entry) return;
        await this._runTests([entry]);
      },
      clearResults: function() {
        this._results.clear();
        this._openCategories = null;
        this.render({ force: true });
      },
      copyFailures: function() {
        const failures = [...this._results.values()].filter(r => r.status === "fail");
        if (!failures.length) {
          ui.notifications.info("No failures to copy.");
          return;
        }
        const text = failures.map(r =>
          `[FAIL] ${r.category} > ${r.name}\n  ${r.error ?? "(no error message)"}`
        ).join("\n\n");
        game.clipboard.copyPlainText(text);
        ui.notifications.info(`Copied ${failures.length} failure(s) to clipboard.`);
      },
      copyFailureIds: function() {
        const failures = [...this._results.values()].filter(r => r.status === "fail");
        if (!failures.length) {
          ui.notifications.info("No failures to copy.");
          return;
        }
        const text = failures.map(r => this._key(r)).join("\n");
        game.clipboard.copyPlainText(text);
        ui.notifications.info(`Copied ${failures.length} failing test ID(s) to clipboard.`);
      },
      runFiltered: async function() {
        const entries = this._getFilteredEntries();
        if (!entries.length) return;
        await this._runTests(entries);
      },
      clearFilter: function() {
        this._filterQuery = "";
        const input = this.element?.querySelector(".suite-filter-input");
        if (input) {
          input.value = "";
          input.focus();
        }
        this._applyFilter();
      },
    },
  };

  static PARTS = {
    content: {
      template: "systems/ptu/static/templates/apps/test-suite.hbs",
    },
  };

  /** @type {Map<string, import("./runner.js").TestResult>} key = "category::name" */
  _results = new Map();
  _isRunning = false;
  _runner = new TestRunner();
  _scrollTop = 0;
  /** @type {Set<string>|null} */
  _openCategories = null;
  _filterQuery = "";
  _restoreFilterFocus = false;
  _filterSelection = null;


  /**
     * Programmatically run all tests (can be called before or after rendering).
     * @returns {Promise<void>}
     */
  async runAll() {
    await this._runTests(TestRegistry.all);
  }


  async _runTests(entries) {
    if (this._isRunning || !entries.length) return;
    this._isRunning = true;

    for (const entry of entries) {
      this._openCategories?.add(entry.category);
      this._results.set(this._key(entry), { ...entry, status: "running", error: null, duration: null });
    }
    await this.render({ force: true });

    for (const entry of entries) {
      const result = await this._runner.runOne(entry);
      this._results.set(this._key(entry), result);
      await this.render({ force: true });
    }

    this._isRunning = false;
    await this.render({ force: true });
  }

  _key(entry) {
    return `${entry.category}::${entry.name}`;
  }

  _parseFilter(raw) {
    const trimmed = (raw ?? "").trim();
    if (!trimmed) return null;

    if (trimmed.includes("::")) {
      const ids = new Set(
        trimmed.split(/[\r\n;]+/).map(s => s.trim().toLowerCase()).filter(Boolean)
      );
      return { type: "ids", ids };
    }

    const terms = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
    return { type: "text", terms };
  }

  _matchesFilter(entry, parsed) {
    if (!parsed) return true;
    if (parsed.type === "ids") {
      return parsed.ids.has(this._key(entry).toLowerCase());
    }
    const haystack = `${entry.category} ${this._formatCategoryLabel(entry.category)} ${entry.name}`.toLowerCase();
    return parsed.terms.every(term => haystack.includes(term));
  }

  _getFilteredEntries() {
    const parsed = this._parseFilter(this._filterQuery);
    if (!parsed) return TestRegistry.all;
    return TestRegistry.all.filter(entry => this._matchesFilter(entry, parsed));
  }

  _applyFilter() {
    const el = this.element;
    if (!el) return;

    const parsed = this._parseFilter(this._filterQuery);
    const allEntries = TestRegistry.all;
    const matchingKeys = new Set(
      (parsed ? allEntries.filter(entry => this._matchesFilter(entry, parsed)) : allEntries)
        .map(entry => this._key(entry))
    );

    for (const catEl of el.querySelectorAll("details.test-category")) {
      let visibleInCat = 0;
      for (const row of catEl.querySelectorAll("li.test-result")) {
        const visible = !parsed || matchingKeys.has(row.dataset.key);
        row.hidden = !visible;
        if (visible) visibleInCat++;
      }
      catEl.hidden = Boolean(parsed) && visibleInCat === 0;
      if (parsed && visibleInCat > 0) {
        catEl.open = true;
      } else if (!parsed && this._openCategories) {
        catEl.open = this._openCategories.has(catEl.dataset.category);
      }
    }

    const clearBtn = el.querySelector(".suite-filter-clear");
    if (clearBtn) clearBtn.hidden = !this._filterQuery;

    const countEl = el.querySelector(".suite-filter-count");
    if (countEl) {
      countEl.hidden = !parsed;
      countEl.textContent = parsed ? `${matchingKeys.size}/${allEntries.length}` : "";
    }

    const runFilteredBtn = el.querySelector(".btn-run-filtered");
    if (runFilteredBtn) {
      runFilteredBtn.hidden = !parsed;
      runFilteredBtn.disabled = this._isRunning || matchingKeys.size === 0;
    }

    const emptyEl = el.querySelector(".suite-no-matches");
    if (emptyEl) emptyEl.hidden = !(parsed && matchingKeys.size === 0);
  }

  /** @override */
  _preRender(context, options) {
    const body = this.element?.querySelector(".suite-body");
    if (body) {
      this._scrollTop = body.scrollTop;
      // Avoid polluting saved manual open state with categories auto-expanded by a filter.
      if (!this._parseFilter(this._filterQuery)) {
        this._openCategories = new Set(
          [...this.element.querySelectorAll("details.test-category[open]")]
            .map(el => el.dataset.category)
            .filter(Boolean)
        );
      }
    }

    const filterInput = this.element?.querySelector(".suite-filter-input");
    this._restoreFilterFocus = Boolean(filterInput && document.activeElement === filterInput);
    this._filterSelection = this._restoreFilterFocus
      ? [filterInput.selectionStart, filterInput.selectionEnd]
      : null;

    return super._preRender(context, options);
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);

    const filterInput = this.element?.querySelector(".suite-filter-input");
    if (filterInput) {
      filterInput.addEventListener("input", () => {
        this._filterQuery = filterInput.value;
        this._applyFilter();
      });

      filterInput.addEventListener("paste", event => {
        const pasted = event.clipboardData?.getData("text");
        if (!pasted || !/[\r\n]/.test(pasted)) return;
        // Single-line inputs strip newlines on paste, which would glue IDs together.
        event.preventDefault();
        const normalized = pasted.split(/[\r\n]+/).map(s => s.trim()).filter(Boolean).join("; ");
        const start = filterInput.selectionStart ?? filterInput.value.length;
        const end = filterInput.selectionEnd ?? filterInput.value.length;
        filterInput.setRangeText(normalized, start, end, "end");
        this._filterQuery = filterInput.value;
        this._applyFilter();
      });

      filterInput.addEventListener("keydown", event => {
        if (event.key !== "Escape" || !filterInput.value) return;
        event.stopPropagation();
        filterInput.value = "";
        this._filterQuery = "";
        this._applyFilter();
      });
    }

    this._applyFilter();

    const body = this.element?.querySelector(".suite-body");
    if (body) body.scrollTop = this._scrollTop;

    if (this._restoreFilterFocus && filterInput) {
      filterInput.focus();
      if (this._filterSelection) {
        const [start, end] = this._filterSelection;
        filterInput.setSelectionRange(start, end);
      }
      this._restoreFilterFocus = false;
      this._filterSelection = null;
    }
  }


  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);

    let totalPassed = 0;
    let totalFailed = 0;
    let totalSkipped = 0;
    let totalDuration = 0;
    let hasAnyResult = false;

    const categories = [];
    for (const [key, entries] of TestRegistry.categories) {
      let catPassed = 0;
      let catFailed = 0;
      let catSkipped = 0;
      let catHasResults = false;

      const tests = entries.map(entry => {
        const result = this._results.get(this._key(entry));
        const status = result?.status ?? "pending";
        const duration = result?.duration ?? null;
        const error = result?.error ?? null;

        if (result) {
          catHasResults = true;
          hasAnyResult = true;
          if (status === "pass") { catPassed++; totalPassed++; }
          if (status === "fail") { catFailed++; totalFailed++; }
          if (status === "skip") { catSkipped++; totalSkipped++; }
          if (duration) totalDuration += duration;
        }

        return { name: entry.name, status, duration, error, testKey: this._key(entry) };
      });

      const catTotal = entries.length;
      categories.push({
        key,
        label: this._formatCategoryLabel(key),
        tests,
        total: catTotal,
        passed: catPassed,
        failed: catFailed,
        skipped: catSkipped,
        hasResults: catHasResults,
        isOpen: this._openCategories ? this._openCategories.has(key) : catHasResults,
        categoryCssClass: catFailed > 0 ? "has-failures" : "all-pass",
      });
    }

    const totalTests = TestRegistry.all.length;
    const summary = hasAnyResult ? {
      passed: totalPassed,
      skipped: totalSkipped,
      total: totalPassed + totalFailed,
      duration: totalDuration,
      cssClass: totalFailed > 0 ? "has-failures" : "all-pass",
    } : null;

    return {
      ...context,
      categories,
      totalTests,
      summary,
      isRunning: this._isRunning,
      filterQuery: this._filterQuery,
    };
  }

  _formatCategoryLabel(key) {
    return key.split("-").map(w => w[0].toUpperCase() + w.slice(1)).join(" ");
  }
}
