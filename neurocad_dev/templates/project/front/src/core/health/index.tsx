// Public interface of the `health` module (.tsx — it builds route elements).
// Routes are collected explicitly in src/utils/router.tsx.
import type { RouteObject } from "react-router-dom";

import { HealthPage } from "./pages/HealthPage";

export const healthRoutes: RouteObject[] = [{ path: "/health", element: <HealthPage /> }];

export { HealthWidget } from "./components/HealthWidget";
export { healthApi } from "./api";
export { useHealth } from "./hooks";
export type { HealthState } from "./hooks";
export type { HealthResponse } from "./types";
