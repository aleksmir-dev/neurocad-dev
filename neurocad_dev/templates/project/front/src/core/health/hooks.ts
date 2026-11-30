import { useCallback, useEffect, useState } from "react";

import { healthApi } from "./api";
import type { HealthResponse } from "./types";

export interface HealthState {
  data: HealthResponse | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

export function useHealth(): HealthState {
  const [data, setData] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);

    healthApi
      .get()
      .then((result) => {
        if (alive) setData(result);
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  return { data, loading, error, reload };
}
