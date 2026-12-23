import { api } from "./api.js";
import { hideInsight, showInsight } from "./insight.js";

const $ = (id) => document.getElementById(id);
const percent = (n) => `${(n * 100).toFixed(1)}%`;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

function setFieldError(input, message) {
  input.classList.toggle("is-invalid", Boolean(message));
  input.setAttribute("aria-invalid", String(Boolean(message)));
  $(`e-${input.name}`).textContent = message;
}

function showErrors(form, fields) {
  form.querySelectorAll("input, textarea").forEach((input) => setFieldError(input, fields[input.name] ?? ""));
  form.querySelector(".is-invalid")?.focus();
}

function showAlert(element, message, ok = false) {
  element.textContent = message;
  element.hidden = !message;
  element.classList.toggle("ok", ok);
}

function readingError(input) {
  const { label } = input.dataset;
  if (input.validity.badInput) return `${label} must be a number.`;
  if (input.value.trim() === "") return `Enter a value for ${label}.`;
  if (Number(input.value) < Number(input.min) || Number(input.value) > Number(input.max)) {
    return `${label} must be between 0 and ${Number(input.max).toLocaleString("en")}.`;
  }
  return "";
}

function showResult(result, data, actual) {
  const potable = data.prediction === 1;
  $("resultTitle").textContent = potable ? "POTABLE WATER" : "NON-POTABLE WATER";
  $("resultMessage").textContent = `The model predicts this sample as ${potable ? "potable" : "non-potable"}.`;
  $("resultClass").textContent = data.prediction;
  $("resultScore").textContent = percent(data.score);
  $("meterFill").style.width = percent(data.score);
  $("meterMark").style.left = percent(data.threshold);
  $("resultNote").textContent = `A score above ${percent(data.threshold)} is classed as potable. ${potable
    ? "The model can be wrong, so confirm with a lab test before drinking."
    : "Send this water for laboratory testing."}`;
  const outside = data.outside_training_range;
  $("rangeWarning").hidden = !outside.length;
  $("rangeWarning").textContent = `Outside the range the model learned from, so this result is unreliable: ${outside.join(", ")}.`;
  const beyond = data.reasons.filter((r) => r.guide_check !== "within").length;
  $("guideWarning").hidden = !(potable && beyond);
  $("guideWarning").textContent = `Be careful: ${beyond} of 9 readings ${beyond === 1 ? "is" : "are"} outside common guide limits, even though the model says potable.`;
  // Samples from the test set come with their real label, so the visitor can check the answer.
  const right = actual === data.prediction;
  $("truth").hidden = actual === null;
  $("truth").className = `truth ${right ? "right" : "wrong"}`;
  $("truth").textContent = `Dataset label: ${actual ? "potable" : "non-potable"}. The model got this one ${right ? "right" : "wrong"}.`;
  result.dataset.state = potable ? "potable" : "unsafe";
}

export function setupPrediction(onPrediction) {
  const form = $("predictForm");
  const result = $("result");
  const alert = $("formAlert");
  const button = form.querySelector("[type=submit]");
  const buttonText = button.querySelector(".button-text");
  const inputs = [...form.querySelectorAll("input")];
  let revision = 0; // changes whenever the readings do
  let actual = null; // real label, known only for an unedited dataset sample

  // An old result must not sit beside readings that have since changed.
  function readingsChanged() {
    revision += 1;
    actual = null;
    hideInsight();
    if (!button.disabled) result.dataset.state = "empty";
    showAlert(alert, "");
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    showAlert(alert, "");
    const errors = Object.fromEntries(inputs.map((i) => [i.name, readingError(i)]).filter(([, e]) => e));
    showErrors(form, errors);
    if (Object.keys(errors).length) {
      result.dataset.state = "empty";
      showAlert(alert, "Check the highlighted fields.");
      return;
    }

    const submitted = revision;
    hideInsight();
    button.disabled = true;
    button.classList.add("busy");
    buttonText.textContent = "ANALYZING…";
    result.dataset.state = "loading";
    try {
      const values = Object.fromEntries(inputs.map((i) => [i.name, Number(i.value)]));
      // The short pause only stops the loading animation from flickering.
      const [data] = await Promise.all([api("predict", values), pause(600)]);
      if (submitted === revision) {
        showResult(result, data, actual);
        showInsight(values, data);
      } else result.dataset.state = "empty";
      onPrediction();
    } catch (error) {
      showErrors(form, error.fields ?? {});
      $("resultError").textContent = error.message;
      result.dataset.state = "error";
    } finally {
      button.disabled = false;
      button.classList.remove("busy");
      buttonText.textContent = "ANALYZE WATER QUALITY";
      if (matchMedia("(max-width: 991px)").matches) result.scrollIntoView({ block: "center" });
    }
  });

  form.addEventListener("input", (event) => {
    readingsChanged();
    setFieldError(event.target, "");
  });
  form.addEventListener("reset", () => {
    readingsChanged();
    showErrors(form, {});
  });

  form.querySelectorAll("[data-sample]").forEach((choice) => choice.addEventListener("click", async () => {
    try {
      const sample = await api(`sample?predicted=${choice.dataset.sample}`);
      inputs.forEach((input) => { input.value = sample.readings[input.name]; });
      readingsChanged();
      actual = sample.actual;
      showErrors(form, {});
    } catch (error) {
      showAlert(alert, error.message);
    }
  }));
}

export function setupContact() {
  const form = $("contactForm");
  if (!form) return; // the public website has no contact form
  const alert = $("contactAlert");
  const button = form.querySelector("button");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showAlert(alert, "");
    button.disabled = true;
    try {
      await api("contact", { email: form.elements.email.value, message: form.elements.message.value });
      showErrors(form, {});
      form.reset();
      showAlert(alert, "Thank you. Your message has been saved for the team.", true);
    } catch (error) {
      showErrors(form, error.fields ?? {});
      showAlert(alert, error.message);
    } finally {
      button.disabled = false;
    }
  });
}
