// Module API. Paths mirror the backend module: core/health -> /health.
import { apiClient } from "@/utils/apiClient";

import type { HealthResponse } from "./types";

export const healthApi = {
  get: () => apiClient.get<HealthResponse>("/health"),
};
