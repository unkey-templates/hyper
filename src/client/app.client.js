// Every page works without this file. It makes copy buttons and chart tooltips work. It listens on
// the document, so it also covers what the demo draws later.

// Screen readers announce changes to this element. The label of a button is not announced.
const announcement = document.createElement("div");
announcement.className = "visually-hidden";
announcement.setAttribute("role", "status");
document.body.append(announcement);

/** @param {EventTarget | null} target @param {string} selector */
const closest = (target, selector) => (target instanceof Element ? target.closest(selector) : null);

document.addEventListener("click", async (event) => {
  const button = closest(event.target, "button[data-copy]");
  if (!(button instanceof HTMLButtonElement) || button.dataset.label) return;
  // The text node stays in place, because the demo keeps a reference to it.
  const text = button.firstChild;
  if (!(text instanceof Text)) return;
  const label = text.data;
  button.dataset.label = label;
  try {
    await navigator.clipboard.writeText(button.dataset.copy ?? "");
    text.data = "Copied";
  } catch {
    text.data = "Copy failed";
  }
  announcement.textContent = text.data;
  setTimeout(() => {
    text.data = label;
    delete button.dataset.label;
    announcement.textContent = "";
  }, 1500);
});

/** @type {HTMLElement | undefined} */
let openTip;

const hide = () => {
  if (openTip) openTip.hidden = true;
  openTip = undefined;
};

/** @param {Event} event */
const show = (event) => {
  const hit = closest(event.target, ".chart .hit");
  const chart = hit?.closest(".chart");
  const tip = chart?.querySelector(".tip");
  if (!chart || !(hit instanceof SVGElement) || !(tip instanceof HTMLElement)) return hide();
  const [value, date] = tip.children;
  if (!value || !date) return;
  value.textContent = hit.dataset.value ?? "";
  date.textContent = hit.dataset.date ?? "";
  if (tip !== openTip) hide();
  openTip = tip;
  tip.hidden = false;
  const frame = chart.getBoundingClientRect();
  const box = hit.getBoundingClientRect();
  const center = box.left + box.width / 2 - frame.left - tip.offsetWidth / 2;
  const left = Math.max(0, Math.min(center, frame.width - tip.offsetWidth));
  tip.style.transform = `translate(${left}px, ${-tip.offsetHeight / 2}px)`;
};

document.addEventListener("pointerover", show);
document.addEventListener("focusin", show);
document.addEventListener("focusout", hide);
document.documentElement.addEventListener("pointerleave", hide);

document.addEventListener("keydown", (event) => {
  const hit = closest(event.target, ".chart .hit");
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!hit || !step) return;
  const days = [...(hit.closest(".chart")?.querySelectorAll(".hit") ?? [])];
  const next = days[days.indexOf(hit) + step];
  if (!(next instanceof SVGElement)) return;
  event.preventDefault();
  next.focus();
});
