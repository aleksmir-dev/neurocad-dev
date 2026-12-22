// neurocad_dev/front/src/components/ui.tsx

import { createContext, useCallback, useContext, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, PropsWithChildren, ReactNode } from "react";

import { IconCheck, IconEye, IconEyeOff, IconX } from "./icons";

/* ---------------------------------------------------------------- Card */

export function Card({ className = "", children }: PropsWithChildren<{ className?: string }>) {
  return <div className={`card ${className}`.trim()}>{children}</div>;
}

export function CardHeader({ title, aside }: { title: ReactNode; aside?: ReactNode }) {
  return (
    <div className="card-header">
      <div className="card-title">{title}</div>
      {aside ? <div style={{ marginLeft: "auto" }}>{aside}</div> : null}
    </div>
  );
}

export function CardBody({
  children,
  className = "",
  ...rest
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`card-body ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
}

/* -------------------------------------------------------------- Button */

type ButtonVariant = "default" | "primary" | "danger" | "ghost";

export function Button({
  variant = "default",
  size,
  block,
  loading,
  children,
  className = "",
  disabled,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm";
  block?: boolean;
  loading?: boolean;
}) {
  const classes = [
    "btn",
    variant !== "default" ? `btn-${variant}` : "",
    size === "sm" ? "btn-sm" : "",
    block ? "btn-block" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <button className={classes} disabled={disabled || loading} {...rest}>
      {loading ? <span className="spinner" /> : null}
      {children}
    </button>
  );
}

/* --------------------------------------------------------------- Field */

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="field">
      <label className="label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <div className="hint" style={{ color: "var(--danger)" }}>
          {error}
        </div>
      ) : hint ? (
        <div className="hint">{hint}</div>
      ) : null}
    </div>
  );
}

/* --------------------------------------------------------------- Alert */

export function Alert({
  kind = "info",
  children,
  onClose,
}: PropsWithChildren<{ kind?: "info" | "error" | "success" | "warn"; onClose?: () => void }>) {
  return (
    <div className={`alert alert-${kind}`} role={kind === "error" ? "alert" : "status"}>
      <div style={{ flex: 1 }}>{children}</div>
      {onClose ? (
        <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Закрыть">
          <IconX size={14} />
        </button>
      ) : null}
    </div>
  );
}

/* --------------------------------------------------------------- Badge */

export function Badge({
  kind = "default",
  children,
}: PropsWithChildren<{ kind?: "default" | "ok" | "warn" | "danger" | "accent" }>) {
  const cls = kind === "default" ? "badge" : `badge badge-${kind}`;
  return <span className={cls}>{children}</span>;
}

/* -------------------------------------------------------------- Avatar */

export function Avatar({ name, size = 34 }: { name: string; size?: number }) {
  const initials = name
    .split(/[\s._@-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  const hue = [...name].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 360, 7);
  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.38),
        background: `hsl(${hue} 55% 96%)`,
        color: `hsl(${hue} 45% 38%)`,
        borderColor: `hsl(${hue} 45% 88%)`,
      }}
      aria-hidden
    >
      {initials || "?"}
    </span>
  );
}

/* -------------------------------------------------------------- Spinner */

export function Loading({ label = "Загрузка…" }: { label?: string }) {
  return (
    <div className="row muted" style={{ padding: 20, justifyContent: "center" }}>
      <span className="spinner" />
      {label}
    </div>
  );
}

export function Empty({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4">
          <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
          <path d="M3.5 10h17M8 5v5" />
        </svg>
      </div>
      <div style={{ fontWeight: 500, color: "var(--text)" }}>{title}</div>
      {description ? <div style={{ marginTop: 4 }}>{description}</div> : null}
      {children ? <div style={{ marginTop: 14 }}>{children}</div> : null}
    </div>
  );
}

/* --------------------------------------------------------------- Toasts */

type Toast = { id: number; text: string; kind: "info" | "success" | "error" };
const ToastCtx = createContext<(text: string, kind?: Toast["kind"]) => void>(() => {});

export function ToastProvider({ children }: PropsWithChildren) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: Toast["kind"] = "info") => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev, { id, text, kind }]);
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="toast">
            <span
              style={{
                color:
                  t.kind === "error"
                    ? "var(--danger)"
                    : t.kind === "success"
                      ? "var(--success)"
                      : "var(--accent)",
                display: "inline-flex",
                paddingTop: 1,
              }}
            >
              {t.kind === "error" ? <IconX size={15} /> : <IconCheck size={15} />}
            </span>
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}

/* --------------------------------------------------------------- Textarea */

/** Многострочное поле ввода (textarea.input), стили как у .input. */
export function Textarea({
  value,
  onChange,
  rows = 3,
  placeholder,
  disabled,
  onKeyDown,
  className = "",
}: {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  rows?: number;
  placeholder?: string;
  disabled?: boolean;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  className?: string;
}) {
  return (
    <textarea
      className={`input textarea ${className}`}
      value={value}
      rows={rows}
      placeholder={placeholder}
      disabled={disabled}
      onKeyDown={onKeyDown}
      onChange={onChange}
      style={{ resize: "vertical", minHeight: 72 }}
    />
  );
}

/* ----------------------------------------------------------- PasswordField */

export function PasswordField({
  id,
  value,
  onChange,
  placeholder,
  autoComplete,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  autoComplete?: string;
  invalid?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="input-group">
      <input
        id={id}
        className={`input ${invalid ? "invalid" : ""}`}
        type={visible ? "text" : "password"}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        className="btn"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Скрыть пароль" : "Показать пароль"}
        title={visible ? "Скрыть пароль" : "Показать пароль"}
      >
        {visible ? <IconEyeOff size={16} /> : <IconEye size={16} />}
      </button>
    </div>
  );
}

/** Закрытие модального окна кликом по подложке.
 *
 * Закрываем только если и нажатие, и отпускание кнопки мыши случились на
 * самой подложке: иначе, если окно открыли из контекстного меню (правой
 * кнопкой) и отвели курсор за пределы окна, отпускание мыши давало «клик»
 * на подложке и окно сразу исчезало. Разворачивается в пропсы div:
 * <div className="modal-backdrop" {...useBackdropClose(onClose)}>.
 */
export function useBackdropClose(onClose: () => void) {
  const downOnBackdrop = useRef(false);
  return {
    onMouseDown: (e: ReactMouseEvent<HTMLDivElement>) => {
      downOnBackdrop.current = e.target === e.currentTarget;
    },
    onClick: (e: ReactMouseEvent<HTMLDivElement>) => {
      if (downOnBackdrop.current && e.target === e.currentTarget) onClose();
      downOnBackdrop.current = false;
    },
  };
}
