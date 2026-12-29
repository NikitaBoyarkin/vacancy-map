/**
 * Доска работодателей `/company/`: та же механика, что у доски вакансий
 * (`vacancy-board.ts`) — группировка, сортировка, поиск, три вида и вкладки
 * групп.
 *
 * Кнопка-ссылка — источник данных: сервер отдаёт колонки с `.company-card` и
 * `data-*`, скрипт переставляет уже отрендеренные узлы, поэтому ссылки и
 * подписи не пересобираются. Без JS страница остаётся доской колонок; с JS
 * группы собираются во вкладки, а вид (таблица / кнопки / список) — это
 * раскладка тех же ссылок, а не третий набор данных.
 */

import {
  DEFAULT_COMPANY_VIEW,
  boardCountLabel,
  companyBoard,
  companyIndustryLabel,
  companySearchIndex,
  companyTableColumns,
  isCompanyGroup,
  isCompanySort,
  isCompanyView,
  normalizeCompanyView,
  vacanciesWord,
  type CompanyEntry,
  type CompanyGroupKey,
  type CompanySortKey,
  type CompanyViewKey,
} from "../lib/company-board";
import { rank } from "../lib/search";
import { company as companyDict } from "../i18n/dict/company";
import { fmtMoney } from "../i18n/format";
import { isLang, type Lang } from "../i18n/lang";
import { binder } from "../i18n/t";

export function initCompanyBoard(): void {
  // Выбор работодателя — навигация, а не фильтр: значение опции уже адрес.
  const picker = document.querySelector<HTMLSelectElement>("#company-pick");
  picker?.addEventListener("change", () => {
    if (picker.value) location.href = picker.value;
  });

  const board = document.querySelector<HTMLElement>("#company-board");
  const groupSelect = document.querySelector<HTMLSelectElement>("#company-group");
  const sortSelect = document.querySelector<HTMLSelectElement>("#company-sort");
  const input = document.querySelector<HTMLInputElement>("#company-filter");
  const count = document.querySelector<HTMLElement>("#company-count");
  const empty = document.querySelector<HTMLElement>("#company-empty");
  const viewButtons = [
    ...document.querySelectorAll<HTMLButtonElement>("#company-view .view-btn"),
  ];

  if (board && groupSelect && sortSelect && input && count && empty) {
    const lang: Lang = isLang(board.dataset.lang)
      ? board.dataset.lang
      : isLang(document.documentElement.lang)
        ? document.documentElement.lang
        : "ru";
    const t = binder(lang, companyDict);

    let view: CompanyViewKey = DEFAULT_COMPANY_VIEW;
    let groupTab: string | null = null;
    const tabByKey = new Map<string, HTMLElement>();

    const cards = [...board.querySelectorAll<HTMLElement>(".company-card")];
    const total = cards.length;

    // Серверные значения — то, что отдал HTML: сброс параметра адреса должен
    // возвращать серверный вид, а не первый пункт списка.
    const serverDefaultGroup = groupSelect.value;
    const serverDefaultSort = sortSelect.value;

    const byEntry = new Map<CompanyEntry, HTMLElement>();
    const entries = cards.map((card) => {
      const entry: CompanyEntry = {
        slug: card.dataset.slug ?? "",
        company: card.dataset.company ?? "",
        n: Number(card.dataset.n ?? 0),
        median: card.dataset.median ? Number(card.dataset.median) : null,
        withSalary: Number(card.dataset.salary ?? 0),
        share: 0,
        industry: (card.dataset.industry ?? "other") as CompanyEntry["industry"],
      };
      byEntry.set(entry, card);
      return entry;
    });
    const entryOfCard = new Map(cards.map((card, i) => [card, entries[i]]));

    // Индекс собирается один раз: `prepare` стеммит название работодателя —
    // на каждый keystroke это ни к чему.
    const index = companySearchIndex(entries);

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

    // Группировка «без группировки» даёт одну колонку без подписи: вкладке
    // нужно имя, иначе она читалась бы пустой кнопкой.
    const groupLabel = (label: string) => label || t("tabs.all");

    const createGroupTabs = (buckets: ReturnType<typeof companyBoard>) => {
      const tablist = document.createElement("div");
      tablist.className = "board-group-tabs";
      tablist.setAttribute("role", "tablist");
      tablist.setAttribute("aria-label", t("groups.tabs.label"));
      tabByKey.clear();
      buckets.forEach((bucket, index) => {
        const tab = document.createElement("button");
        tab.type = "button";
        tab.className = "board-group-tab";
        tab.id = `cg-tab-${index}`;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-controls", `cg-panel-${index}`);
        tab.dataset.groupTab = bucket.key;
        const label = document.createElement("span");
        label.textContent = groupLabel(bucket.label);
        const tabCount = document.createElement("span");
        tabCount.className = "board-col-count";
        tabCount.textContent = boardCountLabel(lang, bucket.companies, bucket.vacancies);
        tab.append(label, tabCount);
        tablist.append(tab);
        tabByKey.set(bucket.key, tab);
      });
      return tablist;
    };

    const applyFilter = () => {
      // Ранкер карты, а не подстрока: «тинькофф» находит «Т-Банк», «альфабанк»
      // — «Альфа-Банк», а опечатка не обнуляет доску.
      const matched = new Set<CompanyEntry>(rank(index, input.value).items);
      let visible = 0;
      for (const card of cards) {
        const entry = entryOfCard.get(card);
        const show = entry !== undefined && matched.has(entry);
        card.hidden = !show;
        const row = card.closest("tr, li");
        if (row) (row as HTMLElement).hidden = !show;
        if (show) visible += 1;
      }

      // Группа — общий `[data-key]` во всех трёх раскладках: панель карточек,
      // списка или таблицы. Счётчик группы и её вкладки считают одни и те же
      // видимые карточки, поэтому после поиска не расходятся.
      for (const group of board.querySelectorAll<HTMLElement>("[data-key]")) {
        const shown = [...group.querySelectorAll<HTMLElement>(".company-card")].filter(
          (card) => !card.hidden,
        );
        const vacancies = shown.reduce((sum, card) => sum + Number(card.dataset.n ?? 0), 0);
        const isTabPanel = group.dataset.groupPanel !== undefined;
        group.hidden =
          shown.length === 0 || (isTabPanel && group.dataset.groupPanel !== groupTab);
        const label = group.querySelector<HTMLElement>(".board-col-count");
        if (label) label.textContent = boardCountLabel(lang, shown.length, vacancies);
        const tab = tabByKey.get(group.dataset.key ?? "");
        if (tab) {
          tab.hidden = shown.length === 0;
          const tabCount = tab.querySelector<HTMLElement>(".board-col-count");
          if (tabCount) tabCount.textContent = boardCountLabel(lang, shown.length, vacancies);
        }
      }

      // Поиск мог опустошить открытую группу: тогда открываем первую непустую.
      if (groupTab && tabByKey.get(groupTab)?.hidden) {
        const first = [...tabByKey.values()].find((tab) => !tab.hidden);
        if (first) activateGroupTab(first.dataset.groupTab ?? "");
      }

      count.textContent = t("index.count", { shown: visible, total });
      empty.hidden = visible !== 0;
    };

    const addBadge = (badges: HTMLElement, text: string, kind?: string) => {
      const badge = document.createElement("span");
      badge.className = kind
        ? `vacancy-list-badge vacancy-list-badge--${kind}`
        : "vacancy-list-badge";
      badge.textContent = text;
      badges.append(badge);
    };

    /**
     * Три раскладки одного набора узлов: ссылка не клонируется и не
     * пересобирается, она переезжает в нужную обёртку. Поэтому ссылки, числа и
     * подписи остаются серверными, а вид можно вернуть кнопкой без перезагрузки.
     */
    const render = () => {
      const group = groupSelect.value as CompanyGroupKey;
      const sort = sortSelect.value as CompanySortKey;
      const buckets = companyBoard(entries, group, sort, lang);
      const fragment = document.createDocumentFragment();
      tabByKey.clear();

      if (view === "table") {
        const wrapper = document.createElement("div");
        wrapper.className = "vacancy-table-view";
        wrapper.append(createGroupTabs(buckets));

        buckets.forEach((bucket, index) => {
          const panel = document.createElement("div");
          panel.className = "board-group-panel";
          panel.id = `cg-panel-${index}`;
          panel.setAttribute("role", "tabpanel");
          panel.setAttribute("aria-labelledby", `cg-tab-${index}`);
          panel.dataset.groupPanel = bucket.key;
          panel.dataset.key = bucket.key;

          const wrap = document.createElement("div");
          wrap.className = "vacancy-table-wrap";
          const table = document.createElement("table");
          table.className = "vacancy-table company-table";

          const thead = document.createElement("thead");
          const headRow = document.createElement("tr");
          for (const column of companyTableColumns(lang)) {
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
            row.dataset.id = entry.slug;
            const companyCell = document.createElement("td");
            companyCell.className = "company-table-title";
            companyCell.append(card);
            const vacanciesCell = document.createElement("td");
            vacanciesCell.textContent = String(entry.n);
            const medianCell = document.createElement("td");
            medianCell.textContent =
              entry.median != null ? fmtMoney(lang, entry.median) : t("index.card.noMedian");
            const coverageCell = document.createElement("td");
            coverageCell.textContent = t("table.coverage", {
              withSalary: entry.withSalary,
              n: entry.n,
            });
            const industryCell = document.createElement("td");
            industryCell.textContent = companyIndustryLabel(lang, entry.industry);
            row.append(companyCell, vacanciesCell, medianCell, coverageCell, industryCell);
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
          section.id = `cg-panel-${index}`;
          section.setAttribute("role", "tabpanel");
          section.setAttribute("aria-labelledby", `cg-tab-${index}`);
          const list = document.createElement("ul");
          list.className = "vacancy-list";
          for (const entry of bucket.items) {
            const card = byEntry.get(entry);
            if (!card) continue;
            const li = document.createElement("li");
            li.append(card);
            const badges = document.createElement("span");
            badges.className = "vacancy-list-badges";
            addBadge(badges, `${entry.n} ${vacanciesWord(lang, entry.n)}`);
            addBadge(
              badges,
              entry.median != null ? fmtMoney(lang, entry.median) : t("index.card.noMedian"),
              entry.median != null ? "salary" : "salary is-missing",
            );
            addBadge(
              badges,
              t("table.coverage", { withSalary: entry.withSalary, n: entry.n }),
            );
            addBadge(badges, companyIndustryLabel(lang, entry.industry));
            li.append(badges);
            list.append(li);
          }
          section.append(list);
          wrapper.append(section);
        });
        fragment.append(wrapper);
      } else {
        const wrapper = document.createElement("div");
        wrapper.className = "vacancy-buttons-view";
        wrapper.append(createGroupTabs(buckets));

        buckets.forEach((bucket, index) => {
          const panel = document.createElement("section");
          panel.className = "vacancy-button-stack company-button-stack";
          panel.dataset.key = bucket.key;
          panel.dataset.groupPanel = bucket.key;
          panel.id = `cg-panel-${index}`;
          panel.setAttribute("role", "tabpanel");
          panel.setAttribute("aria-labelledby", `cg-tab-${index}`);
          for (const entry of bucket.items) {
            const card = byEntry.get(entry);
            if (card) panel.append(card);
          }
          wrapper.append(panel);
        });
        fragment.append(wrapper);
      }

      board.replaceChildren(fragment);
      const keys = [...tabByKey.keys()];
      activateGroupTab(
        groupTab && keys.includes(groupTab) ? groupTab : (keys[0] ?? ""),
      );
      syncView();
      applyFilter();
    };

    // Срез живёт в адресе: ссылкой передаются группировка, сортировка, поиск и
    // вид. Дефолт в URL не пишется, иначе каждая ссылка на `/company/` обрастает
    // `?g=size&s=…`.
    const syncUrl = () => {
      const url = new URL(location.href);
      const group = groupSelect.value;
      const sort = sortSelect.value;
      if (group === serverDefaultGroup) url.searchParams.delete("g");
      else url.searchParams.set("g", group);
      if (sort === serverDefaultSort) url.searchParams.delete("s");
      else url.searchParams.set("s", sort);
      const filter = input.value.trim();
      if (!filter) url.searchParams.delete("f");
      else url.searchParams.set("f", filter);
      if (view === DEFAULT_COMPANY_VIEW) url.searchParams.delete("v");
      else url.searchParams.set("v", view);
      history.replaceState(null, "", url);
    };

    const fromUrl = (name: string) => new URLSearchParams(location.search).get(name) ?? "";
    const groupParam = fromUrl("g");
    const sortParam = fromUrl("s");
    const filterParam = fromUrl("f");
    const viewParam = fromUrl("v");
    if (isCompanyGroup(groupParam)) groupSelect.value = groupParam;
    if (isCompanySort(sortParam)) sortSelect.value = sortParam;
    const normalizedView = normalizeCompanyView(viewParam);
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
        if (!next || !isCompanyView(next) || next === view) return;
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
