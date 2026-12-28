// neurocad_dev/front/src/components/ExtTabs.tsx
//
// <ExtTabs slot="profile.tabs" navId={navId} /> — вкладки-расширения для
// экрана модуля-хоста. Пункты приходят из реестра слотов (core.slots):
// модуль-гость объявляет EXTENDS в своём module.py, а свой экран кладёт в
// screens (defineModule({name, screens: { key: Component }})).
//
// Хост (напр. «Профиль пользователя») просто ставит одну строку:
//     <ExtTabs slot="profile.tabs" navId={navId} />
// — и все модули получают место в его экране без правки его кода.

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

export function ExtTabs({ slot, navId, params }: { slot: string; navId: number; params?: Record<string, string | undefined> }) {
  const [items, setItems] = useState<ExtItem[]>([]);
  const [active, setActive] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .coreExtensions(slot, navId)
      .then((res) => {
        if (!alive) return;
        const s = (res.slots || []).find((x) => x.key === slot);
        const list = ((s?.items || []) as unknown as ExtItem[]);
        setItems(list);
        if (list.length && !active) setActive(list[0].key);
      })
      .catch(() => alive && setItems([]))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot]);

  if (loading) return <Loading label="Загрузка вкладок…" />;
  if (!items.length) return null;

  const cur = items.find((i) => i.key === active) ?? items[0];
  const reg = registry();
  const Screen: ComponentType<ModuleEntryProps> | null =
    cur?.module && cur?.screen ? reg.screen(cur.module, cur.screen) : null;

  return (
    <div className="ext-tabs">
      <div className="ext-tabs-nav" role="tablist">
        {items.map((it) => (
          <button
            key={it.key}
            type="button"
            role="tab"
            aria-selected={it.key === cur?.key}
            className={`ext-tab${it.key === cur?.key ? " is-active" : ""}`}
            onClick={() => setActive(it.key)}
          >
            {it.title || it.key}
          </button>
        ))}
      </div>
      <div className="ext-tabs-body" role="tabpanel">
        {Screen ? (
          <Screen navId={navId} params={params ?? {}} />
        ) : (
          <p className="muted">Вкладка «{cur?.title || cur?.key}» пока не подключена (модуль {cur?.module}).</p>
        )}
      </div>
    </div>
  );
}
