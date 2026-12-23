import { api } from "./api.js";

const { Chart } = window;
const $ = (id) => document.getElementById(id);
const COLOR = { potable: "#19B978", unsafe: "#E5484D", bar: "#5E9BD9", line: "#0D1B2A", ink: "#121310", muted: "#46525F", grid: "#DCE4EE" };
const NAMES = { ph: "pH", Solids: "Solids (TDS)", Organic_carbon: "Organic carbon" };
const LABELS = ["Potable", "Non-potable"];
const verdict = (row) => LABELS[row.prediction ? 0 : 1];
const time = (iso) => new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

Chart.defaults.font.family = "Inter, sans-serif";
Chart.defaults.color = COLOR.muted;
Chart.defaults.maintainAspectRatio = false;
Object.assign(Chart.defaults.plugins.tooltip, { backgroundColor: "#0D1B2A", padding: 11, cornerRadius: 10 });
if (matchMedia("(prefers-reduced-motion: reduce)").matches) Chart.defaults.animation = false;

const charts = {};
let stats = null;
let view = "latest";

function draw(id, config) {
  if (charts[id]) {
    charts[id].data = config.data;
    charts[id].options = config.options;
    charts[id].update();
  } else {
    charts[id] = new Chart($(id), config);
  }
}

function drawPie() {
  const counts = [stats.potable, stats.non_potable];
  const { total } = stats;
  draw("pieChart", {
    type: "pie",
    data: {
      labels: LABELS.map((label, i) => `${label}: ${counts[i]}`),
      datasets: [{ data: counts, backgroundColor: [COLOR.potable, COLOR.unsafe], borderColor: "#fff", borderWidth: 3, hoverOffset: 8 }],
    },
    options: {
      layout: { padding: 8 },
      plugins: {
        legend: { position: "bottom", labels: { usePointStyle: true, padding: 18, color: COLOR.ink, font: { size: 13, weight: 600 } } },
        tooltip: { callbacks: { label: (c) => ` ${((c.parsed / total) * 100).toFixed(0)}% of samples` } },
      },
    },
  });
}

function drawBars() {
  const values = stats[view];
  const typical = stats.typical ?? {};
  const keys = Object.keys(values).filter((k) => typical[k]);
  draw("barChart", {
    type: "bar",
    data: {
      labels: keys.map((k) => NAMES[k] ?? k),
      datasets: [{ data: keys.map((k) => (values[k] / typical[k]) * 100), backgroundColor: COLOR.bar, hoverBackgroundColor: COLOR.line, borderRadius: 4, maxBarThickness: 18 }],
    },
    options: {
      indexAxis: "y",
      scales: {
        x: { beginAtZero: true, grid: { color: COLOR.grid }, border: { display: false }, ticks: { callback: (v) => `${v}%` } },
        y: { grid: { display: false }, ticks: { color: COLOR.ink, autoSkip: false } },
      },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (c) => {
          const key = keys[c.dataIndex];
          return [` Reading: ${values[key].toFixed(2)}`, ` Typical: ${typical[key].toFixed(2)}`, ` ${c.parsed.x.toFixed(0)}% of typical`];
        } } },
      },
    },
  });
}

function drawHistory() {
  const rows = stats.history;
  const datasets = [{
    label: "Potable score",
    data: rows.map((r) => r.score * 100),
    borderColor: COLOR.line, borderWidth: 2,
    pointBackgroundColor: rows.map((r) => (r.prediction ? COLOR.potable : COLOR.unsafe)),
    pointStyle: rows.map((r) => (r.prediction ? "circle" : "triangle")),
    pointBorderColor: "#fff", pointBorderWidth: 2, pointRadius: 7, pointHoverRadius: 9,
  }];
  if (stats.threshold !== null) {
    datasets.push({ label: "Cut-off", data: rows.map(() => stats.threshold * 100), borderColor: COLOR.muted, borderWidth: 1.5, borderDash: [6, 5], pointRadius: 0, pointHoverRadius: 0 });
  }
  draw("historyChart", {
    type: "line",
    data: { labels: rows.map((r) => `#${r.id}`), datasets },
    options: {
      interaction: { mode: "index", intersect: false },
      scales: {
        y: { min: 0, max: 100, grid: { color: COLOR.grid }, border: { display: false }, ticks: { callback: (v) => `${v}%` } },
        x: { grid: { display: false } },
      },
      plugins: {
        legend: { display: false },
        tooltip: { filter: (item) => item.datasetIndex === 0, callbacks: {
          title: ([item]) => (item ? `Sample ${item.label}, ${time(rows[item.dataIndex].created_at)}` : ""),
          label: (c) => ` ${verdict(rows[c.dataIndex])}, score ${c.parsed.y.toFixed(1)}%`,
        } },
      },
    },
  });
}

function drawTable() {
  const cell = (text, className = "") => Object.assign(document.createElement("td"), { textContent: text, className });
  const rows = [...stats.history].reverse().map((row) => {
    const tr = document.createElement("tr");
    tr.append(cell(time(row.created_at)), cell(verdict(row), `verdict ${row.prediction ? "p" : "n"}`), cell(`${(row.score * 100).toFixed(1)}%`, "num"));
    return tr;
  });
  if (!rows.length) {
    const empty = cell("No predictions yet");
    empty.colSpan = 3;
    rows.push(document.createElement("tr"));
    rows[0].append(empty);
  }
  $("historyRows").replaceChildren(...rows);
}

export async function refreshDashboard() {
  const error = $("statsError");
  try {
    stats = await api("stats");
  } catch (problem) {
    error.textContent = `${problem.message} The dashboard may be out of date.`;
    error.hidden = false;
    return;
  }
  error.hidden = true;
  for (const key of ["total", "potable", "non_potable"]) $(`kpi-${key}`).textContent = stats[key].toLocaleString("en");
  $("kpi-accuracy").textContent = stats.accuracy === null ? "Unavailable" : `${(stats.accuracy * 100).toFixed(1)}%`;
  $("dashboard").classList.toggle("no-data", !stats.total);
  drawTable();
  if (stats.total) {
    drawPie();
    drawBars();
    drawHistory();
  }
}

export function setupDashboard() {
  const buttons = document.querySelectorAll("[data-view]");
  buttons.forEach((button) => button.addEventListener("click", () => {
    view = button.dataset.view;
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
    if (stats?.total) drawBars();
  }));
  refreshDashboard();
}
