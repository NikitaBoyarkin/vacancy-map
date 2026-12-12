/**
 * Контакты работодателей: `src/data/contacts.json` собирает `scripts/build_contacts.py`
 * из research-дампов `data/contacts/raw/*.json`.
 *
 * Ключ — точное имя компании из снимка, а не вакансия: у Ozon 33 вакансии и
 * один HR-канал, дублировать его в 33 карточках незачем. Отсюда правило:
 * вакансия без записи компании наследует пустоту, а не соседнюю компанию.
 *
 * Запись без `evidence` в файл не попадает — это проверяет сборщик, а не
 * читатель. Здесь только чистое чтение, поэтому функциям хватает юнит-теста.
 */

export type ContactType = "telegram" | "linkedin" | "careers" | "email" | "other";

export interface Contact {
  type: ContactType;
  value: string;
  label: string;
  evidence: string;
}

export interface CompanyContacts {
  checked: string;
  notes: string;
  contacts: Contact[];
}

export interface ContactsFile {
  generated: string;
  companies: Record<string, CompanyContacts>;
}

export const CONTACT_LABEL: Record<ContactType, string> = {
  telegram: "Telegram",
  linkedin: "LinkedIn",
  careers: "Карьерный сайт",
  email: "Почта",
  other: "Другое",
};

/** Порядок показа: сначала то, куда пишут сразу, потом справочное. */
export const TYPE_ORDER: ContactType[] = ["telegram", "linkedin", "email", "careers", "other"];

/** `null` — компанию не исследовали; пустой массив — исследовали и не нашли. */
export function companyContacts(file: ContactsFile, company: string): CompanyContacts | null {
  return file.companies[company] ?? null;
}

/**
 * Адрес для `href`. Почта в дампе лежит голым адресом (`hr@ivi.ru`), и
 * `href` без схемы — относительный путь: ссылка ведёт на `/vacancy/<id>/hr@ivi.ru`
 * и отдаёт 404. Всё, что не почта, обязано быть `http(s)`: значение приходит
 * из research-дампов, а не из нашего кода.
 */
export function contactHref(contact: Contact): string {
  const value = contact.value.trim();
  if (contact.type === "email") {
    return /^mailto:/i.test(value) ? value : `mailto:${value}`;
  }
  return /^https?:\/\//i.test(value) ? value : "#";
}

export function sortContacts(list: Contact[]): Contact[] {
  return [...list].sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));
}

export function hasContacts(file: ContactsFile, company: string): boolean {
  return (file.companies[company]?.contacts.length ?? 0) > 0;
}

/** Компании, у которых есть хоть один контакт: бейдж в карточке карты. */
export function companiesWithContacts(file: ContactsFile): Set<string> {
  return new Set(
    Object.entries(file.companies)
      .filter(([, value]) => value.contacts.length > 0)
      .map(([company]) => company),
  );
}

/** «4 декабря 2026» из `2026-12-04`; пусто, если дата не записана. */
export function checkedLabel(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return "";
  const months = [
    "января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря",
  ];
  return `${Number(match[3])} ${months[Number(match[2]) - 1]} ${match[1]}`;
}
