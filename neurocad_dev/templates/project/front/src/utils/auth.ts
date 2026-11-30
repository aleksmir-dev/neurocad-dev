// Minimal auth state for the SPA.
//
// The flag is derived from the token; there is no global store. Endpoints
// that need a user get it from the backend via `GET /auth/me` (add the
// module when the backend has it).
import { tokenStore } from "./apiClient";

export const auth = {
  isAuthenticated: (): boolean => tokenStore.get() !== null,
  setToken: (token: string | null) => tokenStore.set(token),
  clear: () => tokenStore.set(null),
};
