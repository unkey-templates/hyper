import type { ComponentChildren } from "preact";
import type { FormState } from "./forms.ts";

interface FieldProps {
  name: string;
  label: string;
  form: FormState;
  hint?: string;
  value?: string;
  class?: string;
  type?: "text" | "email" | "password" | "date";
  autocomplete?: string;
  autocapitalize?: "none";
  inputmode?: "url";
  spellcheck?: boolean;
  placeholder?: string;
  required?: boolean;
  autofocus?: boolean;
  minlength?: number;
  maxlength?: number;
}

/** A labeled input that shows its error and what was typed before the error. */
export function Field({
  name,
  label,
  form,
  hint,
  value,
  type = "text",
  class: className = "",
  ...input
}: FieldProps) {
  const error = form.errors[name];
  const note = error ?? hint;
  return (
    <div class={`field ${className}`}>
      <label for={name}>{label}</label>
      <input
        {...input}
        // Preact types each kind of input on its own, so TypeScript rejects a union of kinds.
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
        type={type as "text"}
        id={name}
        name={name}
        value={form.values[name] ?? value}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={note ? `${name}-note` : undefined}
      />
      {note && (
        <p id={`${name}-note`} class={error ? "error" : "muted small"}>
          {note}
        </p>
      )}
    </div>
  );
}

export function Notice({ bad = false, children }: { bad?: boolean; children: ComponentChildren }) {
  return (
    <div class={`notice ${bad ? "bad" : ""}`} role={bad ? "alert" : "status"}>
      {children}
    </div>
  );
}

/** The style sheet hides it when scripts are off, because copying needs JavaScript. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  return (
    <button type="button" class="quiet" data-copy={text} aria-label={`${label} ${text}`}>
      {label}
    </button>
  );
}

interface ConfirmProps {
  id: string;
  /** The label of the button that opens the dialog and of the one that confirms. */
  action: string;
  /** What the action is about, for screen readers. */
  target: string;
  title: string;
  /** Where confirming posts to. */
  post: string;
  children: ComponentChildren;
}

/** A button that asks before it posts. The dialog is a popover, so it needs no JavaScript. */
export function ConfirmButton({ id, action, target, title, post, children }: ConfirmProps) {
  return (
    <>
      <button
        type="button"
        class="quiet danger"
        popovertarget={id}
        aria-label={`${action} ${target}`}
      >
        {action}
      </button>
      <div id={id} popover="auto" role="dialog" aria-labelledby={`${id}-title`}>
        <form method="post" action={post}>
          <h2 id={`${id}-title`}>{title}</h2>
          <p class="muted">{children}</p>
          <div class="row">
            <button class="danger">{action}</button>
            <button type="button" popovertarget={id} popovertargetaction="hide" autofocus>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
