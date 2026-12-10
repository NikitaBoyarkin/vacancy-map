/**
 * Форматы, которые зависят от языка: дата снимка, деньги, числа.
 *
 * Все три собирались руками и раньше жили в `src/lib/site.ts` с русскими
 * месяцами и пробелом-разделителем тысяч. Английская страница с «212 000 ₽»
 * читается как незаконченный перевод, поэтому формат — часть перевода, а не
 * форматирования одного числа.
 *
 * `import.meta.env` и `node:fs` здесь не используются: модуль попадает и в
 * клиентские скрипты.
 */

import type { Lang } from "./lang";

const RU_MONTHS = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

const EN_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * `2026-11-29` → `29 ноября 2026` / `29 November 2026`.
 *
 * Руками, а не `Intl`: `Intl` в Node меняется между версиями ICU, и подпись
 * снимка разъезжалась бы со сборкой. Формат один и тот же на сервере и в
 * браузере.
 */
export function fmtDate(lang: Lang, iso: string): string {
  const [year, month, day] = iso.split("-");
  const months = lang === "en" ? EN_MONTHS : RU_MONTHS;
  return `${Number(day)} ${months[Number(month) - 1]} ${year}`;
}

const RU_NUMBER = new Intl.NumberFormat("ru-RU");
const EN_NUMBER = new Intl.NumberFormat("en-US");

/** 212000 → `212 000` / `212,000`. */
export function fmtNumber(lang: Lang, value: number): string {
  return (lang === "en" ? EN_NUMBER : RU_NUMBER).format(Math.round(value));
}

/**
 * Вилка в рублях. Валюта стоит перед числом в английском и после — в русском:
 * `₽212,000` против `212 000 ₽`. Пустое значение — тире, а не ноль.
 */
export function fmtMoney(lang: Lang, value: number | null | undefined): string {
  if (value == null) return "—";
  return lang === "en" ? `₽${EN_NUMBER.format(Math.round(value))}` : `${RU_NUMBER.format(Math.round(value))}\u00a0₽`;
}

/**
 * Валюта объявления, если она не рубль: 1695 EUR не должно печататься как ₽.
 * `currency` — ISO-код из снимка (`RUR`, `EUR`, `USD`).
 */
export function fmtCurrency(
  lang: Lang,
  value: number | null | undefined,
  currency: string | null | undefined,
): string {
  if (value == null) return "—";
  const code = currency && currency !== "RUR" ? currency : null;
  if (!code) return fmtMoney(lang, value);
  return lang === "en"
    ? `${code} ${EN_NUMBER.format(Math.round(value))}`
    : `${RU_NUMBER.format(Math.round(value))}\u00a0${code}`;
}
