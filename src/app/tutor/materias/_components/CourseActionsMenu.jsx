"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { MoreVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const ITEM =
  "flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] px-3 text-left text-[length:var(--type-label)] font-medium outline-none [&_svg]:size-4 [&_svg]:shrink-0";
const ITEM_COLOR = "text-[var(--calico-ink)] hover:bg-[var(--role-soft)] focus-visible:bg-[var(--role-soft)]";
const DANGER_COLOR = "text-[var(--calico-danger-strong)] hover:bg-[var(--calico-danger-soft)] focus-visible:bg-[var(--calico-danger-soft)]";

/** Room to leave under the menu: the phone's bottom bar covers the end of the page. */
const BOTTOM_BAR_PX = 80;

/**
 * The ⋯ of a course card: its less frequent actions. Arrows, Home and End move
 * between them; Escape, Tab or a press elsewhere closes it.
 *
 * @param {{
 *   label: string,
 *   loading?: boolean,
 *   items: Array<{ key: string, label: string, icon: React.ElementType, danger?: boolean, onSelect?: () => void, href?: string }>,
 * }} props `href` opens in a new tab
 */
export default function CourseActionsMenu({ label, items, loading }) {
  const id = useId();
  const rootRef = useRef(null);
  const menuRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onPress = (event) => { if (!rootRef.current?.contains(event.target)) setOpen(false); };
    window.addEventListener("pointerdown", onPress);
    return () => window.removeEventListener("pointerdown", onPress);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const button = rootRef.current.getBoundingClientRect();
    const { height } = menuRef.current.getBoundingClientRect();
    setAbove(button.bottom + height > window.innerHeight - BOTTOM_BAR_PX && button.top > height);
    menuRef.current.querySelector('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [open]);

  const close = () => {
    setOpen(false);
    rootRef.current.querySelector("button").focus();
  };

  const onKeyDown = (event) => {
    if (event.key === "Escape") close();
    if (event.key === "Tab") setOpen(false);
    const options = [...menuRef.current.querySelectorAll('[role="menuitem"]')];
    const at = options.indexOf(document.activeElement);
    const next = {
      ArrowDown: (at + 1) % options.length,
      ArrowUp: (at - 1 + options.length) % options.length,
      Home: 0,
      End: options.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    options[next].focus();
  };

  return (
    <div ref={rootRef} className="relative">
      <Button
        type="button"
        variant="icon"
        size="sm"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        loading={loading}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreVertical aria-hidden="true" />
      </Button>
      {open && (
        <div
          ref={menuRef}
          id={id}
          role="menu"
          aria-label={label}
          tabIndex={-1}
          onKeyDown={onKeyDown}
          className={cn(
            "absolute right-0 w-max max-w-[16rem] rounded-[var(--radius-md)] border border-[var(--calico-slate-200)] bg-[var(--card)] p-1 shadow-[var(--elev-3)]",
            above ? "bottom-[calc(100%+0.25rem)]" : "top-[calc(100%+0.25rem)]",
          )}
        >
          {items.map(({ key, label: text, icon: Icon, danger, onSelect, href }) => {
            const shared = {
              role: "menuitem",
              tabIndex: -1,
              className: cn(ITEM, danger ? DANGER_COLOR : ITEM_COLOR),
              onClick: () => { close(); onSelect?.(); },
            };
            const content = <><Icon aria-hidden="true" />{text}</>;
            return href ? (
              <a key={key} href={href} target="_blank" rel="noopener noreferrer" {...shared}>{content}</a>
            ) : (
              // eslint-disable-next-line no-restricted-syntax -- an entry of the menu
              <button key={key} type="button" {...shared}>{content}</button>
            );
          })}
        </div>
      )}
    </div>
  );
}
