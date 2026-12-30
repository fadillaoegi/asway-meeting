"use client";

import { Check, X } from "lucide-react";
import {
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

const GAP = 8;

const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" ");
export { cx };

const VARIANTS = {
  primary: "bg-brand text-white hover:bg-brand-strong",
  danger: "bg-danger text-white hover:bg-danger-strong",
  quiet: "border border-line bg-white text-ink hover:bg-paper",
  ghost: "text-brand hover:bg-brand-soft",
};

export function Button({
  variant = "primary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        "inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors disabled:opacity-50",
        VARIANTS[variant],
        className,
      )}
    />
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children(id)}
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

const CONTROL =
  "h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink placeholder:text-muted/70";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(CONTROL, props.className)} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(CONTROL, props.className)} />;
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange(checked: boolean): void;
  disabled?: boolean;
}) {
  return (
    <label className={cx("flex items-start gap-3 text-sm", disabled ? "opacity-50" : "cursor-pointer")}>
      <input
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 accent-brand"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  size = "md",
}: {
  title: string;
  onClose(): void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className={cx(
        "m-auto max-h-[90dvh] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl bg-white p-0 text-ink shadow-2xl open:flex",
        { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-3xl" }[size],
      )}
    >
      <header className="flex items-center justify-between gap-4 px-6 pt-5 pb-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button
          type="button"
          aria-label="Tutup"
          onClick={onClose}
          className="-mr-2 rounded-lg p-2 text-muted hover:bg-paper"
        >
          <X className="size-5" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">{children}</div>
      {footer && <footer className="flex justify-end gap-2 border-t border-line px-6 py-4">{footer}</footer>}
    </dialog>
  );
}

/** Menu melayang. Dirender di body agar tidak terpotong oleh panel atau kotak video. */
export function Popover({
  trigger,
  children,
  align = "center",
  className,
}: {
  trigger: (props: { onClick(): void; "aria-expanded": boolean; "aria-haspopup": true }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "start" | "center" | "end";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const from = anchor.current!.firstElementChild!.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height, style } = panel.current!;
      const left = { start: from.left, center: from.left + (from.width - width) / 2, end: from.right - width }[align];
      const fitsBelow = from.bottom + GAP + height <= window.innerHeight;
      const top = fitsBelow ? from.bottom + GAP : from.top - GAP - height;
      style.left = `${Math.max(GAP, Math.min(left, window.innerWidth - width - GAP))}px`;
      style.top = `${Math.max(GAP, top)}px`;
    };
    place();
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !anchor.current?.contains(target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", place);
    };
  }, [open, align]);

  return (
    <span ref={anchor} className="contents">
      {trigger({
        onClick: () => setOpen((value) => !value),
        "aria-expanded": open,
        "aria-haspopup": true,
      })}
      {open &&
        createPortal(
          <div
            ref={panel}
            className={cx(
              "on-dark fixed z-50 max-h-[75dvh] min-w-52 overflow-y-auto rounded-xl border border-edge bg-raised p-1.5 text-sm text-white shadow-2xl",
              className,
            )}
          >
            {children(() => setOpen(false))}
          </div>,
          document.body,
        )}
    </span>
  );
}

export function MenuItem({
  children,
  checked,
  danger,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { checked?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      aria-pressed={checked}
      className={cx(
        "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left whitespace-nowrap hover:bg-white/10 disabled:opacity-40",
        danger && "text-[#ff9a9d]",
      )}
    >
      {checked !== undefined && <Check className={cx("size-4", !checked && "invisible")} />}
      {children}
    </button>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <p className="px-3 pt-2 pb-1 text-xs text-fog">{children}</p>;
}

export function MenuDivider() {
  return <hr className="my-1.5 border-edge" />;
}

const AVATAR_COLORS = ["#0b7d6e", "#8a5a14", "#7a3f8f", "#2f5fa8", "#a13d52", "#4d7324"];

export function Avatar({ name, className }: { name: string; className?: string }) {
  const hash = [...name].reduce((sum, char) => sum + char.codePointAt(0)!, 0);
  const initials = name
    .split(" ")
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden
      style={{ backgroundColor: AVATAR_COLORS[hash % AVATAR_COLORS.length] }}
      className={cx("grid shrink-0 place-items-center rounded-full font-medium text-white", className)}
    >
      {initials}
    </span>
  );
}
