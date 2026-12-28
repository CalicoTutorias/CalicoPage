import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority";

import { cn } from "../../lib/utils";

/**
 * Button with the look of the admin panel, which the redesign did not touch.
 * It takes the same names as `Button` (button.jsx), so the day the panel gets
 * the new look only its imports change and this file goes away.
 *
 * Only `src/app/home/admin` imports it. `tone` adds the three looks the panel
 * has and the site does not: `success` (green `primary`), `danger` (red `icon`)
 * and `outline` (`icon` with a border).
 */
const adminButtonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        primary: "bg-[var(--calico-orange)] text-[var(--calico-on-orange)] font-semibold hover:bg-[var(--calico-orange-strong)]",
        // The border colour is explicit: without `border-border` in the base
        // layer, a bare `border` takes the colour of the text in Tailwind v4.
        secondary: "border border-[var(--calico-slate-200)] bg-white text-[var(--calico-slate-700)] hover:bg-[var(--calico-orange-soft)] hover:text-[var(--calico-orange-text)] hover:border-[var(--calico-orange-soft)]",
        soft: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        text: "hover:bg-accent hover:text-accent-foreground",
        link: "text-[var(--calico-orange-text)] underline-offset-4 hover:underline",
        danger: "bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/20",
        icon: "hover:bg-accent hover:text-accent-foreground",
      },
      size: {
        sm: "h-8 rounded-md gap-1.5 px-3 has-[>svg]:px-2.5",
        md: "h-9 px-4 py-2 has-[>svg]:px-3",
        lg: "h-12 rounded-md px-6 text-[0.9375rem] has-[>svg]:px-5",
      },
      tone: { plain: "", success: "", danger: "", outline: "" },
    },
    compoundVariants: [
      { variant: "primary", tone: "plain", className: "shadow-[var(--elev-1)] hover:shadow-[var(--elev-2)]" },
      { variant: "icon", size: "sm", className: "size-8 px-0 has-[>svg]:px-0" },
      { variant: "icon", size: "md", className: "size-9 px-0 py-0 has-[>svg]:px-0" },
      {
        variant: "primary",
        tone: "success",
        className: "bg-[var(--calico-green-success)] text-white font-medium hover:bg-[var(--calico-green-success-dark)]",
      },
      { variant: "icon", tone: "danger", className: "bg-destructive text-white hover:bg-destructive/90 hover:text-white focus-visible:ring-destructive/20" },
      {
        variant: "icon",
        tone: "outline",
        className: "border border-[var(--calico-slate-200)] bg-white text-[var(--calico-slate-700)] hover:bg-[var(--calico-orange-soft)] hover:text-[var(--calico-orange-text)] hover:border-[var(--calico-orange-soft)]",
      },
    ],
    defaultVariants: {
      variant: "primary",
      size: "md",
      tone: "plain",
    },
  }
)

function Button({ className, variant, size, tone, asChild = false, ...props }) {
  const Comp = asChild ? Slot : "button"
  return <Comp data-slot="button" className={cn(adminButtonVariants({ variant, size, tone, className }))} {...props} />
}

export { Button }
