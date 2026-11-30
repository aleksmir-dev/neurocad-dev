import { Link, Outlet, RouterProvider, createBrowserRouter } from "react-router-dom";

import { HealthWidget } from "@/core/health";
import { Card } from "@/shared/components/Card";
import { Header } from "@/shared/layout/Header";
import { Page } from "@/shared/layout/Page";
import { config } from "@/utils/config";
import { routes } from "@/utils/router";

function Layout() {
  return (
    <>
      <Header />
      <Outlet />
    </>
  );
}

function HomePage() {
  return (
    <Page>
      <Card title={config.appTitle}>
        <p>
          Modular skeleton: <code>back/app/core/*</code> mirrors{" "}
          <code>front/src/core/*</code> — same module names, same API prefixes.
        </p>
        <p>
          Backend status: <HealthWidget />
        </p>
        <p>
          <Link to="/health" style={{ color: "#1d4ed8" }}>
            Open /health →
          </Link>
        </p>
      </Card>
    </Page>
  );
}

// Module routes first (src/utils/router.tsx), then the shell.
const router = createBrowserRouter([
  {
    path: "/",
    element: <Layout />,
    children: [...routes, { index: true, element: <HomePage /> }, { path: "*", element: <HomePage /> }],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
