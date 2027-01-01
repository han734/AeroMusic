import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from "lucide-react";

export type ToastVariant = "success" | "error" | "warning" | "info";

export interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
  duration: number;
}

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant, duration?: number) => void;
  confirmDialog: (options: ConfirmOptions | string) => Promise<boolean>;
}

const ToastContext = createContext<ToastContextValue | null>(null);

// Global fallback helpers so non-React or deeply nested modules can trigger toasts safely
let globalShowToast: ((message: string, variant?: ToastVariant, duration?: number) => void) | null = null;
let globalConfirmDialog: ((options: ConfirmOptions | string) => Promise<boolean>) | null = null;

export function appToast(message: string, variant: ToastVariant = "info", duration = 3500) {
  if (globalShowToast) {
    globalShowToast(message, variant, duration);
  }
}

export function appConfirm(options: ConfirmOptions | string): Promise<boolean> {
  if (globalConfirmDialog) {
    return globalConfirmDialog(options);
  }
  const msg = typeof options === "string" ? options : options.message;
  return Promise.resolve(window.confirm(msg));
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      showToast: appToast,
      confirmDialog: appConfirm,
    };
  }
  return ctx;
}

interface PendingConfirm {
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const nextIdRef = useRef(1);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = "info", duration = 3500) => {
      const id = nextIdRef.current++;
      setToasts((prev) => [...prev.slice(-3), { id, message, variant, duration }]);
      if (duration > 0) {
        window.setTimeout(() => dismissToast(id), duration);
      }
    },
    [dismissToast]
  );

  const confirmDialog = useCallback((options: ConfirmOptions | string): Promise<boolean> => {
    const normalized: ConfirmOptions =
      typeof options === "string" ? { message: options } : options;
    return new Promise((resolve) => {
      setPendingConfirm({ options: normalized, resolve });
    });
  }, []);

  const resolveConfirm = useCallback((value: boolean) => {
    setPendingConfirm((current) => {
      if (current) current.resolve(value);
      return null;
    });
  }, []);

  useEffect(() => {
    globalShowToast = showToast;
    globalConfirmDialog = confirmDialog;
    return () => {
      globalShowToast = null;
      globalConfirmDialog = null;
    };
  }, [showToast, confirmDialog]);

  useEffect(() => {
    if (!pendingConfirm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        resolveConfirm(false);
      } else if (e.key === "Enter") {
        e.preventDefault();
        resolveConfirm(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pendingConfirm, resolveConfirm]);

  const iconFor = (variant: ToastVariant) => {
    switch (variant) {
      case "success":
        return <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />;
      case "error":
        return <XCircle size={18} className="text-rose-400 shrink-0" />;
      case "warning":
        return <AlertTriangle size={18} className="text-amber-400 shrink-0" />;
      default:
        return <Info size={18} className="text-violet-400 shrink-0" />;
    }
  };

  const borderFor = (variant: ToastVariant) => {
    switch (variant) {
      case "success":
        return "border-emerald-500/30 bg-zinc-900/95";
      case "error":
        return "border-rose-500/30 bg-zinc-900/95";
      case "warning":
        return "border-amber-500/30 bg-zinc-900/95";
      default:
        return "border-violet-500/30 bg-zinc-900/95";
    }
  };

  return (
    <ToastContext.Provider value={{ showToast, confirmDialog }}>
      {children}

      {/* Non-blocking Toast Stack */}
      <div
        className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[120] flex flex-col gap-2 w-[92vw] max-w-md pointer-events-none"
        aria-live="polite"
        aria-atomic="true"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-2xl border shadow-2xl backdrop-blur-xl text-sm text-zinc-100 transition-all animate-in fade-in slide-in-from-bottom-2 duration-200 ${borderFor(
              t.variant
            )}`}
          >
            {iconFor(t.variant)}
            <span className="flex-1 leading-snug break-words">{t.message}</span>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismissToast(t.id)}
              className="p-1 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition shrink-0"
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>

      {/* Styled Confirmation Modal */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="aero-confirm-title"
          onClick={() => resolveConfirm(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-zinc-900 border border-white/10 p-6 shadow-2xl text-zinc-100"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="aero-confirm-title" className="text-lg font-bold text-white mb-2">
              {pendingConfirm.options.title || "Please Confirm"}
            </h3>
            <p className="text-sm text-zinc-300 leading-relaxed whitespace-pre-line mb-6">
              {pendingConfirm.options.message}
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => resolveConfirm(false)}
                className="px-4 py-2 rounded-xl text-sm font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition"
              >
                {pendingConfirm.options.cancelLabel || "Cancel"}
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => resolveConfirm(true)}
                className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${
                  pendingConfirm.options.destructive
                    ? "bg-rose-600 hover:bg-rose-500 text-white"
                    : "bg-violet-600 hover:bg-violet-500 text-white"
                }`}
              >
                {pendingConfirm.options.confirmLabel || "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
};
