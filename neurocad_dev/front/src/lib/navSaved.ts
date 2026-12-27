// neurocad_dev/front/src/lib/navSaved.ts
//
// Навигатор запоминает в браузере (localStorage): в какой папке были и
// позицию полосы прокрутки — по каждой папке своя (ключ — id папки,
// «root» — верхний уровень). Возвращаясь в Навигатор, попадаешь туда же.

export type NavSavedState = {
  /** id папки, которая была открыта (null — верхний уровень) */
  folderId: number | null;
  /** прокрутка по папкам: ключ String(folderId) или "root" → scrollTop */
  scrolls: Record<string, number>;
  /** пространство навигатора: «общее» (по умолчанию) или «личное» */
  space: "shared" | "personal";
};

const KEY = "nc.nav.state.v1";

export function scrollKey(folderId: number | null): string {
  return folderId === null ? "root" : String(folderId);
}

export function readNavSaved(): NavSavedState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { folderId: null, scrolls: {}, space: "shared" };
    const data = JSON.parse(raw) as Partial<NavSavedState>;
    const folderId = Number(data?.folderId);
    return {
      folderId: Number.isFinite(folderId) && folderId > 0 ? folderId : null,
      scrolls: data?.scrolls && typeof data.scrolls === "object" ? data.scrolls : {},
      space: data?.space === "personal" ? "personal" : "shared",
    };
  } catch {
    return { folderId: null, scrolls: {}, space: "shared" };
  }
}

export function writeNavSaved(patch: Partial<NavSavedState>): void {
  try {
    const next = { ...readNavSaved(), ...patch };
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* localStorage недоступен — не страшно */
  }
}

/** Запомнить прокрутку конкретной папки. */
export function saveNavScroll(folderId: number | null, scroll: number): void {
  try {
    const cur = readNavSaved();
    cur.scrolls[scrollKey(folderId)] = Math.max(0, Math.round(scroll));
    localStorage.setItem(KEY, JSON.stringify(cur));
  } catch {
    /* ignore */
  }
}

export function savedNavScroll(folderId: number | null): number {
  const v = Number(readNavSaved().scrolls[scrollKey(folderId)] ?? 0);
  return Number.isFinite(v) && v > 0 ? v : 0;
}
