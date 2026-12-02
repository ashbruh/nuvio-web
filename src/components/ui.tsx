import clsx from "clsx";
import { X } from "lucide-react";
import {
  forwardRef,
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode
} from "react";
import { createPortal } from "react-dom";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "white";
  size?: "sm" | "md" | "lg";
  icon?: ReactNode;
  loading?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", icon, loading, className, children, disabled, ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={clsx(
        "inline-flex select-none items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap transition-[background,transform,color,box-shadow] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50",
        size === "sm" && "h-9 px-3.5 text-[13px]",
        size === "md" && "h-11 px-5 text-sm",
        size === "lg" && "h-12 px-6 text-[15px] sm:h-13 sm:px-7",
        variant === "primary" && "bg-accent text-white shadow-[0_8px_24px_-8px_rgb(139_108_255/0.7)] hover:bg-accent-strong",
        variant === "white" && "bg-white text-black hover:bg-white/85",
        variant === "secondary" && "bg-white/10 text-fg hover:bg-white/16 backdrop-blur",
        variant === "ghost" && "text-muted hover:bg-white/8 hover:text-fg",
        variant === "danger" && "bg-danger/15 text-danger hover:bg-danger/25",
        className
      )}
      {...rest}
    >
      {loading ? <Spinner size={16} /> : icon}
      {children}
    </button>
  );
});

export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: "sm" | "md" | "lg"; variant?: "ghost" | "glass" | "solid" }
>(function IconButton({ label, size = "md", variant = "ghost", className, children, ...rest }, ref) {
  return (
    <button
      ref={ref}
      aria-label={label}
      title={label}
      className={clsx(
        "inline-flex shrink-0 items-center justify-center rounded-full transition-[background,transform,color] duration-150 active:scale-95 disabled:opacity-40",
        size === "sm" && "size-8",
        size === "md" && "size-10",
        size === "lg" && "size-12",
        variant === "ghost" && "text-muted hover:bg-white/10 hover:text-fg",
        variant === "glass" && "glass text-fg hover:bg-white/15",
        variant === "solid" && "bg-white/10 text-fg hover:bg-white/18",
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
});

export function Spinner({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={clsx("animate-spin text-current", className)}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-label="Loading"
      role="status"
    >
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.18" strokeWidth="3" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("skeleton rounded-[var(--radius-card)]", className)} />;
}

export function EmptyState({
  icon,
  title,
  body,
  action
}: {
  icon?: ReactNode;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="animate-rise-in mx-auto flex max-w-md flex-col items-center px-6 py-16 text-center">
      {icon && <div className="mb-5 grid size-16 place-items-center rounded-2xl bg-white/6 text-muted">{icon}</div>}
      <h2 className="text-lg font-semibold text-balance">{title}</h2>
      {body && <div className="mt-2 text-sm leading-relaxed text-muted text-balance">{body}</div>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx(
        "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-40",
        checked ? "bg-accent" : "bg-white/16"
      )}
    >
      <span
        className={clsx(
          "inline-block size-5 rounded-full bg-white shadow transition-transform duration-200",
          checked ? "translate-x-6" : "translate-x-1"
        )}
      />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={clsx("inline-flex rounded-full bg-white/6 p-1", className)}>
      {options.map((option) => (
        <button
          key={option.value}
          role="tab"
          aria-selected={value === option.value}
          onClick={() => onChange(option.value)}
          className={clsx(
            "h-9 rounded-full px-4 text-[13px] font-semibold whitespace-nowrap transition-colors",
            value === option.value ? "bg-white text-black" : "text-muted hover:text-fg"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({
  active,
  children,
  onClick
}: {
  active?: boolean;
  children: ReactNode;
  onClick?: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "h-9 shrink-0 rounded-full border px-4 text-[13px] font-medium whitespace-nowrap transition-colors",
        active ? "border-white bg-white text-black" : "border-line-strong text-muted hover:border-white/40 hover:text-fg"
      )}
    >
      {children}
    </button>
  );
}

/** Dialog that becomes a bottom sheet on phones. Traps remote navigation. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  wide,
  footer
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  wide?: boolean;
  footer?: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.keyCode === 461 || event.keyCode === 10009) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => {
      const first = panelRef.current?.querySelector<HTMLElement>(
        "[autofocus], input, button:not([data-close]), a[href], [tabindex='0']"
      );
      first?.focus();
    });
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      previous?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" data-nav-scope>
      <div className="animate-fade-in absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        className={clsx(
          "animate-sheet-in sm:animate-pop-in relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-2xl sm:rounded-3xl",
          wide ? "sm:max-w-3xl" : "sm:max-w-lg"
        )}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
        {title !== undefined && (
          <div className="flex items-center justify-between gap-4 px-5 pt-4 pb-2 sm:px-6 sm:pt-5">
            <h2 className="min-w-0 truncate text-lg font-semibold">{title}</h2>
            <IconButton label="Close" onClick={onClose} data-close>
              <X size={20} />
            </IconButton>
          </div>
        )}
        <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-5 sm:px-6 sm:pb-6 safe-bottom">{children}</div>
        {footer && <div className="border-t border-line px-5 py-4 sm:px-6 safe-bottom">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

export function Avatar({
  name,
  url,
  color,
  size = 40,
  className
}: {
  name: string;
  url?: string | null;
  color?: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={clsx("relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold text-white", className)}
      style={{ width: size, height: size, background: color || "#8b6cff", fontSize: size * 0.42 }}
    >
      {url ? (
        <img src={url} alt="" className="absolute inset-0 size-full object-cover" loading="lazy" draggable={false} />
      ) : (
        (name || "?").trim().charAt(0).toUpperCase()
      )}
    </span>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-4 px-[var(--page-x)]">
      <h2 className="truncate text-[17px] font-semibold tracking-tight sm:text-xl">{children}</h2>
      {action}
    </div>
  );
}
