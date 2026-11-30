import { useHealth } from "../hooks";

import { StatusBadge } from "./StatusBadge";

export function HealthWidget() {
  const { data, loading, error } = useHealth();
  if (loading) return <StatusBadge tone="neutral" label="checking…" />;
  if (error) return <StatusBadge tone="bad" label="offline" />;
  return <StatusBadge tone="good" label={data ? `up · ${data.env}` : "unknown"} />;
}
