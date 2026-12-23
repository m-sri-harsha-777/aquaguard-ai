import { refreshDashboard, setupDashboard } from "./dashboard.js";
import { setupDepth } from "./depth.js";
import { setupContact, setupPrediction } from "./forms.js";

const { bootstrap } = window;

setupPrediction(refreshDashboard);
setupContact();
setupDashboard();
setupDepth();

document.querySelectorAll('[data-bs-toggle="tooltip"]').forEach((el) => new bootstrap.Tooltip(el));

// Close the mobile menu after choosing a link.
const menu = document.getElementById("navLinks");
menu.addEventListener("click", (event) => {
  if (event.target.closest("a") && menu.classList.contains("show")) bootstrap.Collapse.getOrCreateInstance(menu).hide();
});

// Highlight the section being read. Sections without a menu link keep the previous highlight.
const links = [...document.querySelectorAll("#navLinks .nav-link")];
const sections = links.map((link) => document.querySelector(link.hash));
function highlight() {
  const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
  const reached = sections.filter((s) => s.getBoundingClientRect().top <= innerHeight * 0.35).length;
  const current = atEnd ? sections.length - 1 : Math.max(0, reached - 1);
  links.forEach((link, i) => {
    link.classList.toggle("active", i === current);
    if (i === current) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  });
}
addEventListener("scroll", highlight, { passive: true });
highlight();

// Fade cards in as they scroll into view.
const observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
  if (!entry.isIntersecting) return;
  entry.target.classList.add("seen");
  observer.unobserve(entry.target);
}), { threshold: 0.08 });
document.documentElement.classList.add("js");
document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));
