import clsx from "clsx";
import { CircleAlert, CircleCheck, Info } from "lucide-react";
import { create } from "zustand";

type Toast = { id: number; kind: "info" | "success" | "error"; text: string; action?: { label: string; run: () => void } };

const useToasts = create<{ toasts: Toast[] }>(() => ({ toasts: [] }));
let nextId = 1;

export function toast(text: string, kind: Toast["kind"] = "info", action?: Toast["action"], ms = 4200) {
  const id = nextId++;
  useToasts.setState((s) => ({ toasts: [...s.toasts.slice(-2), { id, kind, text, action }] }));
  setTimeout(() => useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), ms);
}

export const toastError = (error: unknown, prefix = "") =>
  toast(`${prefix}${error instanceof Error ? error.message : String(error)}`, "error");

export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-8"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="animate-rise-in glass pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl border border-line px-4 py-3 text-sm shadow-xl"
        >
          {t.kind === "error" ? (
            <CircleAlert size={18} className="shrink-0 text-danger" />
          ) : t.kind === "success" ? (
            <CircleCheck size={18} className="shrink-0 text-ok" />
          ) : (
            <Info size={18} className="shrink-0 text-accent-strong" />
          )}
          <span className={clsx("leading-snug")}>{t.text}</span>
          {t.action && (
            <button
              className="ml-1 shrink-0 font-semibold text-accent-strong hover:text-white"
              onClick={() => {
                t.action!.run();
                useToasts.setState((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) }));
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
