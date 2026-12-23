// 3D page furniture: the ring of nine readings, tilting panels and the motion switch.
import { startScene } from "./scene.js";

const root = document.documentElement;

function setupRing() {
  const ring = document.querySelector(".ring");
  const cards = [...ring.children];
  const names = [...document.querySelectorAll(".ring-names button")];
  const stage = ring.parentElement;
  const step = 360 / cards.length;
  let turn = 0; // whole steps, not wrapped, so the ring always takes the short way round
  let start = null;

  function show(offset = 0) {
    const position = turn + offset;
    ring.style.setProperty("--turn", `${-position * step}deg`);
    const front = ((Math.round(position) % cards.length) + cards.length) % cards.length;
    cards.forEach((card, i) => {
      let away = Math.abs(i - (((position % cards.length) + cards.length) % cards.length));
      away = Math.min(away, cards.length - away);
      card.style.setProperty("--fade", Math.max(0, 1 - away * 0.36).toFixed(2));
      card.classList.toggle("front", i === front);
      card.setAttribute("aria-hidden", String(i !== front));
    });
    names.forEach((name, i) => name.setAttribute("aria-pressed", String(i === front)));
  }
  function go(index) {
    let move = (index - turn) % cards.length;
    if (move > cards.length / 2) move -= cards.length;
    if (move < -cards.length / 2) move += cards.length;
    turn += move;
    show();
  }
  names.forEach((name, i) => name.addEventListener("click", () => go(i)));
  document.querySelector(".ring-back").addEventListener("click", () => go(turn - 1));
  document.querySelector(".ring-next").addEventListener("click", () => go(turn + 1));

  stage.addEventListener("pointerdown", (event) => {
    if (event.button) return;
    start = event.clientX;
    stage.setPointerCapture(event.pointerId);
    ring.classList.add("dragging");
  });
  stage.addEventListener("pointermove", (event) => { if (start !== null) show((start - event.clientX) / 230); });
  const release = (event) => {
    if (start === null) return;
    const moved = event.type === "pointerup" ? (start - event.clientX) / 230 : 0;
    start = null;
    ring.classList.remove("dragging");
    turn += Math.abs(moved) > 0.18 && Math.abs(moved) < 0.5 ? Math.sign(moved) : Math.round(moved);
    show();
  };
  stage.addEventListener("pointerup", release);
  stage.addEventListener("pointercancel", release);
  show();
}

function setupTilt() {
  if (!matchMedia("(hover: hover)").matches) return;
  document.querySelectorAll(".tilt").forEach((el) => {
    el.addEventListener("pointermove", (event) => {
      if (root.classList.contains("still")) return;
      const box = el.getBoundingClientRect();
      el.style.setProperty("--ry", `${((event.clientX - box.left) / box.width - 0.5) * 12}deg`);
      el.style.setProperty("--rx", `${(0.5 - (event.clientY - box.top) / box.height) * 12}deg`);
    });
    el.addEventListener("pointerleave", () => { el.style.removeProperty("--rx"); el.style.removeProperty("--ry"); });
  });
}

function savedMotion() {
  try { return localStorage.getItem("motion"); } catch { return null; }
}

export function setupDepth() {
  setupRing();
  setupTilt();
  const scene = startScene(document.getElementById("scene"), document.querySelector(".drop-slot"), document.getElementById("result"));
  const button = document.getElementById("motionButton");
  function setMotion(on) {
    root.classList.toggle("still", !on);
    button.setAttribute("aria-pressed", String(on));
    if (scene) scene.setMotion(on);
  }
  button.addEventListener("click", () => {
    const on = button.getAttribute("aria-pressed") !== "true";
    setMotion(on);
    try { localStorage.setItem("motion", on ? "on" : "off"); } catch { /* the choice just isn't remembered */ }
  });
  const saved = savedMotion();
  setMotion(saved ? saved === "on" : !matchMedia("(prefers-reduced-motion: reduce)").matches);
}
