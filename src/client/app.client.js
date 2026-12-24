// Every page works without this file. It adds copy buttons and chart tooltips.

// Screen readers announce changes to this element. The label of a button is not announced.
const announcement = document.createElement("div");
announcement.className = "visually-hidden";
announcement.setAttribute("role", "status");
document.body.append(announcement);

for (const button of document.querySelectorAll("button[data-copy]")) {
  if (!(button instanceof HTMLButtonElement)) continue;
  button.hidden = false;
  const label = button.textContent;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy ?? "");
      button.textContent = "Copied";
    } catch {
      button.textContent = "Copy failed";
    }
    announcement.textContent = button.textContent;
    setTimeout(() => {
      button.textContent = label;
      announcement.textContent = "";
    }, 1500);
  });
}

for (const chart of document.querySelectorAll(".chart")) {
  const tip = chart.querySelector(".tip");
  if (!(tip instanceof HTMLElement)) continue;
  const value = document.createElement("strong");
  const date = document.createElement("span");
  tip.append(value, date);

  /** @param {Event} event */
  const show = (event) => {
    const hit = event.target;
    if (!(hit instanceof SVGElement) || !hit.classList.contains("hit")) return;
    value.textContent = hit.dataset.value ?? "";
    date.textContent = hit.dataset.date ?? "";
    tip.hidden = false;
    const frame = chart.getBoundingClientRect();
    const box = hit.getBoundingClientRect();
    const center = box.left + box.width / 2 - frame.left - tip.offsetWidth / 2;
    const left = Math.max(0, Math.min(center, frame.width - tip.offsetWidth));
    tip.style.transform = `translate(${left}px, ${-tip.offsetHeight / 2}px)`;
  };
  const hide = () => {
    tip.hidden = true;
  };
  /** @param {Event} event */
  const move = (event) => {
    if (!(event instanceof KeyboardEvent)) return;
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const days = [...chart.querySelectorAll(".hit")];
    const next = step && days[days.indexOf(/** @type {Element} */ (event.target)) + step];
    if (!(next instanceof SVGElement)) return;
    event.preventDefault();
    next.focus();
  };
  chart.addEventListener("keydown", move);
  chart.addEventListener("pointerover", show);
  chart.addEventListener("focusin", show);
  chart.addEventListener("pointerleave", hide);
  chart.addEventListener("focusout", hide);
}
