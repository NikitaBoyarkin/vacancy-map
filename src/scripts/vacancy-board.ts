/**
 * Доски `/vacancy/`: одна механика на пять досок — «Доска» и четыре разреза
 * («Свежие», «Без вилки», «Другие источники», «Закрытые»).
 *
 * Механику собирают один раз (этот модуль) и запускают на каждой доске,
 * размеченной `data-vacancy-board="<имя>"`: группировка и сортировка
 * переставляют уже отрендеренные карточки, поиск фильтрует их тем же ранкером,
 * что на карте, вид переключает раскладку тех же узлов. Разрез отличается от
 * главной доски только именем — оно даёт всем узлам свои `id` (`#fresh-board`,
 * `#fresh-group`…), а параметрам адреса свой префикс (`?fresh-g=city`), чтобы
 * пять досок на одной странице не спорили за один `?g=`. Главная доска
 * (`data-vacancy-board="vacancy"`) сохраняет старые параметры `g/s/f/v`: уже
 * опубликованные ссылки на доску не должны омертветь.
 *
 * Правила, которые здесь важнее кода:
 *
 * 1. **Кнопка-ссылка — источник данных, разметка — рабочая страница.** Узлы
 *    рендерит сервер, скрипт только переставляет их, поэтому ссылки и подписи
 *    от перегруппировки не пересобираются.
 * 2. **Параметр адреса валидируется по option-ам самой доски**, а не по
 *    глобальному списку осей: у «Без вилки» денежной оси нет, поэтому
 *    `?no-salary-g=salary` откатит к дефолту, хотя такая ось вообще существует.
 *    Руками в адрес нельзя включить ось, которой у разреза нет.
 * 3. **Хеш (#fresh) управляет вкладками разделов, параметры — досками.**
 *    Состояния не смешиваются: разрез открывается ссылкой `#fresh`, доска
 *    разреза — ссылкой `?fresh-g=city#fresh`.
 */

import {
  DEFAULT_VACANCY_VIEW,
  boardCountLabel,
  isVacancyView,
  normalizeVacancyView,
  vacancyBoard,
  vacancySearchIndex,
  vacancyTableColumns,
  type VacancyItem,
  type VacancySortKey,
  type VacancyViewKey,
} from "../lib/vacancy-board";
import { rank } from "../lib/search";
import { fmtDate } from "../i18n/format";
import { isLang, type Lang } from "../i18n/lang";
import { binder } from "../i18n/t";
import { board as boardDict } from "../i18n/dict/board";

/** Все доски страницы размечены `data-vacancy-board="<имя>"`. */
export function initVacancyBoards(): void {
  const companyLinks = readCompanyLinks();
  for (const board of document.querySelectorAll<HTMLElement>("[data-vacancy-board]")) {
    initVacancyBoard(board, companyLinks);
  }
}

/**
 * Карта «компания → адрес её страницы» из JSON-блока страницы. Без блока или
 * с битым JSON возвращаем пустую карту: вкладки компаний тогда остаются
 * кнопками переключения группы, а не ломают доску.
 */
function readCompanyLinks(): Record<string, string> {
  const node = document.getElementById("employer-links");
  if (!node?.textContent) return {};
  try {
    const parsed: unknown = JSON.parse(node.textContent);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

/**
 * Имя доски — префикс всех её узлов и параметров адреса. Хвост `part` тот же,
 * что был у единственной доски: `board`, `group`, `sort`, `filter`, `count`,
 * `empty`, `view`, `view-label`.
 */
function initVacancyBoard(board: HTMLElement, companyLinks: Record<string, string>): void {
  const name = board.dataset.vacancyBoard ?? "vacancy";
  const gid = (part: string): string => `${name}-${part}`;
  // Параметр адреса доски: у главной — старые однобуквенные `g/s/f/v`, у
  // разреза — именованные, чтобы пять досок не делили один ключ.
  const urlKey = (part: string): string => (name === "vacancy" ? part : `${name}-${part}`);

  const groupSelect = document.querySelector<HTMLSelectElement>(`#${gid("group")}`);
  const sortSelect = document.querySelector<HTMLSelectElement>(`#${gid("sort")}`);
  const input = document.querySelector<HTMLInputElement>(`#${gid("filter")}`);
  const count = document.querySelector<HTMLElement>(`#${gid("count")}`);
  const empty = document.querySelector<HTMLElement>(`#${gid("empty")}`);
  const viewButtons = [...document.querySelectorAll<HTMLButtonElement>(`#${gid("view")} .view-btn`)];

  if (board && groupSelect && sortSelect && input && count && empty) {
    // Язык приходит из разметки, а не угадывается по адресу: подписи колонок и
    // счётчика пересобираются здесь, и счётчик «выбрано» не должен менять предлог.
    const lang: Lang = isLang(board.dataset.lang) ? board.dataset.lang : "ru";
    const t = binder(lang, boardDict);

    // Вид — состояние раскладки, а не выбор данных: `buttons` совпадает с HTML,
    // который отдаёт сервер, поэтому без JS читатель видит тот же список.
    let view: VacancyViewKey = DEFAULT_VACANCY_VIEW;

    // Вкладки групп нужны всем трём видам: в карточках внутри активной группы
    // лежат все её карточки на всю ширину. Свои атрибуты (`data-group-*`) — не
    // `data-tab*`: внешние вкладки разделов при совпадении отключились бы.
    let groupTab: string | null = null;
    const tabByKey = new Map<string, HTMLElement>();

    const cards = [...board.querySelectorAll<HTMLElement>(".vacancy-card")];
    const total = cards.length;
    const snapshot = board.dataset.snapshot ?? "";

    // Дефолт разреза — то, что собрал сервер (`selected` в разметке). Захватываю
    // его до применения адреса: «опустить параметр» должен означать «вернуться
    // к серверному виду», а не «к первому пункту списка» — иначе ссылка без
    // параметров и разрез после сброса выглядели бы по-разному.
    const serverDefaultGroup = groupSelect.value;
    const serverDefaultSort = sortSelect.value;

    // Узел вакансии — источник данных: скрипт переставляет уже отрендеренные
    // ссылки, поэтому подписи и числа в них не пересобираются.
    const byEntry = new Map<VacancyItem, HTMLElement>();
    const num = (value: string | undefined) => (value ? Number(value) : null);
    const entries = cards.map((card) => {
      const entry: VacancyItem = {
        id: Number(card.dataset.id ?? 0),
        title: card.dataset.title ?? "",
        company: card.dataset.company ?? "",
        city: card.dataset.city ?? "",
        role: (card.dataset.role ?? "другое") as VacancyItem["role"],
        experience: (card.dataset.experience ?? "без опыта") as VacancyItem["experience"],
        workplace: card.dataset.workplace ?? "",
        grade: card.dataset.grade ?? "",
        published: card.dataset.published ?? "",
        salaryFrom: num(card.dataset.from),
        salaryTo: num(card.dataset.to),
        mid: num(card.dataset.mid),
        currency: card.dataset.currency || null,
        source: card.dataset.source || null,
      };
      byEntry.set(entry, card);
      return entry;
    });
    // Обратная связка: отбор возвращает элементы, а прятать надо узлы-ссылки.
    const entryOfCard = new Map(cards.map((card, i) => [card, entries[i]]));

    // Индекс собирается один раз: `prepare` стеммит поля заголовка, компании и
    // города, и делать это на каждый keystroke незачем.
    const index = vacancySearchIndex(entries);

    // Дата-колонка таблицы — «Опубликована»: у «Других источников» даты нет,
    // и пустая колонка над 62 строками была бы не плотностью, а ложью.
    const hasPublished = entries.some((entry) => entry.published !== "");

    /** Кнопки и атрибут доски — одно состояние, чтобы его нельзя было развести. */
    const syncView = () => {
      board.dataset.view = view;
      for (const button of viewButtons) {
        button.setAttribute("aria-pressed", String(button.dataset.view === view));
      }
    };

    const activateGroupTab = (key: string) => {
      groupTab = key;
      for (const tab of tabByKey.values()) {
        const active = tab.dataset.groupTab === key;
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
      }
      for (const panel of board.querySelectorAll<HTMLElement>("[data-group-panel]")) {
        panel.hidden = panel.dataset.groupPanel !== key;
      }
    };

    const createGroupTabs = (buckets: ReturnType<typeof vacancyBoard>) => {
      const tablist = document.createElement("div");
      tablist.className = "board-group-tabs";
      tablist.setAttribute("role", "tablist");
      tablist.setAttribute("aria-label", t("groups.tabs.label"));
      tabByKey.clear();
      const byCompany = groupSelect.value === "company";
      buckets.forEach((bucket, index) => {
        // В группировке «По компании» у работодателя с собранной страницей
        // вкладка — ссылка на неё; у остальных (меньше трёх вакансий) —
        // кнопка переключения группы, как раньше.
        const link = byCompany ? companyLinks[bucket.label] : undefined;
        let tab: HTMLElement;
        if (link) {
          const anchor = document.createElement("a");
          anchor.href = link;
          anchor.className = "board-group-tab board-group-tab--link";
          tab = anchor;
        } else {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "board-group-tab";
          tab = button;
        }
        // Имя доски в id: пять досок на одной странице не должны получить
        // одинаковые `aria-controls`, как только каждая собрала свои вкладки.
        tab.id = `vg-${name}-tab-${index}`;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-controls", `vg-${name}-panel-${index}`);
        tab.dataset.groupTab = bucket.key;
        const label = document.createElement("span");
        label.textContent = bucket.label;
        const count = document.createElement("span");
        count.className = "board-col-count";
        count.textContent = boardCountLabel(lang, bucket.vacancies);
        tab.append(label, count);
        tablist.append(tab);
        tabByKey.set(bucket.key, tab);
      });
      return tablist;
    };

    const applyFilter = () => {
      // Тем же ранкером, что и на карте: несколько слов, синонимы городов,
      // транслит, опечатка. Подстрока по склеенной строке давала ноль на
      // «аналитик москва» и одну запись на «спб».
      const matched = new Set<VacancyItem>(rank(index, input.value).items);
      let visible = 0;
      for (const card of cards) {
        const entry = entryOfCard.get(card);
        const show = entry !== undefined && matched.has(entry);
        card.hidden = !show;
        // В таблице и списке карточка лежит внутри строки/пункта: спрятать
        // надо и обёртку, иначе останется пустая ячейка или маркер списка.
        const row = card.closest("tr, li");
        if (row) (row as HTMLElement).hidden = !show;
        if (show) visible += 1;
      }

      // Группа — общий `[data-key]` во всех трёх раскладках: панель карточек,
      // списка или таблицы. Счётчик группы и её вкладки считают одни и
      // те же видимые карточки, поэтому после поиска не расходятся.
      for (const group of board.querySelectorAll<HTMLElement>("[data-key]")) {
        const shown = [...group.querySelectorAll<HTMLElement>(".vacancy-card")].filter(
          (card) => !card.hidden,
        );
        // Панель вкладки скрывает и активный выбор: не только пустоту.
        const isTabPanel = group.dataset.groupPanel !== undefined;
        group.hidden =
          shown.length === 0 || (isTabPanel && group.dataset.groupPanel !== groupTab);
        const label = group.querySelector<HTMLElement>(".board-col-count");
        if (label) label.textContent = boardCountLabel(lang, shown.length);
        const tab = tabByKey.get(group.dataset.key ?? "");
        if (tab) {
          tab.hidden = shown.length === 0;
          const tabCount = tab.querySelector<HTMLElement>(".board-col-count");
          if (tabCount) tabCount.textContent = boardCountLabel(lang, shown.length);
        }
      }

      // Поиск мог опустошить открытую группу: тогда открываем первую непустую.
      if (groupTab && tabByKey.get(groupTab)?.hidden) {
        const first = [...tabByKey.values()].find((tab) => !tab.hidden);
        if (first) activateGroupTab(first.dataset.groupTab ?? "");
      }

      count.textContent = t("tools.count", { shown: visible, total });
      empty.hidden = visible !== 0;
    };

    /**
     * Три раскладки одного набора узлов: карточка не клонируется и не
     * пересобирается, она переезжает в нужную обёртку. Поэтому ссылки, цифры и
     * подписи остаются серверными, а вид можно вернуть кнопкой без перезагрузки.
     */
    const render = () => {
      const group = groupSelect.value as Parameters<typeof vacancyBoard>[1];
      const sort = sortSelect.value as VacancySortKey;
      const buckets = vacancyBoard(entries, group, sort, snapshot, lang);
      const fragment = document.createDocumentFragment();
      // Вкладки пересоздаются вместе с раскладкой; старые узлы фильтр не трогает.
      tabByKey.clear();

      if (view === "table") {
        // Одна таблица на группу внутри своей панели: так `role="tabpanel"`
        // висит на обычном div, а не перебивает семантику `tbody`.
        const wrapper = document.createElement("div");
        wrapper.className = "vacancy-table-view";
        wrapper.append(createGroupTabs(buckets));

        buckets.forEach((bucket, index) => {
          const panel = document.createElement("div");
          panel.className = "board-group-panel";
          panel.id = `vg-${name}-panel-${index}`;
          panel.setAttribute("role", "tabpanel");
          panel.setAttribute("aria-labelledby", `vg-${name}-tab-${index}`);
          panel.dataset.groupPanel = bucket.key;
          panel.dataset.key = bucket.key;

          const wrap = document.createElement("div");
          wrap.className = "vacancy-table-wrap";
          const table = document.createElement("table");
          table.className = "vacancy-table";

          const thead = document.createElement("thead");
          const headRow = document.createElement("tr");
          for (const column of vacancyTableColumns(lang, { withDate: hasPublished })) {
            const th = document.createElement("th");
            th.scope = "col";
            th.dataset.col = column.id;
            th.textContent = column.label;
            headRow.append(th);
          }
          thead.append(headRow);
          table.append(thead);

          const tbody = document.createElement("tbody");
          for (const entry of bucket.items) {
            const card = byEntry.get(entry);
            if (!card) continue;
            const row = document.createElement("tr");
            row.dataset.id = String(entry.id);
            const titleCell = document.createElement("td");
            titleCell.className = "vacancy-table-title";
            titleCell.append(card);
            const salaryCell = document.createElement("td");
            salaryCell.textContent =
              card.querySelector(".vacancy-salary")?.textContent?.trim() ?? "";
            const detailsCell = document.createElement("td");
            detailsCell.textContent = card.querySelector(".vacancy-meta")?.textContent?.trim() ?? "";
            // Порядок ячеек — порядок колонок: издательская дата идёт последней.
            if (hasPublished) {
              const publishedCell = document.createElement("td");
              publishedCell.textContent = entry.published ? fmtDate(lang, entry.published) : "—";
              row.append(titleCell, salaryCell, detailsCell, publishedCell);
            } else {
              row.append(titleCell, salaryCell, detailsCell);
            }
            tbody.append(row);
          }
          table.append(tbody);
          wrap.append(table);
          panel.append(wrap);
          wrapper.append(panel);
        });
        fragment.append(wrapper);
      } else if (view === "list") {
        const wrapper = document.createElement("div");
        wrapper.className = "vacancy-view-list";
        wrapper.append(createGroupTabs(buckets));

        buckets.forEach((bucket, index) => {
          const section = document.createElement("section");
          section.className = "list-group";
          section.dataset.key = bucket.key;
          section.dataset.groupPanel = bucket.key;
          section.id = `vg-${name}-panel-${index}`;
          section.setAttribute("role", "tabpanel");
          section.setAttribute("aria-labelledby", `vg-${name}-tab-${index}`);
          const list = document.createElement("ul");
          list.className = "vacancy-list";
          for (const entry of bucket.items) {
            const card = byEntry.get(entry);
            if (!card) continue;
            const li = document.createElement("li");
            li.append(card);

            // Список — компактная строка: сам узел карточки остаётся нетронутым
            // (таблица читает её подписи), а бейджи строятся рядом из его текста.
            const salary = card.querySelector(".vacancy-salary")?.textContent?.trim() ?? "";
            const meta = (card.querySelector(".vacancy-meta")?.textContent?.trim() ?? "")
              .split(" · ")
              .filter(Boolean);
            const kinds = ["company", "city", "role", "exp"];
            const parts: { text: string; kind: string }[] = [];
            if (salary) parts.push({ text: salary, kind: "salary" });
            meta.forEach((text, index) =>
              parts.push({ text, kind: kinds[index] ?? "extra" }),
            );
            const badges = document.createElement("span");
            badges.className = "vacancy-list-badges";
            const missing = card.querySelector(".vacancy-salary.is-missing");
            for (const part of parts) {
              const badge = document.createElement("span");
              badge.className = `vacancy-list-badge vacancy-list-badge--${part.kind}`;
              if (part.kind === "salary" && missing) badge.classList.add("is-missing");
              badge.textContent = part.text;
              badges.append(badge);
            }
            li.append(badges);
            list.append(li);
          }
          section.append(list);
          wrapper.append(section);
        });
        fragment.append(wrapper);
      } else {
        // Кнопки: вкладки по группам, внутри активной — компактные
        // кнопки-ссылки в свободной сетке. Узел ссылки не клонируется.
        const wrapper = document.createElement("div");
        wrapper.className = "vacancy-buttons-view";
        wrapper.append(createGroupTabs(buckets));

        buckets.forEach((bucket, index) => {
          const panel = document.createElement("section");
          panel.className = "vacancy-button-stack";
          panel.dataset.key = bucket.key;
          panel.dataset.groupPanel = bucket.key;
          panel.id = `vg-${name}-panel-${index}`;
          panel.setAttribute("role", "tabpanel");
          panel.setAttribute("aria-labelledby", `vg-${name}-tab-${index}`);
          for (const entry of bucket.items) {
            const card = byEntry.get(entry);
            if (card) panel.append(card);
          }
          wrapper.append(panel);
        });
        fragment.append(wrapper);
      }

      board.replaceChildren(fragment);
      if (view === "table" || view === "list" || view === "buttons") {
        const keys = [...tabByKey.keys()];
        // Выбор переживает смену вида и сортировки, пока группа существует;
        // при смене группировки ключей уже нет — открываем первую.
        activateGroupTab(groupTab && keys.includes(groupTab) ? groupTab : (keys[0] ?? ""));
      }
      syncView();
      applyFilter();
    };

    // Разрез живёт в адресе: ссылкой передаётся и вид доски. Дефолт в URL не
    // пишется, иначе каждая ссылка на `/vacancy/` обрастает `?g=role&s=…`.
    const syncUrl = () => {
      const url = new URL(location.href);
      const group = groupSelect.value;
      const sort = sortSelect.value;
      const setOrDrop = (key: string, value: string, fallback: string) => {
        if (value === fallback) url.searchParams.delete(key);
        else url.searchParams.set(key, value);
      };
      setOrDrop(urlKey("g"), group, serverDefaultGroup);
      setOrDrop(urlKey("s"), sort, serverDefaultSort);
      const filter = input.value.trim();
      if (!filter) url.searchParams.delete(urlKey("f"));
      else url.searchParams.set(urlKey("f"), filter);
      if (view === DEFAULT_VACANCY_VIEW) url.searchParams.delete(urlKey("v"));
      else url.searchParams.set(urlKey("v"), view);
      history.replaceState(null, "", url);
    };

    const fromUrl = (name: string) => new URLSearchParams(location.search).get(name) ?? "";
    // Параметр принимается, только если ось есть у этой доски: `<option>`
    // — и есть разрешённый список, разрез не предлагает того, чего у него нет.
    const hasOption = (select: HTMLSelectElement, value: string): boolean =>
      [...select.options].some((option) => option.value === value);
    const groupParam = fromUrl(urlKey("g"));
    const sortParam = fromUrl(urlKey("s"));
    const filterParam = fromUrl(urlKey("f"));
    const viewParam = fromUrl(urlKey("v"));
    if (hasOption(groupSelect, groupParam)) groupSelect.value = groupParam;
    if (hasOption(sortSelect, sortParam)) sortSelect.value = sortParam;
    const normalizedView = normalizeVacancyView(viewParam);
    if (normalizedView) view = normalizedView;

    // Первый render приводит серверную разметку к состоянию из адреса: без
    // параметров он переставляет те же узлы в тот же порядок.
    render();
    if (filterParam) {
      input.value = filterParam;
      applyFilter();
    }
    if (groupParam || sortParam || filterParam || viewParam) syncUrl();

    groupSelect.addEventListener("change", () => {
      render();
      syncUrl();
    });
    sortSelect.addEventListener("change", () => {
      render();
      syncUrl();
    });
    for (const button of viewButtons) {
      button.addEventListener("click", () => {
        const next = button.dataset.view;
        if (!next || !isVacancyView(next) || next === view) return;
        view = next;
        render();
        syncUrl();
      });
    }
    // Делегирование на доске: вкладки создаются заново при каждой перекладке,
    // а обработчики остаются одни и не теряются вместе с узлами.
    board.addEventListener("click", (event) => {
      const tab = (event.target as HTMLElement).closest<HTMLElement>("[data-group-tab]");
      if (tab) activateGroupTab(tab.dataset.groupTab ?? "");
    });

    board.addEventListener("keydown", (event) => {
      const tab = (event.target as HTMLElement).closest<HTMLElement>("[data-group-tab]");
      if (!tab) return;
      const keys = [...tabByKey.entries()]
        .filter(([, button]) => !button.hidden)
        .map(([key]) => key);
      const at = keys.indexOf(tab.dataset.groupTab ?? "");
      if (at < 0) return;
      let next = -1;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (at + 1) % keys.length;
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp")
        next = (at - 1 + keys.length) % keys.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = keys.length - 1;
      if (next < 0) return;
      event.preventDefault();
      const key = keys[next];
      activateGroupTab(key);
      tabByKey.get(key)?.focus();
    });

    input.addEventListener("input", () => {
      applyFilter();
      syncUrl();
    });
    // Safari очищает `type="search"` крестиком событием `search`, не `input`.
    input.addEventListener("search", () => {
      applyFilter();
      syncUrl();
    });
  }
}
