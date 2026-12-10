//! JS bindings for `src/lib/search.ts`: generated from the signatures in `port.rs` by rust-anything.
//! Regenerate with `rust-anything refresh` after changing them.

use wasm_bindgen::prelude::*;

pub mod js;
pub mod port;
pub mod wire;

#[allow(unused_imports)]
use serde_json::Value;
pub mod utf16;

/// `normalize`.
fn normalize_inner(value: String) -> Result<String, String> {
    let out = port::normalize(value)?;
    Ok(out)
}

#[wasm_bindgen(js_name = "normalize")]
pub fn normalize(value: String) -> Result<String, JsError> {
    normalize_inner(value).map_err(|e| JsError::new(&e))
}

/// `foldDashes`.
fn fold_dashes_inner(value: String) -> Result<String, String> {
    let out = port::fold_dashes(value)?;
    Ok(out)
}

#[wasm_bindgen(js_name = "foldDashes")]
pub fn fold_dashes(value: String) -> Result<String, JsError> {
    fold_dashes_inner(value).map_err(|e| JsError::new(&e))
}

/// `wordsOf`.
fn words_of_inner(text: String) -> Result<Vec<String>, String> {
    let out = port::words_of(text)?;
    Ok(out)
}

#[wasm_bindgen(js_name = "wordsOf")]
pub fn words_of(text: String) -> Result<Vec<String>, JsError> {
    words_of_inner(text).map_err(|e| JsError::new(&e))
}

/// `translitRu`.
fn translit_ru_inner(value: String) -> Result<String, String> {
    let out = port::translit_ru(value)?;
    Ok(out)
}

#[wasm_bindgen(js_name = "translitRu")]
pub fn translit_ru(value: String) -> Result<String, JsError> {
    translit_ru_inner(value).map_err(|e| JsError::new(&e))
}

/// `latinFold`.
fn latin_fold_inner(value: String) -> Result<String, String> {
    let out = port::latin_fold(value)?;
    Ok(out)
}

#[wasm_bindgen(js_name = "latinFold")]
pub fn latin_fold(value: String) -> Result<String, JsError> {
    latin_fold_inner(value).map_err(|e| JsError::new(&e))
}

/// `layoutToRu`.
fn layout_to_ru_inner(value: String) -> Result<String, String> {
    let out = port::layout_to_ru(value)?;
    Ok(out)
}

#[wasm_bindgen(js_name = "layoutToRu")]
pub fn layout_to_ru(value: String) -> Result<String, JsError> {
    layout_to_ru_inner(value).map_err(|e| JsError::new(&e))
}

/// `stemRu`.
fn stem_ru_inner(word: String) -> Result<String, String> {
    let out = port::stem_ru(word)?;
    Ok(out)
}

#[wasm_bindgen(js_name = "stemRu")]
pub fn stem_ru(word: String) -> Result<String, JsError> {
    stem_ru_inner(word).map_err(|e| JsError::new(&e))
}

/// `stemsOf`.
fn stems_of_inner(words: Vec<String>) -> Result<Vec<String>, String> {
    let out = port::stems_of(words)?;
    Ok(out)
}

#[wasm_bindgen(js_name = "stemsOf")]
pub fn stems_of(words: Vec<String>) -> Result<Vec<String>, JsError> {
    stems_of_inner(words).map_err(|e| JsError::new(&e))
}

/// `distanceWithin`.
fn distance_within_inner(a: String, b: String, max: Option<f64>) -> Result<f64, String> {
    let out = port::distance_within(a, b, max)?;
    Ok(out)
}

#[wasm_bindgen(js_name = "distanceWithin")]
pub fn distance_within(a: String, b: String, max: Option<f64>) -> Result<f64, JsError> {
    distance_within_inner(a, b, max).map_err(|e| JsError::new(&e))
}

/// `typoBudget`.
fn typo_budget_inner(token: String) -> Result<f64, String> {
    let out = port::typo_budget(token)?;
    Ok(out)
}

#[wasm_bindgen(js_name = "typoBudget")]
pub fn typo_budget(token: String) -> Result<f64, JsError> {
    typo_budget_inner(token).map_err(|e| JsError::new(&e))
}

/// `bestWordIn`.
fn best_word_in_inner(token: String, words: Vec<String>, max: Option<f64>) -> Result<f64, String> {
    let out = port::best_word_in(token, words, max)?;
    Ok(out)
}

#[wasm_bindgen(js_name = "bestWordIn")]
pub fn best_word_in(token: String, words: Vec<String>, max: Option<f64>) -> Result<f64, JsError> {
    best_word_in_inner(token, words, max).map_err(|e| JsError::new(&e))
}

/// `prepare`.
fn prepare_inner(item: String, fields: String) -> Result<String, String> {
    let item = crate::js::from_json(&item)?;
    let fields = crate::js::from_json(&fields)?;
    let out = port::prepare(item, fields)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "prepare")]
pub fn prepare(item: String, fields: String) -> Result<String, JsError> {
    prepare_inner(item, fields).map_err(|e| JsError::new(&e))
}

/// `rank`.
fn rank_inner(entries: String, query: String) -> Result<String, String> {
    let entries = crate::js::from_json(&entries)?;
    let out = port::rank(entries, query)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "rank")]
pub fn rank(entries: String, query: String) -> Result<String, JsError> {
    rank_inner(entries, query).map_err(|e| JsError::new(&e))
}

// ---- the binary wire ------------------------------------------------------------------------

thread_local! {
    static WIRE_IN: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
    static WIRE_OUT: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// This module's memory, where `index.cjs` reads and writes the wire buffers.
#[wasm_bindgen(js_name = "rustAnythingWireMemory")]
pub fn rust_anything_wire_memory() -> JsValue {
    wasm_bindgen::memory()
}

/// The address of an argument buffer of `len` bytes.
#[wasm_bindgen(js_name = "rustAnythingWireIn")]
pub fn rust_anything_wire_in(len: u32) -> u32 {
    WIRE_IN.with(|b| {
        let mut b = b.borrow_mut();
        b.resize(len as usize, 0);
        b.as_mut_ptr() as usize as u32
    })
}

/// The address of the last result.
#[wasm_bindgen(js_name = "rustAnythingWireOut")]
pub fn rust_anything_wire_out() -> u32 {
    WIRE_OUT.with(|b| b.borrow().as_ptr() as usize as u32)
}

/// Reads `len` argument bytes, runs `f`, and keeps its result for `rustAnythingWireOut`.
fn wire_io(len: u32, f: impl FnOnce(&mut wire::Reader, &mut wire::Writer) -> Result<(), String>) -> Result<u32, JsError> {
    let input = WIRE_IN.with(|b| std::mem::take(&mut *b.borrow_mut()));
    let mut w = wire::Writer::default();
    let result = f(&mut wire::Reader::new(&input[..(len as usize).min(input.len())]), &mut w);
    WIRE_IN.with(|b| *b.borrow_mut() = input);
    match result {
        // A result of another shape than the TS type: JS runs the call through JSON.
        Err(e) if e.starts_with(wire::MISMATCH) => return Ok(u32::MAX),
        other => other.map_err(|e| JsError::new(&e))?,
    }
    let n = w.0.len();
    WIRE_OUT.with(|b| *b.borrow_mut() = w.0);
    Ok(u32::try_from(n).unwrap_or(u32::MAX))
}

static S_PREPARE_0: wire::Schema = wire::Schema::Dyn;
static S_PREPARE_1: wire::Schema = wire::Schema::Dyn;
static S_PREPARE_OUT: wire::Schema = wire::Schema::Obj(&[("item", wire::Schema::Dyn), ("title", wire::Schema::Str16), ("titleWords", wire::Schema::List(&wire::Schema::Str16)), ("titleStems", wire::Schema::List(&wire::Schema::Str16)), ("company", wire::Schema::Str16), ("companyStems", wire::Schema::List(&wire::Schema::Str16)), ("city", wire::Schema::Str16), ("cityStems", wire::Schema::List(&wire::Schema::Str16)), ("aliases", wire::Schema::List(&wire::Schema::Str16)), ("aliasStems", wire::Schema::List(&wire::Schema::Str16)), ("tagWords", wire::Schema::List(&wire::Schema::Str16)), ("tagStems", wire::Schema::List(&wire::Schema::Str16)), ("tagText", wire::Schema::Str16), ("metaWords", wire::Schema::List(&wire::Schema::Str16)), ("translitTitle", wire::Schema::Str16), ("translitHay", wire::Schema::Str16)]);

/// `prepare` over the binary wire.
#[wasm_bindgen(js_name = "prepareWire")]
pub fn prepare_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let item: serde_json::Value = wire::read_value(r, &S_PREPARE_0)?;
        let fields: serde_json::Value = wire::read_value(r, &S_PREPARE_1)?;
        let out = &port::prepare(item, fields)?;
        wire::write_value(w, out, &S_PREPARE_OUT)?;
        Ok(())
    })
}

static S_RANK_0: wire::Schema = wire::Schema::List(&wire::Schema::Obj(&[("item", wire::Schema::Dyn), ("title", wire::Schema::Str16), ("titleWords", wire::Schema::List(&wire::Schema::Str16)), ("titleStems", wire::Schema::List(&wire::Schema::Str16)), ("company", wire::Schema::Str16), ("companyStems", wire::Schema::List(&wire::Schema::Str16)), ("city", wire::Schema::Str16), ("cityStems", wire::Schema::List(&wire::Schema::Str16)), ("aliases", wire::Schema::List(&wire::Schema::Str16)), ("aliasStems", wire::Schema::List(&wire::Schema::Str16)), ("tagWords", wire::Schema::List(&wire::Schema::Str16)), ("tagStems", wire::Schema::List(&wire::Schema::Str16)), ("tagText", wire::Schema::Str16), ("metaWords", wire::Schema::List(&wire::Schema::Str16)), ("translitTitle", wire::Schema::Str16), ("translitHay", wire::Schema::Str16)]));
static S_RANK_OUT: wire::Schema = wire::Schema::Obj(&[("items", wire::Schema::List(&wire::Schema::Dyn)), ("tokens", wire::Schema::List(&wire::Schema::Str16)), ("corrected", wire::Schema::OptJs(&wire::Schema::Str16))]);

/// `rank` over the binary wire.
#[wasm_bindgen(js_name = "rankWire")]
pub fn rank_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let entries: Vec<serde_json::Value> = r.list(|r| wire::read_value(r, S_RANK_0.inner()))?;
        let query: String = r.string16()?;
        let out = &port::rank(entries, query)?;
        wire::write_value(w, out, &S_RANK_OUT)?;
        Ok(())
    })
}
