import type { HTMLAttributes } from "react";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  title?: string;
}

export function Card({ title, children, style, ...rest }: CardProps) {
  return (
    <section
      {...rest}
      style={{
        border: "1px solid #e5e7eb",
        borderRadius: 8,
        padding: 16,
        background: "#fff",
        ...style,
      }}
    >
      {title ? <h2 style={{ marginTop: 0, fontSize: 18 }}>{title}</h2> : null}
      {children}
    </section>
  );
}
