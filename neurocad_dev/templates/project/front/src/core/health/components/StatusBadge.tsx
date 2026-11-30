type Tone = "good" | "bad" | "neutral";

const colors: Record<Tone, string> = {
  good: "#15803d",
  bad: "#b91c1c",
  neutral: "#6b7280",
};

export function StatusBadge({ tone, label }: { tone: Tone; label: string }) {
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 12,
        color: "#fff",
        background: colors[tone],
      }}
    >
      {label}
    </span>
  );
}
