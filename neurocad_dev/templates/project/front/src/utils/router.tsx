// Explicit route registry.
//
// Every module exports `...moduleRoutes` from its index (.tsx when it holds
// JSX); this file lists them. NOT auto-discovered: glob imports break
// tree-shaking in Vite. Adding a module = one import + one spread.
import type { RouteObject } from "react-router-dom";

import { healthRoutes } from "@/core/health";

export const routes: RouteObject[] = [...healthRoutes];
