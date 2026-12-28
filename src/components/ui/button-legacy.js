import { cva } from "class-variance-authority";

/**
 * The button before the shared components, exactly as it was. Only the admin
 * panel still asks for these names (`dark` and `old-link` were `secondary` and
 * `link`, which now mean something else), so it keeps its look; the last PR of the
 * redesign moves it to the seven variants of Button and deletes this file.
 */
const LEGACY = ["default", "cta", "tutor", "success", "outline", "dark", "ghost", "destructive", "old-link"];

export const isLegacyVariant = (variant) => LEGACY.includes(variant);

export const legacyVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive:
          "bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/60",
        // Borde suave explícito: el proyecto no define `border-border` en la
        // capa base, así que un `border` a secas toma el color del texto en
        // Tailwind v4 y el botón salía con un borde negro marcado.
        outline:
          "border border-[var(--calico-slate-200)] bg-white text-[var(--calico-slate-700)] hover:bg-[var(--calico-orange-soft)] hover:text-[var(--calico-orange-text)] hover:border-[var(--calico-orange-soft)] dark:bg-input/30 dark:border-input dark:hover:bg-input/50",
        dark:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost:
          "hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
        "old-link": "text-[var(--calico-orange-text)] underline-offset-4 hover:underline",
        cta: "bg-[var(--calico-orange)] text-[var(--calico-on-orange)] font-semibold shadow-[var(--elev-1)] hover:bg-[var(--calico-orange-strong)] hover:shadow-[var(--elev-2)]",
        tutor: "bg-[var(--calico-blue-tutor)] text-white hover:bg-[var(--calico-blue-tutor-dark)]",
        success: "bg-[var(--calico-green-success)] text-white hover:bg-[var(--calico-green-success-dark)]",
      },
      size: {
        default: "h-9 px-4 py-2 has-[>svg]:px-3",
        sm: "h-8 rounded-md gap-1.5 px-3 has-[>svg]:px-2.5",
        lg: "h-10 rounded-md px-6 has-[>svg]:px-4",
        xl: "h-12 rounded-md px-6 text-[0.9375rem] has-[>svg]:px-5",
        pill: "h-9 rounded-full px-6 font-bold has-[>svg]:px-5",
        icon: "size-9",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)
