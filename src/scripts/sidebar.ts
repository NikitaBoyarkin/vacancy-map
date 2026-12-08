/**
 * Левое меню: открыть, закрыть, не оставить ловушку.
 *
 * Панель лежит в разметке закрытой (`inert` + `visibility: hidden`), поэтому
 * без этого модуля она недоступна — и это правильное состояние: ссылки на
 * разделы всё равно есть в шапке в `<noscript>`, а страницы читаются без JS.
 *
 * Три вещи, которые модуль обязан держать:
 *
 * 1. **Один флаг — три поверхности.** Открытость живёт в
 *    `documentElement.dataset.sidebar`: по нему CSS двигает панель, показывает
 *    затемнение и запирает прокрутку. Отдельный класс на каждой из трёх вещей
 *    разъехался бы на первом же изменении.
 * 2. **Фокус возвращается туда, откуда пришёл.** Иначе закрытие меню с
 *    клавиатуры оставляет фокус в невидимой панели, и следующая Tab уводит
 *    в никуда.
 * 3. **Escape и Tab не выходят за панель.** Первый закрывает, второй ходит по
 *    кругу внутри: пункты меню — единственное, что видно поверх затемнения.
 */

const panel = document.getElementById("site-sidebar");
const toggle = document.getElementById("site-menu");
const closeButton = document.getElementById("site-sidebar-close");
const scrim = document.getElementById("site-sidebar-scrim");

if (panel instanceof HTMLElement && toggle instanceof HTMLButtonElement) {
  const focusable = () =>
    [...panel.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];

  // Куда встаёт фокус при открытии: текущий раздел, а если его в списке нет
  // (страница вакансии, `/vacancy/<id>/`) — первый. Кнопка закрытия идёт в
  // разметке первой, но вести клавиатуру в «закрыть» вместо «где я» — значит
  // заставлять пользователя искать свой раздел стрелками.
  const landing = () =>
    panel.querySelector<HTMLElement>(".side-nav a[aria-current='page']") ??
    panel.querySelector<HTMLElement>(".side-nav a");

  const isOpen = () => document.documentElement.dataset.sidebar === "open";

  const close = () => {
    if (!isOpen()) return;
    delete document.documentElement.dataset.sidebar;
    toggle.setAttribute("aria-expanded", "false");
    panel.inert = true;
    toggle.focus();
  };

  const open = () => {
    document.documentElement.dataset.sidebar = "open";
    toggle.setAttribute("aria-expanded", "true");
    panel.inert = false;
    // `focus()` спрашивает вычисленный стиль, а не атрибут на `<html>`:
    // без пересчёта панель в этот кадр ещё `visibility: hidden`, и фокус
    // молча остаётся на `<body>`. Чтение геометрии пересчитывает стиль здесь,
    // до фокуса, — иначе меню открыто, а клавиатура всё ещё в шапке.
    panel.getBoundingClientRect();
    landing()?.focus();
  };

  toggle.addEventListener("click", () => (isOpen() ? close() : open()));
  closeButton?.addEventListener("click", close);
  scrim?.addEventListener("click", close);

  document.addEventListener("keydown", (event) => {
    if (!isOpen()) return;

    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }

    if (event.key !== "Tab") return;

    // Кольцо фокуса: без него Tab уходит на ссылки страницы под затемнением,
    // которых не видно.
    const items = focusable();
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
}
