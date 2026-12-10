/**
 * Мини-граф блока «Похожие вакансии» на странице вакансии: сама вакансия в
 * центре, три хаба (роль, город, компания) и соседи из `related.ts`.
 *
 * Зачем отдельный построитель, а не `buildMiniGraph` из `mini-graph.ts`: тот
 * **сам выбирает** соседей из снимка (город+роль → роль → компания) и рисует
 * кадр 320×172 под плавающую панель карты. Здесь соседи уже выбраны индексом
 * `buildRelated`, и граф обязан показать ровно их, с той же причиной связи,
 * иначе граф и список разойдутся на первой правке. Кадр тоже другой: страница
 * отдаёт графику всю ширину панели, а не 380 px карточки.
 *
 * Причин связи четыре, хаба три. `city-role` висит на хабе города (это пара
 * «город и роль», и город — тот признак, который виден на карте), а
 * `role-experience` и `role` — на хабе роли. Опыт отдельным хабом не заводим
 * (`design-plans/2026-12-09-detail-mini-graph.md`, решение 2): он дублирует
 * фильтр, а не объясняет связь.
 *
 * Раскладка чистая: ни DOM, ни `astro:content`. Детерминизм, отсутствие
 * дублей и попадание всех узлов в кадр проверяет `tests/related-graph.test.ts`,
 * а не глаза в браузере.
 */
import type { Lang } from "../i18n/lang";
import type { RelatedItem, RelatedReason } from "./related";
import { detail } from "../i18n/dict/detail";
import { units } from "../i18n/dict/units";
import { binder, plural } from "../i18n/t";
import { shortLabel } from "./mini-graph";

/** Хаб графа: к какому разрезу рынка привязан сосед. */
export type RelatedHub = "role" | "city" | "company";

/**
 * Причина связи → хаб, на котором она висит. Один словарь на оба носителя
 * карточки: по нему красится ребро в SVG и точка на плитке соседа, поэтому
 * цвет плитки и её место в графе не могут разойтись.
 */
export const REASON_HUB: Record<RelatedReason, RelatedHub> = {
  company: "company",
  "city-role": "city",
  "role-experience": "role",
  role: "role",
};

/** Сосед, каким его видит граф: `related.ts` уже выбрал пары и причину. */
export type RelatedPeer = RelatedItem;

export interface RelatedGraphNode {
  /** Уникальный ключ узла: `center`, `role|city|company`, `v:<id>`. */
  readonly key: string;
  readonly kind: "vacancy" | RelatedHub;
  /** Подпись хаба; у центра и соседей пустая — их подписывают плитки. */
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** Куда ведёт узел-сосед; `null` — у центра и хабов своего адреса нет. */
  readonly peer: RelatedPeer | null;
  /** Хаб, на котором висит сосед; `null` — центр. */
  readonly hub: RelatedHub | null;
  /** Направление от центра в радианах: по нему ставится подпись хаба. */
  readonly angle: number;
}

export interface RelatedGraphLink {
  readonly from: string;
  readonly to: string;
  readonly hub: RelatedHub;
}

export interface RelatedGraph {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly RelatedGraphNode[];
  readonly links: readonly RelatedGraphLink[];
  /** Текст для `aria-describedby`: что именно нарисовано. */
  readonly summary: string;
  /** Сколько соседей попало в граф (0 — вокруг только хабы). */
  readonly peers: number;
}

/* Кадр широкий и низкий, как у панели карты: страница вакансии отдаёт графу
   всю ширину панели, но текста в графике мало — высотный кадр оставил бы под
   ним пустую зону. 480×300 при ширине панели ~700 px масштабируется до ~1.45,
   а на телефоне — до 0.73: подписи хабов остаются читаемыми на обоих. */
export const RELATED_WIDTH = 480;
export const RELATED_HEIGHT = 300;

const CX = RELATED_WIDTH / 2;
const CY = RELATED_HEIGHT / 2;
const R_HUB = 68;
const R_LEAF = 118;
const R_CENTER = 11;
const R_HUB_NODE = 9;
const R_LEAF_NODE = 6.5;

/** Роль сверху, город справа-снизу, компания слева-снизу — как на карте. */
const HUB_ANGLE: Record<RelatedHub, number> = {
  role: -Math.PI / 2,
  city: Math.PI / 6,
  company: (5 * Math.PI) / 6,
};

/** Порядок обхода хабов: роль, город, компания — как на карте. */
/**
 * Веер соседей вокруг хаба: пары по сторонам от его луча, но **не на самом
 * луче**. Первый сосед, вставший на луч, обрезал подпись хаба ровно там, где
 * она стоит («роль: данные» оказывалась между двумя точками). Потолок
 * `RELATED_LIMIT` — шесть соседей, поэтому шесть смещений.
 */
const FAN = [-0.3, 0.3, -0.62, 0.62, -0.95, 0.95, -1.28];

export interface BuildRelatedGraphInput {
  /** Данные страницы: вакансия, вокруг которой строится граф. */
  readonly seed: { id: number | string; name: string; company: string };
  readonly related: readonly RelatedPeer[];
  readonly roleName: string;
  readonly cityName: string;
  readonly lang?: Lang;
}

export function buildRelatedGraph(input: BuildRelatedGraphInput): RelatedGraph {
  const { seed, related, roleName, cityName } = input;
  const lang: Lang = input.lang ?? "ru";
  const t = binder(lang, detail);

  const hubs: { hub: RelatedHub; label: string }[] = [
    {
      hub: "role",
      label: t("graph.hub.role", { name: shortLabel(roleName || t("graph.hub.none"), 16) }),
    },
    {
      hub: "city",
      label: t("graph.hub.city", { name: shortLabel(cityName || t("graph.hub.none"), 16) }),
    },
    {
      hub: "company",
      label: t("graph.hub.company", {
        name: shortLabel(seed.company.trim() || t("graph.hub.none"), 16),
      }),
    },
  ];

  const nodes: RelatedGraphNode[] = [
    {
      key: "center",
      kind: "vacancy",
      label: "",
      x: CX,
      y: CY,
      r: R_CENTER,
      peer: null,
      hub: null,
      angle: 0,
    },
  ];
  const links: RelatedGraphLink[] = [];

  for (const hub of hubs) {
    const angle = HUB_ANGLE[hub.hub];
    nodes.push({
      key: hub.hub,
      kind: hub.hub,
      label: hub.label,
      x: round(CX + Math.cos(angle) * R_HUB),
      y: round(CY + Math.sin(angle) * R_HUB),
      r: R_HUB_NODE,
      peer: null,
      hub: null,
      angle,
    });
    links.push({ from: "center", to: hub.hub, hub: hub.hub });
  }

  // Соседи раскладываются в том порядке, в каком пришли из индекса (сильная
  // причина первой), но веер считается внутри своего хаба: иначе второй сосед
  // роли уезжал бы на третью позицию веера из-за двух соседей компании.
  const perHub = new Map<RelatedHub, number>();
  for (const peer of related) {
    const hub = REASON_HUB[peer.reason];
    const index = perHub.get(hub) ?? 0;
    perHub.set(hub, index + 1);
    const angle = HUB_ANGLE[hub] + (FAN[index] ?? FAN[FAN.length - 1]);
    const key = `v:${peer.id}`;
    nodes.push({
      key,
      kind: "vacancy",
      label: shortLabel(peer.title, 22),
      x: round(CX + Math.cos(angle) * R_LEAF),
      y: round(CY + Math.sin(angle) * R_LEAF),
      r: R_LEAF_NODE,
      peer,
      hub,
      angle,
    });
    links.push({ from: hub, to: key, hub });
  }

  const reasonWord: Record<RelatedReason, string> = {
    company: t("reason.company"),
    "city-role": t("reason.cityRole"),
    "role-experience": t("reason.roleExperience"),
    role: t("reason.role"),
  };
  const reasons = [...new Set(related.map((peer) => reasonWord[peer.reason]))];

  const summary =
    t("graph.summary", {
      name: seed.name,
      role: roleName || t("graph.hub.none"),
      city: cityName || t("graph.hub.none"),
      company: seed.company.trim() || t("graph.hub.none"),
      count: related.length,
      unit: plural(lang, related.length, units, "unit.vacancies"),
    }) +
    " " +
    (related.length > 0 ? t("graph.summary.reasons", { reasons: reasons.join(", ") }) : t("graph.summary.alone"));

  return {
    width: RELATED_WIDTH,
    height: RELATED_HEIGHT,
    nodes,
    links,
    summary,
    peers: related.length,
  };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
