/**
 * Отложенные вакансии на всех страницах: счётчик в шапке и кнопка «Отложить»
 * на странице вакансии. Хранилище и события — из `src/lib/saved.ts`.
 *
 * Модуль импортируется один раз из `SiteNav.astro` (шапка есть на каждой
 * странице), поэтому счётчик обновляется и после клика по кнопке, и после
 * сохранения на карте в соседней вкладке (`storage`).
 *
 * Снимок меняется, и id из localStorage может больше не быть в выдаче. Если
 * в списке что-то есть, один раз читаем маленький `vacancy-ids.json` и
 * вычищаем исчезнувшие id: иначе счётчик показывал бы 2 при пустом сравнении.
 * Пока проверка идёт, счётчик скрыт, а не мигает старым числом.
 */
import {
  SAVED_EVENT,
  SAVED_KEY,
  filterSaved,
  parseSaved,
  serializeSaved,
  toggleSaved,
} from "../lib/saved";

/** Множество id текущего снимка; `null` — проверка ещё не прошла или сеть упала. */
let validIds: Set<number> | null = null;
/** Можно ли уже показывать счётчик (пустой список проверять не нужно). */
let ready = false;

function readSaved(): number[] {
  try {
    return parseSaved(localStorage.getItem(SAVED_KEY));
  } catch {
    return [];
  }
}

function writeSaved(ids: number[]): void {
  try {
    localStorage.setItem(SAVED_KEY, serializeSaved(ids));
  } catch {
    /* приватный режим: список живёт до перезагрузки */
  }
  window.dispatchEvent(new CustomEvent(SAVED_EVENT, { detail: { count: ids.length } }));
}

function currentIds(raw: readonly number[]): number[] {
  return validIds ? filterSaved(raw, validIds) : [...raw];
}

function syncSaved(): void {
  const raw = readSaved();
  const ids = currentIds(raw);
  const count = ids.length;
  // До проверки с непустым списком не показываем сырое число: это и есть
  // «счётчик 2 при пустом сравнении» после смены снимка.
  const showCount = ready || raw.length === 0;

  for (const node of document.querySelectorAll<HTMLElement>("[data-saved-count]")) {
    node.textContent = String(count);
    node.hidden = !showCount || count === 0;
  }

  const button = document.querySelector<HTMLButtonElement>("[data-save-vacancy]");
  if (!button) return;
  const id = Number(button.dataset.saveVacancy);
  if (!Number.isFinite(id)) return;
  const saved = ids.includes(id);
  button.setAttribute("aria-pressed", String(saved));
  const label = button.querySelector<HTMLElement>(".save-label");
  if (label) {
    label.textContent = saved
      ? (button.dataset.savedLabel ?? label.textContent ?? "")
      : (button.dataset.saveLabel ?? label.textContent ?? "");
  }
}

/** Сверка localStorage с текущим снимком; сеть упала — доверяем списку. */
async function validateSaved(): Promise<void> {
  const raw = readSaved();
  if (!raw.length) {
    ready = true;
    syncSaved();
    return;
  }
  try {
    const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
    const response = await fetch(`${base}assets/vacancy-ids.json`, { cache: "force-cache" });
    if (!response.ok) throw new Error(`vacancy-ids: ${response.status}`);
    const payload: unknown = await response.json();
    const list = Array.isArray(payload)
      ? payload
      : (payload as { ids?: unknown } | null)?.ids;
    if (!Array.isArray(list)) throw new Error("vacancy-ids: bad payload");
    validIds = new Set(
      list.filter((value): value is number => typeof value === "number" && Number.isFinite(value)),
    );
    const cleaned = filterSaved(raw, validIds);
    if (cleaned.length !== raw.length) {
      try {
        localStorage.setItem(SAVED_KEY, serializeSaved(cleaned));
      } catch {
        /* приватный режим: в памяти всё равно покажем очищенный список */
      }
    }
  } catch {
    validIds = null;
  } finally {
    ready = true;
    syncSaved();
  }
}

function initSaved(): void {
  const initial = readSaved();
  if (initial.length) void validateSaved();
  else {
    ready = true;
    syncSaved();
  }

  const button = document.querySelector<HTMLButtonElement>("[data-save-vacancy]");
  if (button) {
    button.addEventListener("click", () => {
      const id = Number(button.dataset.saveVacancy);
      if (!Number.isFinite(id)) return;
      writeSaved(toggleSaved(readSaved(), id));
    });
  }

  window.addEventListener(SAVED_EVENT, syncSaved);
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key === SAVED_KEY) syncSaved();
  });
}

initSaved();
