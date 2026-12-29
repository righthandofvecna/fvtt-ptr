const SVG_NS = "http://www.w3.org/2000/svg";
const RINGS = 5;
const CENTER_X = 140;
const CENTER_Y = 124;
const RADIUS = 80;
const LABEL_RADIUS = 104;

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function pointAt(index, count, radius) {
  const angle = (-Math.PI / 2) + ((Math.PI * 2) * index) / count;
  return {
    x: CENTER_X + Math.cos(angle) * radius,
    y: CENTER_Y + Math.sin(angle) * radius,
    angle,
  };
}

function pointsString(points) {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
}

export default class StatChartElement extends HTMLElement {
  static tagName = "ptu-stat-chart";
  static observedAttributes = ["data-chart", "show-legend"];

  #data = null;

  get data() {
    return this.#data;
  }

  set data(value) {
    this.#data = value;
    if (this.isConnected) this.#render();
  }

  connectedCallback() {
    if (!this.#data) this.#parseAttribute();
    this.#render();
  }

  attributeChangedCallback(name) {
    if (name === "data-chart") this.#parseAttribute();
    if (this.isConnected) this.#render();
  }

  #parseAttribute() {
    const raw = this.getAttribute("data-chart");
    if (!raw) {
      this.#data = null;
      return;
    }
    this.#data = JSON.parse(raw);
  }

  #render() {
    const data = this.#data;
    if (!data?.axes?.length) {
      this.replaceChildren();
      return;
    }

    const axes = data.axes;
    const count = axes.length;
    const datasets = data.datasets ?? [];
    const maxVal = data.max || Math.max(
      20,
      Math.ceil(Math.max(0, ...datasets.flatMap((d) => d.values ?? [])) / 10) * 10
    );

    const svg = svgEl("svg", {
      viewBox: "0 0 280 250",
      class: "stat-chart-svg",
      role: "img",
      "aria-label": data.ariaLabel ?? "Stat Spread Chart",
    });

    const gridGroup = svgEl("g", { class: "stat-chart-grid" });
    for (let ring = 1; ring <= RINGS; ring++) {
      const r = (RADIUS * ring) / RINGS;
      const pts = axes.map((_, i) => pointAt(i, count, r));
      gridGroup.append(svgEl("polygon", {
        points: pointsString(pts),
        class: "grid-ring",
      }));
    }
    for (let i = 0; i < count; i++) {
      const outer = pointAt(i, count, RADIUS);
      gridGroup.append(svgEl("line", {
        x1: CENTER_X,
        y1: CENTER_Y,
        x2: outer.x.toFixed(1),
        y2: outer.y.toFixed(1),
        class: "grid-spoke",
      }));
    }
    svg.append(gridGroup);

    const seriesGroup = svgEl("g", { class: "stat-chart-series" });
    for (const ds of datasets) {
      const role = ds.role ?? ds.id ?? "total";
      const values = ds.values ?? [];
      const pts = axes.map((_, i) => {
        const clamped = Math.max(0, Number(values[i] ?? 0));
        const r = (clamped / maxVal) * RADIUS;
        return pointAt(i, count, r);
      });
      seriesGroup.append(svgEl("polygon", {
        points: pointsString(pts),
        class: `series-polygon series-${role}`,
      }));

      if (role === "total") {
        for (let i = 0; i < count; i++) {
          const dot = svgEl("circle", {
            cx: pts[i].x.toFixed(1),
            cy: pts[i].y.toFixed(1),
            r: 3,
            class: "series-dot series-total-dot",
          });
          if (axes[i].tooltip) dot.setAttribute("data-tooltip", axes[i].tooltip);
          seriesGroup.append(dot);
        }
      }
    }
    svg.append(seriesGroup);

    const labelsGroup = svgEl("g", { class: "stat-chart-labels" });
    for (let i = 0; i < count; i++) {
      const axis = axes[i];
      const pos = pointAt(i, count, LABEL_RADIUS);
      const isBottom = Math.sin(pos.angle) > 0.25;
      const g = svgEl("g", {
        class: `axis-label${axis.nature ? ` nature-${axis.nature}` : ""}`,
        "data-stat": axis.key ?? "",
      });
      if (axis.tooltip) g.setAttribute("data-tooltip", axis.tooltip);

      const line1 = isBottom ? String(axis.value ?? "") : String(axis.label ?? "");
      const line2 = isBottom ? String(axis.label ?? "") : String(axis.value ?? "");
      const class1 = isBottom ? "axis-value" : "axis-name";
      const class2 = isBottom ? "axis-name" : "axis-value";

      const t1 = svgEl("text", {
        x: pos.x.toFixed(1),
        y: (pos.y - 6).toFixed(1),
        "text-anchor": "middle",
        "dominant-baseline": "central",
        class: class1,
      });
      t1.textContent = line1;

      const t2 = svgEl("text", {
        x: pos.x.toFixed(1),
        y: (pos.y + 8).toFixed(1),
        "text-anchor": "middle",
        "dominant-baseline": "central",
        class: class2,
      });
      t2.textContent = line2;

      g.append(t1, t2);
      labelsGroup.append(g);
    }
    svg.append(labelsGroup);

    const nodes = [svg];
    if (this.hasAttribute("show-legend") && datasets.length > 0) {
      const legend = document.createElement("div");
      legend.classList.add("stat-chart-legend");
      for (const ds of datasets) {
        const role = ds.role ?? ds.id ?? "total";
        const item = document.createElement("span");
        item.classList.add("legend-item", `series-${role}`);
        const swatch = document.createElement("span");
        swatch.classList.add("legend-swatch");
        const label = document.createElement("span");
        label.textContent = ds.label ?? ds.id;
        item.append(swatch, label);
        legend.append(item);
      }
      nodes.push(legend);
    }

    this.replaceChildren(...nodes);
  }
}
