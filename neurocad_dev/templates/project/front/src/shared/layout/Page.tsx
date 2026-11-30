import type { PropsWithChildren } from "react";

export function Page({ children }: PropsWithChildren) {
  return <main style={{ padding: 24, maxWidth: 960, margin: "0 auto" }}>{children}</main>;
}
