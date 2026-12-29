// neurocad_dev/front/src/lib/lastCard.ts
//
// Последняя открытая карточка модуля (в localStorage): /core/<module>/<navId>.
// Нужна на входе: если пользователь уже что-то открывал — вернуть его туда;
// если ещё ничего не открывал (новый пользователь) — ведём в «Кодер Клиент».

const KEY = "nc.lastCard.v1";

export type LastCard = {
  module: string;
  navId: number;
  path: string;
};

export function saveLastCard(card: LastCard): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(card));
  } catch {
    /* localStorage недоступен — не страшно */
  }
}

export function readLastCard(): LastCard | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<LastCard>;
    if (d && typeof d.module === "string" && d.module && Number(d.navId) > 0 && typeof d.path === "string" && d.path) {
      return { module: d.module, navId: Number(d.navId), path: d.path };
    }
    return null;
  } catch {
    return null;
  }
}
