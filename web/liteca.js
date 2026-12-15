/**
 * LiteCa Feature Cache on the canvas: the last run's report drawn on the node, and the six custom
 * values shown only while speed is custom.
 */

import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const NODE_ID = "LiteCaFeatureCache";
const EVENT = "liteca.report";

// The widget holding the speed, and the values only custom reads.
const SPEED_WIDGET = "settings";
const CUSTOM = "custom";
const CUSTOM_WIDGETS = ["gate_rank", "warmup_steps", "refresh_interval", "max_order", "forecast", "correction"];

// Height of the report panel in node units.
const PANEL_HEIGHT = 210;

const EMPTY = "Sample with the model to see which steps ran in full.";

const STYLE = `
.liteca-panel { box-sizing: border-box; width: 100%; height: 100%; overflow: auto; padding: 8px 10px;
  border-radius: 6px; background: rgba(0, 0, 0, 0.28); color: var(--fg-color, #ddd);
  font: 12px/1.45 system-ui, sans-serif; }
.liteca-panel .liteca-summary { font-weight: 600; margin-bottom: 6px; }
.liteca-panel .liteca-empty { opacity: 0.6; }
.liteca-panel .liteca-counts { display: flex; gap: 18px; margin-bottom: 6px; }
.liteca-panel .liteca-count b { display: block; font-size: 16px; }
.liteca-panel .liteca-count span, .liteca-panel th { opacity: 0.6; font-weight: 400; }
.liteca-panel table { border-collapse: collapse; width: 100%; }
.liteca-panel th { text-align: left; padding: 1px 10px 1px 0; vertical-align: top; white-space: nowrap; }
.liteca-panel td { padding: 1px 0; word-break: break-word; }
.liteca-panel .liteca-steps { font-family: ui-monospace, monospace; letter-spacing: 1px; }
`;

let styled = false;

/** Add the panel's style sheet to the page once. */
function addStyle() {
  if (styled) return;
  styled = true;
  const sheet = document.createElement("style");
  sheet.textContent = STYLE;
  document.head.appendChild(sheet);
}

/**
 * Fill the panel with one run's report, or with the empty line.
 *
 * @param {HTMLElement} panel - The panel element.
 * @param {object|null} report - `{summary, counts, facts}` from the server, or null.
 */
function draw(panel, report) {
  panel.replaceChildren();
  if (!report) {
    const empty = document.createElement("div");
    empty.className = "liteca-empty";
    empty.textContent = EMPTY;
    panel.appendChild(empty);
    return;
  }
  const summary = document.createElement("div");
  summary.className = "liteca-summary";
  summary.textContent = String(report.summary ?? "");
  panel.appendChild(summary);

  const counts = document.createElement("div");
  counts.className = "liteca-counts";
  for (const [name, value] of Object.entries(report.counts ?? {})) {
    const count = document.createElement("div");
    count.className = "liteca-count";
    const number = document.createElement("b");
    number.textContent = String(value);
    const label = document.createElement("span");
    label.textContent = name;
    count.append(number, label);
    counts.appendChild(count);
  }
  panel.appendChild(counts);

  const table = document.createElement("table");
  for (const [name, value] of Object.entries(report.facts ?? {})) {
    const row = table.insertRow();
    const head = document.createElement("th");
    head.textContent = name;
    const cell = row.insertCell();
    cell.textContent = String(value);
    if (name === "steps" || name === "plan") {
      cell.className = "liteca-steps";
      cell.title = "F = sampled in full, . = taken from the cache";
    }
    row.prepend(head);
  }
  panel.appendChild(table);
}

/**
 * Show the custom values only while speed is custom, and refit the node's height.
 *
 * @param {object} node - A LiteCa Feature Cache node.
 */
function presentSettings(node) {
  const widgets = node.widgets ?? [];
  const custom = widgets.find((widget) => widget.name === SPEED_WIDGET)?.value === CUSTOM;
  let moved = false;
  for (const name of CUSTOM_WIDGETS) {
    const widget = widgets.find((entry) => entry.name === name);
    if (!widget) continue;
    widget.options ??= {};
    if (Boolean(widget.hidden) === !custom && Boolean(widget.options.hidden) === !custom) continue;
    widget.hidden = !custom;
    widget.options.hidden = !custom;
    moved = true;
  }
  if (!moved) return;
  const fitted = node.computeSize?.();
  if (fitted) node.setSize?.([Math.max(node.size?.[0] ?? 0, fitted[0]), fitted[1]]);
  node.setDirtyCanvas?.(true, true);
}

// Node id -> its panel element, for the reports the server sends.
const panels = new Map();

app.registerExtension({
  name: "LiteCa.FeatureCache",

  setup() {
    api.addEventListener(EVENT, (event) => {
      const report = event.detail ?? {};
      const id = String(report.node ?? "");
      const panel = panels.get(id) ?? panels.get(id.split(":").pop());
      if (panel) draw(panel, report);
    });
  },

  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== NODE_ID) return;
    const proto = nodeType.prototype;

    const onNodeCreated = proto.onNodeCreated;
    proto.onNodeCreated = function (...args) {
      const result = onNodeCreated?.apply(this, args);
      addStyle();
      const panel = document.createElement("div");
      panel.className = "liteca-panel";
      draw(panel, null);
      this.addDOMWidget("liteca_report", "liteca_report", panel, {
        serialize: false,
        getMinHeight: () => PANEL_HEIGHT,
      });
      panels.set(String(this.id), panel);

      const speed = this.widgets?.find((widget) => widget.name === SPEED_WIDGET);
      if (speed) {
        const callback = speed.callback;
        speed.callback = (...values) => {
          const answer = callback?.apply(speed, values);
          presentSettings(this);
          return answer;
        };
      }
      presentSettings(this);

      const onRemoved = this.onRemoved;
      this.onRemoved = function (...removed) {
        panels.delete(String(this.id));
        return onRemoved?.apply(this, removed);
      };
      return result;
    };

    const onConfigure = proto.onConfigure;
    proto.onConfigure = function (...args) {
      const result = onConfigure?.apply(this, args);
      // A loaded node gets its saved id after creation.
      for (const [id, panel] of panels) {
        if (panel.isConnected && this.widgets?.some((widget) => widget.element === panel)) panels.delete(id);
      }
      const own = this.widgets?.find((widget) => widget.name === "liteca_report")?.element;
      if (own) panels.set(String(this.id), own);
      presentSettings(this);
      return result;
    };
  },
});
