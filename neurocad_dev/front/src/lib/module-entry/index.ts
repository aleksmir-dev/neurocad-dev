// neurocad_dev/front/src/lib/module-entry/index.ts

// Everything a module screen may import. A screen lives in the project
// (app/core/<module>/front/entry.tsx) and is bundled by the project's Vite, so
// it cannot reach this package's node_modules on its own — the project aliases
// this entry point instead:
//
//   resolve: { alias: [{ find: "@neurocad/module-entry", replacement: "<pkg>/neurocad_dev/front/src/lib/module-entry/index.ts" }] }
//
// Keeping the surface small is deliberate: a screen builds on the library's UI
// kit and registry, not on whatever else happens to be installed.
export {
  defineModule,
  installModule,
  matchModulePage,
  registry,
  type ModuleEntryProps,
  type ModuleUi,
  type ModuleMenuItem,
  type ModuleMenuPatch,
} from "../modules";
export {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Empty,
  Field,
  Loading,
  PasswordField,
  Textarea,
  useToast,
} from "../../components/ui";
export { api, ApiError, call } from "../api";
export { useAsync, errorText } from "../hooks";
export {
  useModuleAgent,
  activeModuleAgent,
  setModuleAgent,
  subscribeModuleAgent,
  type ModuleAgent,
  type ModuleAgentTool,
  type ModuleAgentStep,
  type ModuleAgentProgress,
} from "../moduleAgent";
export { useAuth } from "../auth";
// навигация экрана модуля (redirect на /login с state.from и т.п.)
export { Link, useLocation, useNavigate } from "react-router-dom";
export { ExtTabs } from "../../components/ExtTabs";
export { ExtWidgets } from "../../components/ExtWidgets";
export { FullChatScreen } from "../../chat/FullChatScreen";
export type { NavNode, RoleInfo, User } from "../api";
// чат: экран модуля может открыть нужный диалог в правом доке (навигатор чатов)
export { chatDockOpen, setChatDockOpen, toggleChatDock } from "../chatdock";
export { initChat, newChat, selectSession, useChatStore } from "../../chat/aai/services/chat/store.js";
