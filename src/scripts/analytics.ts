/**
 * Аналитика сайта: один вход, четыре явных события, автосбора нет.
 *
 * Автосбор выключен намеренно. Карта — это canvas и сотни узлов списка:
 * автоматические события тонут в кликах по разметке и не отвечают ни на один
 * вопрос, зато съедают квоту. Здесь только то, что нужно, чтобы понять:
 * какие страницы открывают, какие вакансии выбирают на карте, как сужают
 * выборку и что уводят на hh.
 *
 * Модуль импортирует тест (`tests/analytics.test.ts`), поэтому чистые функции
 * ниже не трогают `document` и не читают `import.meta.env`: всё, что зависит
 * от сборки, живёт внутри `initAnalytics`.
 */

export type PageType =
  | "map"
  | "eda"
  | "vacancy"
  | "company"
  | "city"
  | "role"
  | "graph"
  | "changes"
  | "about"
  | "other";

type Props = Record<string, unknown>;
type Capture = (event: string, props?: Props) => void;

/**
 * Сегмент пути → тип страницы. `base` — `import.meta.env.BASE_URL`; на GitHub
 * Pages это `/vacancy-map/`, и без срезания базы всё схлопнулось бы в `other`.
 *
 * Префикс языка срезается вместе с базой: `/vacancy-map/en/eda/` — это та же
 * аналитика, а не `other`. Иначе каждая английская страница попадала бы в
 * отчёт как «прочее» и язык нельзя было бы сравнить с языком.
 *
 * `index.html` и хвостовой слэш снимаются: `trailingSlash: "ignore"` отдаёт
 * и `/about/`, и `/about/index.html` в зависимости от того, кто пришёл.
 */
export function pageTypeFromPath(pathname: string, base = "/"): PageType {
  const trimmedBase = base.replace(/\/+$/, "");
  let rest = pathname;
  if (trimmedBase && (rest === trimmedBase || rest.startsWith(`${trimmedBase}/`))) {
    rest = rest.slice(trimmedBase.length);
  }
  const clean = rest
    .replace(/^\/+/, "")
    .replace(/^en(?=\/|$)/, "")
    .replace(/^\/+/, "")
    .replace(/index\.html$/, "")
    .replace(/\/+$/, "");
  if (!clean) return "map";
  const head = clean.split("/")[0];
  switch (head) {
    case "vacancy":
      return "vacancy";
    case "company":
      return "company";
    case "city":
      return "city";
    case "role":
      return "role";
    case "eda":
      return "eda";
    case "graph":
      return "graph";
    case "changes":
      return "changes";
    case "about":
      return "about";
    default:
      return "other";
  }
}

/** `id` вакансии из пути страницы: `/vacancy-map/vacancy/139494876/`. */
export function vacancyIdFromPath(pathname: string): string | null {
  const match = pathname.match(/\/vacancy\/(\d+)\/?/);
  return match ? match[1] : null;
}

/**
 * Отпечаток состояния фильтров. Нужен, чтобы ползунок вилки не набивал по
 * событию на пиксель: одинаковое состояние отправляется один раз.
 */
export function filterSignature(props: Props): string {
  return JSON.stringify(
    Object.keys(props)
      .sort()
      .map((key) => [key, props[key]]),
  );
}

/** `undefined` и пустые строки в PostHog не уходят: пустое свойство хуже отсутствующего. */
function compact(props: Props): Props {
  return Object.fromEntries(
    Object.entries(props).filter(([, value]) => value !== undefined && value !== null && value !== ""),
  );
}

/* ---------- шина: события до загрузки SDK не теряются ---------- */

let send: Capture | null = null;
const pending: Array<[string, Props | undefined]> = [];

function capture(event: string, props?: Props): void {
  if (send) send(event, compact(props ?? {}));
  else pending.push([event, compact(props ?? {})]);
}

/* ---------- свойства страницы ---------- */

/**
 * Свойства `$pageview`. Часть приходит от страницы через JSON-узел
 * `#analytics-config` (страница вакансии знает название, компанию и город),
 * часть выводится из пути здесь же — так тип страницы не может «забыть»
 * передать один шаблон.
 */
function pageProps(): Props {
  let config: Props = {};
  const node = document.getElementById("analytics-config");
  if (node?.textContent) {
    try {
      config = JSON.parse(node.textContent) as Props;
    } catch {
      config = {};
    }
  }

  const derived: Props = {
    page_type: pageTypeFromPath(location.pathname, import.meta.env.BASE_URL),
  };
  const id = vacancyIdFromPath(location.pathname);
  if (id) derived.vacancy_id = id;

  return compact({ ...derived, ...config });
}

/* ---------- события ---------- */

/**
 * Вакансию выбрали на карте. Отдельное событие нужно потому, что выбор пишет
 * только `#v=<id>` через `replaceState`: нового pageview нет, и без этого
 * события «какие вакансии смотрят» на карте не видно вообще.
 */
export function captureVacancyCardOpened(
  point: {
    id: number | string;
    name?: string;
    company?: string;
    city?: string;
    role?: string;
    workplace?: string;
  },
  source: "list" | "marker" | "suggest",
): void {
  capture("vacancy_card_opened", {
    vacancy_id: String(point.id),
    vacancy_title: point.name,
    company: point.company,
    city: point.city,
    role: point.role,
    workplace: point.workplace,
    source,
  });
}

let filterTimer: ReturnType<typeof setTimeout> | undefined;
let lastFilters = "";

/**
 * Фильтр изменился. Дебаунс 500 мс склеивает набор в поиске и проезд ползунком
 * в одно событие; `filterSignature` не даёт отправить то же состояние дважды.
 */
export function captureFiltersApplied(props: Props): void {
  const signature = filterSignature(props);
  if (signature === lastFilters) return;
  lastFilters = signature;
  if (filterTimer) clearTimeout(filterTimer);
  filterTimer = setTimeout(() => capture("filters_applied", props), 500);
}

export function captureVacancySaved(vacancyId: number | string, saved: boolean): void {
  capture("vacancy_saved", { vacancy_id: String(vacancyId), saved });
}

/* ---------- клик «Открыть на hh» ----------
 *
 * Один делегированный обработчик на документ: панель карты переиспользует
 * ссылку `#d-link` и меняет только `href`, поэтому вешать слушатель на узел
 * значило бы терять его при каждой перерисовке.
 */
function bindOutbound(): void {
  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const link = target.closest<HTMLAnchorElement>('a[data-analytics="outbound-hh"]');
    if (!link) return;
    capture("vacancy_outbound_click", {
      vacancy_id: link.dataset.vacancyId,
      surface: link.dataset.analyticsSurface || "unknown",
    });
  });
}

/* ---------- вход ---------- */

/**
 * Момент, когда SDK можно грузить, не отнимая канал у страницы.
 *
 * `posthog-js` весит ~130 КБ gzip — больше четверти первого экрана. Пока он
 * качается, карта ждёт те же данные по тому же каналу, и на 3G это стоит
 * больше секунды до первого кадра (замер: 8,2 с против 6,8 с).
 *
 * Карта объявляет себя через `data-rendered` (первый `draw()` в
 * `src/scripts/map.ts`) или `data-error` (загрузка не удалась); остальные
 * страницы ждут `load` — там конкурировать не за что, но и влезать в вёрстку
 * незачем. Обе ветки ограничены сверху: потерять pageview хуже, чем отправить
 * его на секунду позже. События, случившиеся до старта, не теряются — `capture`
 * кладёт их в `pending` и досылает после инициализации.
 */
function whenPageSettled(): Promise<void> {
  return new Promise((resolve) => {
    const root = document.documentElement;
    const isMap = Boolean(document.getElementById("map"));
    let observer: MutationObserver | undefined;
    let done = false;
    const settle = () => {
      if (done) return;
      done = true;
      observer?.disconnect();
      resolve();
    };

    if (!isMap) {
      if (document.readyState === "complete") setTimeout(settle, 300);
      else {
        window.addEventListener("load", () => setTimeout(settle, 300), { once: true });
        setTimeout(settle, 2500);
      }
      return;
    }

    if (root.dataset.rendered || root.dataset.error) {
      setTimeout(settle, 0);
      return;
    }
    observer = new MutationObserver(() => {
      if (root.dataset.rendered || root.dataset.error) settle();
    });
    observer.observe(root, { attributes: true, attributeFilter: ["data-rendered", "data-error"] });
    setTimeout(settle, 8000);
  });
}

/**
 * Поднимает PostHog. Без `PUBLIC_POSTHOG_*` в окружении молча выключается:
 * сайт обязан собираться и работать у того, кто клонировал репозиторий без
 * `.env`. Падение SDK (блокировщик, офлайн) тоже не должно ломать страницу.
 */
export async function initAnalytics(): Promise<void> {
  if (typeof window === "undefined") return;

  // Клик «Открыть на hh» вешается сразу: делегированный слушатель ничего не
  // весит, а ждать SDK ради него значило бы терять клики первых секунд.
  bindOutbound();

  const key = import.meta.env.PUBLIC_POSTHOG_KEY;
  const host = import.meta.env.PUBLIC_POSTHOG_HOST;
  if (!key || !host) return;

  await whenPageSettled();

  try {
    const { default: posthog } = await import("posthog-js");
    posthog.init(key, {
      api_host: host,
      // Свой pageview ниже: у него есть `page_type` и `vacancy_id`, у
      // автоматического — только URL.
      capture_pageview: false,
      autocapture: false,
      // Профили посетителей не создаём: на статичном каталоге они не нужны,
      // а `$process_person_profile: false` держит данные анонимными.
      person_profiles: "identified_only",
      respect_dnt: true,
      persistence: "localStorage",
      disable_session_recording: true,
      // Флагов на сайте нет — `/decide` не нужен, это минус один запрос.
      advanced_disable_flags: true,
      loaded: (ph) => {
        ph.register(pageProps());
        ph.capture("$pageview");
      },
    });

    send = (event, props) => {
      posthog.capture(event, props);
    };
    // Клик по hh мог случиться, пока грузился SDK: очередь досылается здесь.
    for (const [event, props] of pending.splice(0)) posthog.capture(event, props);
  } catch (error) {
    // Блокировщик или офлайн: страница работает, аналитики просто нет.
    console.debug("[analytics] выключена", error);
  }
}
