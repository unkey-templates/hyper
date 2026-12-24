import type { ComponentChildren } from "preact";
import type { User } from "../auth/users.ts";
import { asset } from "./assets.ts";

function Document({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{`${title} | Hop`}</title>
        <link rel="icon" href={asset("favicon.svg")} type="image/svg+xml" />
        <link rel="stylesheet" href={asset("app.css")} />
        <script type="module" src={asset("app.js")} />
      </head>
      <body>{children}</body>
    </html>
  );
}

function Brand() {
  return (
    <a class="brand" href="/app">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M4 17a8 8 0 0 1 16 0"
          fill="none"
          stroke="currentColor"
          stroke-width="2.6"
          stroke-linecap="round"
        />
        <circle cx="20" cy="17" r="2.2" fill="currentColor" />
      </svg>
      Hop
    </a>
  );
}

const SECTIONS = [
  { id: "links", href: "/app", label: "Links" },
  { id: "team", href: "/app/team", label: "Team" },
  { id: "docs", href: "/docs", label: "API" },
] as const;

export type Section = (typeof SECTIONS)[number]["id"] | "account";

interface AppPageProps {
  title: string;
  user: User;
  section: Section;
  children: ComponentChildren;
}

/** A page for signed-in teammates. */
export function AppPage({ title, user, section, children }: AppPageProps) {
  return (
    <Document title={title}>
      <a class="skip" href="#main">
        Skip to content
      </a>
      <header class="bar">
        <div class="bar-inner">
          <Brand />
          <nav class="nav" aria-label="Main">
            {SECTIONS.map(({ id, href, label }) => (
              <a key={id} href={href} aria-current={id === section ? "page" : undefined}>
                {label}
              </a>
            ))}
          </nav>
          <div class="who">
            <a href="/app/account" aria-current={section === "account" ? "page" : undefined}>
              {user.name}
            </a>
            <form class="inline" method="post" action="/logout">
              <button class="plain small">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main id="main" class="stack">
        {children}
      </main>
    </Document>
  );
}

/** A narrow page for visitors who are not signed in. */
export function LonePage({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <Document title={title}>
      <main class="lone">
        <Brand />
        {children}
      </main>
    </Document>
  );
}
