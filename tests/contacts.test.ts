/**
 * Контакты: ключ — компания, а не вакансия, и различие «не исследовали» vs
 * «исследовали, пусто» — это то, что видит читатель карточки. Тест держит три
 * утверждения: чужой контакт не прилипает, порядок типов стабилен, пустая
 * запись не превращается в «есть HR».
 */
import { describe, expect, test } from "bun:test";
import {
  checkedLabel,
  companiesWithContacts,
  companyContacts,
  hasContacts,
  sortContacts,
  type ContactsFile,
} from "../src/lib/contacts";

const file: ContactsFile = {
  generated: "2026-12-04",
  companies: {
    Ozon: {
      checked: "2026-12-04",
      notes: "карьерный канал найден",
      contacts: [
        { type: "careers", value: "https://job.ozon.ru", label: "Карьерный сайт", evidence: "https://job.ozon.ru" },
        { type: "telegram", value: "https://t.me/s/ozon", label: "Канал", evidence: "https://t.me/s/ozon" },
      ],
    },
    RedLab: { checked: "2026-12-04", notes: "публичного HR нет", contacts: [] },
  },
};

describe("contacts", () => {
  test("неисследованная компания отличается от пустой", () => {
    expect(companyContacts(file, "Ozon")?.contacts).toHaveLength(2);
    expect(companyContacts(file, "RedLab")).not.toBeNull();
    expect(companyContacts(file, "RedLab")?.contacts).toHaveLength(0);
    expect(companyContacts(file, "Ромашка")).toBeNull();
  });

  test("бейдж только у компаний с контактами", () => {
    expect([...companiesWithContacts(file)]).toEqual(["Ozon"]);
    expect(hasContacts(file, "RedLab")).toBe(false);
    expect(hasContacts(file, "Ozon")).toBe(true);
  });

  test("Telegram идёт первым, даже если лежит вторым в файле", () => {
    expect(sortContacts(file.companies.Ozon.contacts).map((c) => c.type)).toEqual([
      "telegram",
      "careers",
    ]);
  });

  test("дата проверки печатается по-русски, мусор — пустой строкой", () => {
    expect(checkedLabel("2026-12-04")).toBe("4 декабря 2026");
    expect(checkedLabel("")).toBe("");
  });
});
