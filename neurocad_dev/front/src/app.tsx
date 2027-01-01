// neurocad_dev/front/src/app.tsx

// The SPA entry point as a module, so a project can compose its own frontend:
//
//   // front/src/main.tsx of the project
//   import { startApp } from "neurocad_dev/front/src/app";
//   startApp();
//
// Everything else (routes, registry, plugin bundles) is already wired: module
// screens found in `src/lib/modules.ts` are installed before React renders.
import { StrictMode } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import { AppRoutes } from "./AppRoutes";
import { registerChatWidget } from "./components/ChatDock";
import { ChatDockWidget } from "./chat/ChatDockWidget";
import { Splash } from "./components/Splash";
import { ToastProvider } from "./components/ui";
import { AuthProvider } from "./lib/auth";
import { installModule } from "./lib/modules";
// Экран встроенного модуля «Блог» (/core/blog/:navId).
import "./pages/HtmlPageScreen";
// Экран посадочной страницы (/blog/<slug>) внутри оболочки.
import "./pages/LandingPageScreen";
// Экран встроенного модуля «Шаблон HTML» (/core/htmltemplate/:navId).
import "./pages/HtmlTemplateScreen";
// Экран модуля «WebApp»: карточка-экземпляр (/core/webapp/:navId).
import "./pages/WebappScreen";
// Экран модуля «Каталог страниц» (/core/catalog/:navId[/page/:pageNavId]).
import "./pages/CatalogScreen";
import "./styles.css";
import { applyTheme } from "./lib/theme";

// Чат — часть оболочки (порт assistent-ai): панель справа на всех экранах.
// Регистрируем виджет до рендера, чтобы ChatDock отрисовал его сразу.
registerChatWidget(ChatDockWidget);

/** Publish the registry call for screens and plugin bundles. */
export function exposeRegistry(): void {
  window.neurocadInstallModule = installModule;
}

/** Применить сохранённую тему (светлая/тёмная/системная) до первого рендера. */
applyTheme();

export function AppShell(): ReactNode {
  return (
    <StrictMode>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </StrictMode>
  );
}

/** Mounts the SPA into #root; plugin bundles are loaded first. */
export async function startApp(): Promise<void> {
  exposeRegistry();
  const root = document.getElementById("root");
  if (!root) throw new Error("#root not found");
  const rootHandle = createRoot(root);
  // Сначала показываем только заглушку-загрузку: плагины (экраны модулей) и
  // данные ещё грузятся, но пользователь не видит ни пустого экрана, ни
  // карточек, которые вот-вот сменятся посадочной. Рендерим скрыто, а
  // результат (оболочку) показываем, когда все экраны установлены.
  rootHandle.render(<Splash />);
  await loadPluginBundles();
  rootHandle.render(<AppShell />);
}

/** Bundles served at /ui/<name>.js that call installModule themselves. */
export async function loadPluginBundles(): Promise<void> {
  try {
    const response = await fetch("/api/auth/config", { headers: { Accept: "application/json" } });
    if (!response.ok) return;
    const config = (await response.json()) as { ui_entries?: Array<{ url: string }> };
    await Promise.all(
      (config.ui_entries ?? []).map((entry) =>
        // a failing plugin must not take the app down
        import(/* @vite-ignore */ entry.url).catch((err) => {
          console.warn("module UI failed to load:", entry.url, err);
        }),
      ),
    );
  } catch (err) {
    console.warn("module UI list is unavailable", err);
  }
}

declare global {
  interface Window {
    neurocadInstallModule?: typeof installModule;
  }
}
