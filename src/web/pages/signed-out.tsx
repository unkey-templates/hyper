import type { Invite } from "../../auth/invites.ts";
import { DEMO_HOME } from "../../demo/sample.ts";
import { Field, Notice } from "../components.tsx";
import type { FormState } from "../forms.ts";
import { LonePage } from "../layout.tsx";

interface LoginProps {
  form: FormState;
  next: string;
  /** True before the first account exists. */
  fresh: boolean;
}

export function LoginPage({ form, next, fresh }: LoginProps) {
  return (
    <LonePage title="Sign in">
      <h1>Sign in</h1>
      {fresh && (
        <Notice>
          <p>
            There are no accounts yet. Create the first one with <code>bun run user:create</code>.
          </p>
        </Notice>
      )}
      {form.errors.form && <Notice bad>{form.errors.form}</Notice>}
      <form method="post" action="/login">
        <input type="hidden" name="next" value={next} />
        <Field
          name="email"
          label="Email"
          type="email"
          autocomplete="username"
          required
          autofocus
          form={form}
        />
        <Field
          name="password"
          label="Password"
          type="password"
          autocomplete="current-password"
          required
          form={form}
        />
        <button class="primary">Sign in</button>
      </form>
      <section class="card try" aria-labelledby="try-title">
        <h2 id="try-title">New to Hop?</h2>
        <p class="muted small">
          Explore the dashboard with sample links and click stats. No account needed.
        </p>
        <a class="button" href={DEMO_HOME}>
          Try the live demo
        </a>
      </section>
      <p class="muted small">Joining a team? Ask an owner for an invite.</p>
    </LonePage>
  );
}

interface AcceptInviteProps {
  invite: Invite;
  token: string;
  form: FormState;
}

export function AcceptInvitePage({ invite, token, form }: AcceptInviteProps) {
  return (
    <LonePage title="Join your team">
      <h1>Join your team</h1>
      <p>
        You were invited as <strong>{invite.email}</strong>.
      </p>
      <form method="post" action="/invite">
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="username" value={invite.email} autocomplete="username" />
        <Field name="name" label="Your name" autocomplete="name" required autofocus form={form} />
        <Field
          name="password"
          label="Password"
          type="password"
          autocomplete="new-password"
          required
          minlength={12}
          maxlength={128}
          hint="At least 12 characters."
          form={form}
        />
        <button class="primary">Create account</button>
      </form>
    </LonePage>
  );
}

interface MessageProps {
  title: string;
  detail: string;
  action?: { href: string; label: string };
}

export function MessagePage({ title, detail, action }: MessageProps) {
  return (
    <LonePage title={title}>
      <h1>{title}</h1>
      <p class="muted">{detail}</p>
      {action && (
        <p>
          <a href={action.href}>{action.label}</a>
        </p>
      )}
    </LonePage>
  );
}
