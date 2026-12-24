import type { Invite } from "../../auth/invites.ts";
import type { User } from "../../auth/users.ts";
import { ConfirmButton, CopyButton, Field, Notice } from "../components.tsx";
import { formatDate } from "../format.ts";
import type { FormState } from "../forms.ts";
import { AppPage } from "../layout.tsx";

const ROLE_LABELS = { owner: "Owner", member: "Member" } as const;

export interface TeamPageProps {
  user: User;
  members: readonly User[];
  invites: readonly Invite[];
  form: FormState;
  /** The link for an invite that was just made. The app cannot show it again. */
  inviteUrl?: string | undefined;
}

export function TeamPage({ user, members, invites, form, inviteUrl }: TeamPageProps) {
  const isOwner = user.role === "owner";
  return (
    <AppPage title="Team" user={user} section="team">
      <h1>Team</h1>
      {inviteUrl && (
        <Notice>
          <div>
            <p>
              Send this link to your teammate. It works once, for 7 days, and is shown only now.
            </p>
            <code>{inviteUrl}</code>
          </div>
          <CopyButton text={inviteUrl} label="Copy invite" />
        </Notice>
      )}
      <ul class="card list members" aria-label="Members">
        {members.map((member) => (
          <li key={member.id}>
            <div class="link-text">
              <div>
                <strong>{member.name}</strong> {member.id === user.id && "(you)"}
              </div>
              <div class="muted small">{member.email}</div>
            </div>
            <span class="muted small">{ROLE_LABELS[member.role]}</span>
            {isOwner && member.id !== user.id && (
              <ConfirmButton
                id={`remove-${member.id}`}
                action="Remove"
                target={member.name}
                title={`Remove ${member.name}?`}
                post={`/app/team/${member.id}/remove`}
              >
                They are signed out right away. Their links keep working.
              </ConfirmButton>
            )}
          </li>
        ))}
      </ul>

      {isOwner && (
        <div class="two">
          <section class="card stack-tight" aria-labelledby="invite-title">
            <h2 id="invite-title">Invite a teammate</h2>
            <form method="post" action="/app/team/invites">
              <Field
                name="email"
                label="Email"
                type="email"
                autocomplete="off"
                required
                form={form}
              />
              <div class="field">
                <label for="role">Role</label>
                <select id="role" name="role">
                  <option value="member">Member: manages links</option>
                  <option value="owner" selected={form.values.role === "owner"}>
                    Owner: also manages the team
                  </option>
                </select>
              </div>
              <button class="primary">Create invite link</button>
            </form>
          </section>
          <section class="card stack-tight" aria-labelledby="pending-title">
            <h2 id="pending-title">Pending invites</h2>
            {invites.length === 0 ? (
              <p class="muted">None.</p>
            ) : (
              <ul class="stack-tight">
                {invites.map((invite) => (
                  <li key={invite.id} class="split">
                    <div class="link-text">
                      <div>{invite.email}</div>
                      <div class="muted small">
                        {ROLE_LABELS[invite.role]}, until {formatDate(invite.expiresAt)}
                      </div>
                    </div>
                    <form
                      class="inline"
                      method="post"
                      action={`/app/team/invites/${invite.id}/revoke`}
                    >
                      <button class="quiet" aria-label={`Revoke the invite for ${invite.email}`}>
                        Revoke
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </AppPage>
  );
}

interface AccountPageProps {
  user: User;
  form: FormState;
  notice?: string | undefined;
}

export function AccountPage({ user, form, notice }: AccountPageProps) {
  return (
    <AppPage title="Account" user={user} section="account">
      <div>
        <h1>{user.name}</h1>
        <p class="muted">
          {user.email}, {ROLE_LABELS[user.role].toLowerCase()}
        </p>
      </div>
      {notice && <Notice>{notice}</Notice>}
      <div class="two">
        <section class="card stack-tight" aria-labelledby="password-title">
          <h2 id="password-title">Change password</h2>
          <form method="post" action="/app/account">
            <input type="hidden" name="username" value={user.email} autocomplete="username" />
            <Field
              name="currentPassword"
              label="Current password"
              type="password"
              autocomplete="current-password"
              required
              form={form}
            />
            <Field
              name="password"
              label="New password"
              type="password"
              autocomplete="new-password"
              required
              minlength={12}
              maxlength={128}
              hint="At least 12 characters. Your other sessions are signed out."
              form={form}
            />
            <button class="primary">Change password</button>
          </form>
        </section>
      </div>
    </AppPage>
  );
}
