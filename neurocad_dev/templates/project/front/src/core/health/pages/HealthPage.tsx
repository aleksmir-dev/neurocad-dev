import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { Page } from "@/shared/layout/Page";

import { useHealth } from "../hooks";

export function HealthPage() {
  const { data, loading, error, reload } = useHealth();

  return (
    <Page>
      <Card title="Backend health">
        {loading ? <p>Loading…</p> : null}
        {error ? <p style={{ color: "#b91c1c" }}>Error: {error}</p> : null}
        {data ? (
          <ul>
            <li>status: {data.status}</li>
            <li>env: {data.env}</li>
            <li>neurocad-dev: {data.version}</li>
          </ul>
        ) : null}
        <Button variant="ghost" onClick={reload}>
          Reload
        </Button>
      </Card>
    </Page>
  );
}
