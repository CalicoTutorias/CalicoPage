"use client";

import { useId, useState } from 'react';
import { Check, Circle, Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PASSWORD_MIN_LENGTH } from '@/shared/utils/validation';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';

/** Look of every input and select of the access forms. 16px: iPhones zoom in on anything smaller. */
export const CONTROL =
  "min-h-[var(--control-h-lg)] w-full min-w-0 rounded-[var(--control-radius)] border border-[var(--calico-slate-300)] bg-[var(--card)] px-[var(--control-pad-x)] text-[length:var(--type-body)] text-[var(--calico-ink)] outline-none placeholder:text-[var(--calico-slate-500)] focus-visible:border-[var(--role-line)] focus-visible:ring-2 focus-visible:ring-[var(--role-text)] disabled:cursor-not-allowed disabled:opacity-60";

/**
 * A label, its control and what goes under it. `children` receives the props
 * that tie the control to them: `(control) => <input {...control} />`.
 */
export function Field({ label, help, error, className, children }) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error || help;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-[length:var(--type-label)] font-medium text-[var(--calico-ink)]">{label}</label>
      {children({ id, className: CONTROL, "aria-describedby": note ? noteId : undefined, "aria-invalid": error ? true : undefined })}
      {note && (
        <p id={noteId} className={cn("text-[length:var(--type-caption)]", error ? "text-[var(--calico-danger-strong)]" : "text-[var(--calico-body-muted)]")}>
          {note}
        </p>
      )}
    </div>
  );
}

export function TextField({ label, help, error, ...input }) {
  return <Field label={label} help={help} error={error}>{(control) => <input {...input} {...control} />}</Field>;
}

/** A password with the button that shows it. */
export function PasswordField({ label, help, error, ...input }) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  return (
    <Field label={label} help={help} error={error}>
      {({ className, ...control }) => (
        <div className="relative">
          <input {...input} {...control} type={visible ? 'text' : 'password'} className={cn(className, "pr-12")} />
          <Button
            type="button" variant="icon" className="absolute inset-y-0 right-1 my-auto"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? t('auth.authModal.hidePassword') : t('auth.authModal.showPassword')}
          >
            {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          </Button>
        </div>
      )}
    </Field>
  );
}

const PASSWORD_RULES = [
  { key: 'ruleMinLength', test: (p) => p.length >= PASSWORD_MIN_LENGTH },
  { key: 'ruleUppercase', test: (p) => /[A-Z]/.test(p) },
  { key: 'ruleSpecial', test: (p) => /[^A-Za-z0-9]/.test(p) },
  { key: 'ruleNoSpaces', test: (p) => p.length > 0 && !/\s/.test(p) },
];

export const passesPasswordRules = (password) => PASSWORD_RULES.every((rule) => rule.test(password));

/** What a new password needs, ticked off while it is typed. */
export function PasswordRules({ password }) {
  const { t } = useI18n();
  if (!password) return null;
  return (
    <ul className="flex flex-col gap-1 text-[length:var(--type-caption)]">
      {PASSWORD_RULES.map(({ key, test }) => {
        const passed = test(password);
        const Icon = passed ? Check : Circle;
        return (
          <li key={key} data-passed={passed} className={cn("flex items-center gap-2", passed ? "text-[var(--calico-green-success-text)]" : "text-[var(--calico-body-muted)]")}>
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            {t(`auth.resetPassword.${key}`)}
          </li>
        );
      })}
    </ul>
  );
}

/** The "or" between the form and Google. */
export function AuthDivider() {
  const { t } = useI18n();
  return (
    <div className="flex w-full items-center gap-[var(--space-2)] text-[length:var(--type-label)] text-[var(--calico-body-muted)] before:h-px before:flex-1 before:bg-[var(--calico-slate-200)] after:h-px after:flex-1 after:bg-[var(--calico-slate-200)]">
      {t('auth.authModal.divider')}
    </div>
  );
}
