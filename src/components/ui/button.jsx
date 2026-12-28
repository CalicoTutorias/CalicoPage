import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority";
import { Loader2 } from "lucide-react";

import { cn } from "../../lib/utils";
import { isLegacyVariant, legacyVariants } from "./button-legacy";

/**
 * Seven styles, one use each. `danger` is quiet until it is pointed at, so it
 * never competes with the primary action next to it.
 */
const buttonVariants = cva(
  "relative inline-flex max-w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[var(--radius-md)] text-center text-[length:var(--type-label)] font-semibold leading-[var(--leading-snug)] outline-none transition-[color,background-color,border-color,box-shadow,transform] duration-[var(--duration-fast)] active:translate-y-px motion-reduce:transition-none motion-reduce:active:translate-y-0 focus-visible:ring-2 focus-visible:ring-[var(--role-text)] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 aria-busy:text-transparent aria-busy:opacity-100 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary:
          "bg-[var(--role-solid)] text-[var(--role-on-solid)] hover:bg-[var(--role-solid-hover)]",
        secondary:
          "border border-[var(--calico-slate-300)] bg-[var(--card)] text-[var(--calico-ink)] hover:border-[var(--role-line)] hover:bg-[var(--role-soft)] hover:text-[var(--role-text)]",
        soft: "bg-[var(--role-soft)] text-[var(--role-text)] hover:bg-[var(--role-solid)] hover:text-[var(--role-on-solid)]",
        text: "text-[var(--calico-ink)] hover:bg-[var(--role-soft)] hover:text-[var(--role-text)]",
        link: "rounded-[var(--radius-xs)] text-[var(--role-text)] underline-offset-4 hover:text-[var(--role-text-hover)] hover:underline",
        danger:
          "bg-[var(--calico-danger-soft)] text-[var(--calico-danger-strong)] hover:bg-[var(--calico-danger)] hover:text-white focus-visible:ring-[var(--calico-danger)]",
        icon: "text-[var(--calico-ink)] hover:bg-[var(--role-soft)] hover:text-[var(--role-text)]",
      },
      size: {
        // The invisible edge makes the small ones 44px tall for a finger.
        sm: "min-h-[var(--control-h-sm)] py-1 gap-1.5 px-3 has-[>svg]:px-2.5 pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1.5",
        md: "min-h-[var(--control-h-md)] py-1 px-4 has-[>svg]:px-3.5 pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-0.5",
        lg: "min-h-[var(--control-h-lg)] py-1 px-6 text-[length:var(--type-body-sm)] has-[>svg]:px-5",
      },
      onColor: { true: "focus-visible:ring-[var(--calico-ink)]" },
    },
    compoundVariants: [
      { variant: "icon", size: "sm", className: "size-[var(--control-h-sm)] px-0 py-0 has-[>svg]:px-0 pointer-coarse:after:-inset-x-1.5" },
      { variant: "icon", size: "md", className: "size-[var(--control-h-md)] px-0 py-0 has-[>svg]:px-0 pointer-coarse:after:-inset-x-0.5" },
      { variant: "icon", size: "lg", className: "size-[var(--control-h-lg)] px-0 py-0 has-[>svg]:px-0" },
      { variant: "link", className: "min-h-0 px-0 py-0 has-[>svg]:px-0" },
      {
        variant: "primary",
        onColor: true,
        className: "bg-[var(--card)] text-[var(--calico-ink)] hover:bg-[var(--app-body-bg)]",
      },
      {
        variant: "secondary",
        onColor: true,
        className:
          "border-current bg-transparent text-inherit hover:border-current hover:bg-white/25 hover:text-inherit",
      },
    ],
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
)

const SPINNER_COLOR = {
  primary: "text-[var(--role-on-solid)]",
  danger: "text-[var(--calico-danger-strong)]",
}

/**
 * Every action of the site.
 *
 * - `variant`: `primary` (the most important action, one per view), `secondary`
 *   (its alternative), `soft` (small actions inside a card), `text` (low
 *   weight), `link` (goes to another page from a text), `danger` (cancel,
 *   delete, reject), `icon` (only an icon: needs `aria-label`).
 * - `size`: `sm`, `md`; `lg` only on the front page, access and payment.
 * - `tone`: the colour comes from the zone (student orange, tutor blue); this
 *   sets it where there is none, such as in a dialog.
 * - `loading`: keeps the width, shows a spinner and blocks a second press.
 * - `onColor`: for `primary` and `secondary` on top of the orange or the blue.
 * - `asChild`: the only child, a link, takes the look.
 *
 * A text that does not fit breaks into two lines instead of leaving the card.
 *
 * `className` places it (margins, width); it does not change how it looks.
 */
function Button({
  className,
  variant,
  size,
  tone,
  loading = false,
  onColor = false,
  disabled,
  asChild = false,
  children,
  ...props
}) {
  const Comp = asChild ? Slot : "button"
  const legacy = isLegacyVariant(variant)
  const look = legacy
    ? legacyVariants({ variant, size, className })
    : buttonVariants({ variant, size, onColor, className })
  const state = asChild ? {} : { disabled: disabled || loading, "aria-busy": loading || undefined }

  return (
    <Comp data-slot="button" data-tone={tone} className={cn(look)} {...state} {...props}>
      {loading && !asChild ? (
        <>
          {children}
          <span aria-hidden="true" className={cn("absolute inset-0 grid place-items-center text-[var(--calico-ink)]", SPINNER_COLOR[variant ?? "primary"])}>
            <Loader2 className="animate-spin motion-reduce:animate-none" />
          </span>
        </>
      ) : children}
    </Comp>
  );
}

export { Button, buttonVariants }
