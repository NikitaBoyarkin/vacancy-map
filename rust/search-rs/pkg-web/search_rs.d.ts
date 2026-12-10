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

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_searchengine_free: (a: number, b: number) => void;
    readonly bestWordIn: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
    readonly distanceWithin: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
    readonly foldDashes: (a: number, b: number) => [number, number, number, number];
    readonly latinFold: (a: number, b: number) => [number, number, number, number];
    readonly layoutToRu: (a: number, b: number) => [number, number, number, number];
    readonly normalize: (a: number, b: number) => [number, number, number, number];
    readonly prepare: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly prepareWire: (a: number) => [number, number, number];
    readonly rank: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly rankWire: (a: number) => [number, number, number];
    readonly rustAnythingWireIn: (a: number) => number;
    readonly rustAnythingWireMemory: () => any;
    readonly rustAnythingWireOut: () => number;
    readonly searchengine_new: (a: number, b: number) => [number, number, number];
    readonly searchengine_run: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly searchengine_size: (a: number) => number;
    readonly stemRu: (a: number, b: number) => [number, number, number, number];
    readonly stemsOf: (a: number, b: number) => [number, number, number, number];
    readonly translitRu: (a: number, b: number) => [number, number, number, number];
    readonly typoBudget: (a: number, b: number) => [number, number, number];
    readonly wordsOf: (a: number, b: number) => [number, number, number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_alloc: () => number;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
