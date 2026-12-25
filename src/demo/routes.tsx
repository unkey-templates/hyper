import { Hyper } from "@hyper/core";
import { render } from "../web/html.ts";
import { DemoFrame } from "../web/layout.tsx";
import { demoView } from "./page.tsx";
import { DEMO_HOME, sampleState } from "./sample.ts";

const page = { meta: { internal: true } } as const;

function demoPage(req: Request): Response {
  const now = new Date();
  const { title, found, view } = demoView(sampleState(now), new URL(req.url));
  return render(
    <DemoFrame title={title} now={now}>
      {view}
    </DemoFrame>,
    found ? 200 : 404,
  );
}

/** The public demo. It takes no database and no session, so it cannot show real data. */
export function demoRoutes() {
  return new Hyper()
    .get(DEMO_HOME, page, ({ req }) => demoPage(req))
    .get(`${DEMO_HOME}/links/:id`, page, ({ req }) => demoPage(req));
}
