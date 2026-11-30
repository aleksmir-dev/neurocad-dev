import type { ButtonHTMLAttributes, PropsWithChildren } from "react";

type Variant = "primary" | "ghost";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

const variants: Record<Variant, React.CSSProperties> = {
  primary: { background: "#1d4ed8", color: "#fff", border: "1px solid #1d4ed8" },
  ghost: { background: "transparent", color: "#1d4ed8", border: "1px solid #1d4ed8" },
};

export function Button({ variant = "primary", children, style, ...rest }: PropsWithChildren<ButtonProps>) {
  return (
    <button
      {...rest}
      style={{
        ...variants[variant],
        padding: "8px 14px",
        borderRadius: 6,
        cursor: "pointer",
        font: "inherit",
        ...style,
      }}
    >
      {children}
    </button>
  );
}
