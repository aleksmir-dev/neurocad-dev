// Loading placeholders that keep the layout still while data arrives —
// a table skeleton reads faster than a centred spinner.
export function Skeleton({ width, height = 12 }: { width?: number | string; height?: number }) {
  return <span className="skeleton" style={{ width: width ?? "100%", height }} aria-hidden />;
}

export function SkeletonRows({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <div className="skeleton-rows" role="status" aria-label="Загрузка">
      {Array.from({ length: rows }).map((_, row) => (
        <div className="skeleton-row" key={row}>
          {Array.from({ length: columns }).map((__, col) => (
            <Skeleton key={col} width={col === 0 ? "70%" : `${45 + ((row + col) % 3) * 10}%`} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function SkeletonCards({ count = 4 }: { count?: number }) {
  return (
    <div className="stats-grid" role="status" aria-label="Загрузка">
      {Array.from({ length: count }).map((_, i) => (
        <div className="stat-card" key={i}>
          <Skeleton width="40%" height={10} />
          <Skeleton width="30%" height={22} />
        </div>
      ))}
    </div>
  );
}
