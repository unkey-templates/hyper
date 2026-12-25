// Runs the public demo. It answers links and forms under /demo in this tab instead of sending them
// to the server, and draws the result with the same components.
import { hydrate, render } from "preact";
import { submit, visit } from "../demo/actions.ts";
import { demoView, type PageExtras } from "../demo/page.tsx";
import { DEMO_HOME, DEMO_ORIGIN, DEMO_SITE, sampleState } from "../demo/sample.ts";

const main = document.querySelector<HTMLElement>("#main[data-now]");
if (main) start(main);

function start(root: HTMLElement): void {
  let state = sampleState(new Date(root.dataset.now ?? Date.now()));

  function draw(extras?: PageExtras): void {
    const { title, view } = demoView(state, new URL(location.href), extras);
    document.title = `${title} | Hop`;
    render(view, root);
  }

  /** Opens an address in the demo the way a page load would: at the top, with the page in focus. */
  function open(path: string, extras?: PageExtras): void {
    const samePage = new URL(path, location.href).pathname === location.pathname;
    history.pushState(null, "", path);
    draw(extras);
    if (samePage && !extras) return;
    scrollTo(0, 0);
    root.focus({ preventScroll: true });
  }

  hydrate(demoView(state, new URL(location.href)).view, root);
  addEventListener("popstate", () => draw());

  document.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(link instanceof HTMLAnchorElement) || event.button !== 0) return;
    if (link.origin === DEMO_ORIGIN) {
      event.preventDefault();
      const visited = visit(state, link.pathname.slice(1));
      state = visited.state;
      draw({ notice: visited.notice });
      return;
    }
    if (link.origin === DEMO_SITE) {
      event.preventDefault();
      draw({ notice: "This destination is made up, so there is no page to open." });
      return;
    }
    const inDemo = link.pathname === DEMO_HOME || link.pathname.startsWith(`${DEMO_HOME}/`);
    const newTab = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (link.origin !== location.origin || !inDemo || link.hash || newTab) return;
    event.preventDefault();
    open(link.pathname + link.search);
  });

  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    event.preventDefault();
    // Searching happens on every key already.
    if (form.method === "get") return;
    const values = Object.fromEntries(
      [...new FormData(form)].filter((entry): entry is [string, string] => {
        return typeof entry[1] === "string";
      }),
    );
    const outcome = submit(state, new URL(form.action).pathname, values);
    if (!outcome) return;
    if ("form" in outcome) {
      draw({ form: outcome.form });
      root.querySelector<HTMLElement>("[aria-invalid]")?.focus();
      return;
    }
    state = outcome.state;
    open(outcome.path, { notice: outcome.notice });
  });

  document.addEventListener("input", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.name !== "q") return;
    const url = new URL(location.href);
    if (input.value) url.searchParams.set("q", input.value);
    else url.searchParams.delete("q");
    history.replaceState(null, "", url);
    draw();
  });
}
