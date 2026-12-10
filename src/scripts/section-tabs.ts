/**
 * Вкладки разделов — общий паттерн `/eda/` и `/changes/`.
 *
 * Правила, которые здесь важнее кода:
 *
 * 1. **Разметка — рабочая страница без JS, а не заглушка.** В HTML лежат
 *    якорные ссылки и все панели; страница читается сверху вниз, пока модуль
 *    не выполнился. Только здесь список превращается в ARIA-вкладки, а
 *    неактивные панели прячутся через `hidden`.
 * 2. **Хеш — единственный источник состояния.** `#geo` открывает «Географию»,
 *    мусорный хеш откатывается к первой вкладке. Переключение пишется через
 *    `replaceState`: `href="#geo"` без `preventDefault` перезагрузил бы
 *    страницу и потерял позицию.
 * 3. **Модуль не знает ни одного id раздела.** Группа — это `[data-tabs]`,
 *    внутри неё `[data-tablist]`, ссылки `[data-tab]`, панели
 *    `[data-tab-panel]` и спутники вкладки `[data-tab-extra]` (фильтры в
 *    левой колонке). Разметку и стили даёт
 *    `src/components/SectionTabs.astro`, поэтому вторая страница подключает
 *    файл без изменений.
 */

const WIDE = "(min-width: 861px)";

const groups = [...document.querySelectorAll<HTMLElement>("[data-tabs]")];

groups.forEach((group, groupIndex) => {
  const tablist = group.querySelector<HTMLElement>("[data-tablist]");
  const tabs = [...group.querySelectorAll<HTMLAnchorElement>("[data-tab]")];
  const panels = [...group.querySelectorAll<HTMLElement>("[data-tab-panel]")];
  // Спутники вкладки в левой колонке (фильтры графа): не панели, поэтому в
  // счётчик `panels` не входят, но переключаются вместе с разделом.
  const extras = [...group.querySelectorAll<HTMLElement>("[data-tab-extra]")];
  if (!tablist || !tabs.length || panels.length !== tabs.length) return;

  const keyOf = (tab: HTMLAnchorElement) => tab.dataset.tab ?? "";

  // Номер группы в id: у панели id занят её якорем (`id="geo"`), а две группы
  // на одной странице не должны получить одинаковые `aria-controls`.
  const tabId = (key: string) => `tab-${groupIndex}-${key}`;

  tablist.setAttribute("role", "tablist");

  // Меню вертикальное на широком экране и горизонтальное на узком —
  // `aria-orientation` должен это повторять, иначе скринридер обещает
  // стрелки вверх/вниз там, где их нет.
  const wide = window.matchMedia(WIDE);
  const syncOrientation = () =>
    tablist.setAttribute("aria-orientation", wide.matches ? "vertical" : "horizontal");
  syncOrientation();
  wide.addEventListener("change", syncOrientation);

  const activate = (id: string, focus = false) => {
    tabs.forEach((tab) => {
      const key = keyOf(tab);
      const active = key === id;
      tab.setAttribute("role", "tab");
      tab.id = tabId(key);
      tab.setAttribute("aria-selected", String(active));
      tab.setAttribute("aria-controls", key);
      tab.tabIndex = active ? 0 : -1;
      if (active && focus) tab.focus();
    });

    panels.forEach((panel) => {
      const key = panel.dataset.tabPanel ?? "";
      panel.hidden = key !== id;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tabId(key));
      // `tabindex` панели не ставим: внутри есть свои фокус-цели (кнопки
      // сортировки, ссылки), а фокусируемая панель получает фокус при переходе
      // по `#якорю` — и на весь экран рисуется оранжевая рамка вокруг раздела.
    });

    // Спутники раздела — фильтры в левой колонке: у «Рынка» свои оси, у
    // «Вакансий» свои, и висеть одновременно они не должны.
    extras.forEach((extra) => {
      extra.hidden = (extra.dataset.tabExtra ?? "") !== id;
    });
  };

  const fromHash = () => {
    const id = location.hash.replace(/^#/, "");
    return tabs.some((tab) => keyOf(tab) === id) ? id : keyOf(tabs[0]);
  };

  /**
   * `jump` — только для действия читателя (клик, стрелки), не для загрузки:
   * клик по разделу обязан поставить его начало под липкую шапку, даже если
   * страница ещё не прокручена. Отступ задаёт `scroll-margin-top` панели, а
   * `block: "start"` без `smooth` — это прыжок, а не анимация (смена вкладки
   * не должна ехать секунду; её и не видно, пока панель меняется).
   */
  const show = (id: string, focus = false, jump = false) => {
    activate(id, focus);
    if (!jump) return;
    const panel = panels.find((item) => item.dataset.tabPanel === id);
    panel?.scrollIntoView({ block: "start" });
  };

  activate(fromHash());

  // Хеш пишется поверх текущего адреса, а не вместо него: `?role=1` — это
  // фильтр `/eda/`, и клик по вкладке не должен его стирать из строки.
  const setHash = (id: string) =>
    history.replaceState(null, "", `${location.pathname}${location.search}#${id}`);

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", (event) => {
      event.preventDefault();
      show(keyOf(tab), true, true);
      setHash(keyOf(tab));
    });

    tab.addEventListener("keydown", (event) => {
      const step =
        event.key === "ArrowRight" || event.key === "ArrowDown"
          ? 1
          : event.key === "ArrowLeft" || event.key === "ArrowUp"
            ? -1
            : 0;
      let next = -1;
      if (step) next = (index + step + tabs.length) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      if (next < 0) return;

      event.preventDefault();
      show(keyOf(tabs[next]), true, true);
      setHash(keyOf(tabs[next]));
    });
  });

  // Хеш, указывающий на что-то другое (сноска, заголовок вне вкладок), не
  // должен молча перекидывать читателя на первую вкладку.
  window.addEventListener("hashchange", () => {
    const id = location.hash.replace(/^#/, "");
    if (tabs.some((tab) => keyOf(tab) === id)) activate(id);
  });
});
