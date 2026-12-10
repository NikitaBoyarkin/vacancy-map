/* tslint:disable */
/* eslint-disable */

/**
 * Подготовленный индекс снимка. Строка — `[title, company, city, [tags]]`
 * или `[title, company, city, [tags], [skills]]`; запись на входе одна, на
 * запрос — только текст и маска допустимых строк.
 */
export class SearchEngine {
    free(): void;
    [Symbol.dispose](): void;
    constructor(rows_json: string);
    /**
     * `{order: number[], tokens: string[], corrected?: string}` — JSON текстом.
     * `allowed` — маска допустимых строк (1 — можно, 0 — отфильтрована).
     */
    run(query: string, allowed?: Uint8Array | number[] | null): string;
    size(): number;
}

export function bestWordIn(token: string, words: string[], max?: number | null): number;

export function distanceWithin(a: string, b: string, max?: number | null): number;

export function foldDashes(value: string): string;

export function latinFold(value: string): string;

export function layoutToRu(value: string): string;

export function normalize(value: string): string;

export function prepare(item: string, fields: string): string;

/**
 * `prepare` over the binary wire.
 */
export function prepareWire(len: number): number;

export function rank(entries: string, query: string): string;

/**
 * `rank` over the binary wire.
 */
export function rankWire(len: number): number;

/**
 * The address of an argument buffer of `len` bytes.
 */
export function rustAnythingWireIn(len: number): number;

/**
 * This module's memory, where `index.cjs` reads and writes the wire buffers.
 */
export function rustAnythingWireMemory(): any;

/**
 * The address of the last result.
 */
export function rustAnythingWireOut(): number;

export function stemRu(word: string): string;

export function stemsOf(words: string[]): string[];

export function translitRu(value: string): string;

export function typoBudget(token: string): number;

export function wordsOf(text: string): string[];
