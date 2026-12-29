// neurocad_dev/front/src/components/ExtWidgets.tsx
//
// <ExtWidgets slot="overview.widgets" /> — виджеты, которые регистрируют
// модули в слот (core.slots): модуль объявляет EXTENDS в своём module.py
//     EXTENDS = [{"slot": "overview.widgets", "key": "billing", "title": "Биллинг",
//                 "screen": "billing_widget", "order": 10}]
// а экран кладёт в screens (defineModule({name, screens: { key: Component }})).
//
// Экран «Обзор» (ядро) просто ставит одну строку — и все модули получают
// место на обзоре без правки ядра. Каждый виджет рисуется в своей карточке:
// заголовок + экран модуля (без tab-переключателей — виджетов может быть много).

import { useEffect, useState } from "react";
import type { ComponentType } from "react";

import { api } from "@/lib/api";
import { registry, type ModuleEntryProps } from "@/lib/modules";
import { Loading } from "@/components/ui";

type ExtItem = {
  slot: string;
  key: string;
  title: string;
  icon?: string;
  order?: number;
  screen?: string;
  admin?: boolean;
  auth?: boolean;
  module?: string;
};

export function ExtWidgets({ slot }: { slot: string }) {
  const [items, setItems] = useState<ExtItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .coreExtensions(slot)
      .then((res) => {
        if (!alive) return;
        const s = (res.slots || []).find((x) => x.key === slot);
        setItems(((s?.items || []) as unknown as ExtItem[]).slice());
      })
      .catch(() => alive && setItems([]))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [slot]);

  if (loading) return <Loading label="Загрузка виджетов…" />;
  if (!items.length) return null;

  const reg = registry();
  const sorted = items
    .slice()
    .sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || (a.title || "").localeCompare(b.title || ""));

  return (
    <div className="ext-widgets">
      {sorted.map((it) => {
        const Screen: ComponentType<ModuleEntryProps> | null =
          it.module && it.screen ? reg.screen(it.module, it.screen) : null;
        if (!Screen) return null;
        return (
          <section key={it.key} className="ext-widget">
            <div className="ext-widget-head">
              <h3 className="ext-widget-title">{it.title || it.key}</h3>
            </div>
            <div className="ext-widget-body">
              <Screen navId={0} params={{}} />
            </div>
          </section>
        );
      })}
    </div>
  );
}
