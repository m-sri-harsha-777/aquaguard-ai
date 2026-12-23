// Explains a prediction: what moved the score, and what would happen if one reading changed.
import { api } from "./api.js";

const { Chart } = window;
const $ = (id) => document.getElementById(id);
const show = (n) => n.toLocaleString("en", { maximumFractionDigits: Math.abs(n) < 100 ? 2 : 0 });
let chart = null;
let curve = null;
let factor = null;
let request = 0; // a slow reply must not replace a newer one

export function hideInsight() {
  request += 1;
  $("insight").hidden = true;
}

function make(tag, text, className = "") {
  return Object.assign(document.createElement(tag), { textContent: text, className });
}

function moveTo(index) {
  const score = curve.scores[index];
  const potable = score > curve.threshold;
  $("whatValue").textContent = `${show(curve.values[index])} ${factor.unit}`.trim();
  $("whatScore").textContent = `${(score * 100).toFixed(1)}%`;
  $("whatVerdict").textContent = potable ? "POTABLE" : "NON-POTABLE";
  $("whatVerdict").className = potable ? "" : "n";
  $("whatSlider").setAttribute("aria-valuetext", `${$("whatValue").textContent}, score ${$("whatScore").textContent}, ${potable ? "potable" : "non-potable"}`);
  chart.data.datasets[0].data = [{ x: curve.values[index], y: score * 100 }];
  chart.update();
}

function drawCurve() {
  const { values, scores, threshold } = curve;
  const ends = [values[0], values.at(-1)];
  const data = { datasets: [
    { data: [{ x: values[curve.start], y: scores[curve.start] * 100 }], pointBackgroundColor: (point) => (point.raw?.y > threshold * 100 ? "#0E7A4F" : "#C62F36"), pointRadius: 8, pointHoverRadius: 8, borderColor: "#fff", borderWidth: 2 },
    { data: values.map((x, i) => ({ x, y: scores[i] * 100 })), borderColor: "#2F6FB0", borderWidth: 2, pointRadius: 0, pointHoverRadius: 0 },
    { data: ends.map((x) => ({ x, y: threshold * 100 })), borderColor: "#46525F", borderWidth: 1.5, borderDash: [6, 5], pointRadius: 0, pointHoverRadius: 0 },
  ] };
  const options = {
    animation: false,
    events: [], // the slider controls this chart, not the mouse
    scales: {
      x: { type: "linear", min: ends[0], max: ends[1], grid: { display: false }, ticks: { maxTicksLimit: 6, callback: show }, title: { display: true, text: [factor.label, factor.unit && `(${factor.unit})`].filter(Boolean).join(" ") } },
      y: { min: 0, max: 100, grid: { color: "#DCE4EE" }, border: { display: false }, ticks: { stepSize: 25, callback: (v) => `${v}%` }, title: { display: true, text: "Potable score" } },
    },
    plugins: { legend: { display: false }, tooltip: { enabled: false } },
  };
  if (chart) {
    chart.data = data;
    chart.options = options;
  } else {
    chart = new Chart($("whatChart"), { type: "line", data, options });
  }
}

async function explore(values, reason) {
  const mine = ++request;
  document.querySelectorAll(".reason").forEach((row) => row.setAttribute("aria-pressed", String(row.dataset.key === reason.key)));
  try {
    const reply = await api("explore", { ...values, factor: reason.key });
    if (mine !== request) return;
    curve = reply;
    factor = reason;
    $("whatError").hidden = true;
    $("whatName").textContent = reason.label;
    drawCurve();
    $("whatSlider").max = curve.values.length - 1;
    $("whatSlider").value = curve.start;
    moveTo(curve.start);
  } catch (error) {
    if (mine !== request) return;
    $("whatError").textContent = error.message;
    $("whatError").hidden = false;
  }
}

export function showInsight(values, data) {
  const { reasons } = data;
  const largest = Math.max(0.01, ...reasons.map((r) => Math.abs(r.effect)));
  $("reasons").replaceChildren(...reasons.map((reason) => {
    const row = Object.assign(document.createElement("button"), { type: "button", className: "reason" });
    row.dataset.key = reason.key;
    const name = make("span", "");
    const reading = `${show(reason.value)} ${reason.unit}`.trim();
    name.append(make("strong", reason.label), make("small", reason.guide_check === "within"
      ? `${reading}, within guide`
      : `${reading}, ${reason.guide_check} guide (${reason.guide.trim()})`, reason.guide_check === "within" ? "" : "off"));
    const bar = make("span", "", "bar");
    const fill = make("i", "", reason.effect < 0 ? "minus" : "");
    fill.style.width = `${(Math.abs(reason.effect) / largest) * 50}%`;
    bar.append(fill);
    const points = (reason.effect * 100).toFixed(1);
    row.append(name, bar, make("b", `${reason.effect > 0 && points !== "0.0" ? "+" : ""}${points.replace("-0.0", "0.0").replace("-", "−")}`));
    row.addEventListener("click", () => explore(values, reason));
    return row;
  }));
  const beyond = reasons.filter((r) => r.guide_check !== "within").length;
  $("guideSummary").textContent = `Bars are in percentage points. ${beyond} of 9 readings ${beyond === 1 ? "is" : "are"} outside commonly quoted guide limits. The model does not use these limits; it learned only from the dataset.`;
  $("insight").hidden = false;
  explore(values, reasons[0]);
}

$("whatSlider").addEventListener("input", (event) => moveTo(Number(event.target.value)));
