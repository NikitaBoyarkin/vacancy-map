#!/usr/bin/env bash
# Собирает wasm-движок поиска из `rust/search-rs` в два каталога:
#
#   pkg/      — nodejs-таргет: его грузят `rust-anything diff`, `bench` и
#               `tests/search-engine.test.ts`;
#   pkg-web/  — web-таргет: его грузит браузер через `src/lib/search-engine.ts`.
#
# Оба каталога лежат в репозитории намеренно: `bun run build` не должен требовать
# Rust, иначе сайт перестанет собираться на машине без cargo.
#
#   bash scripts/build-search-wasm.sh
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root/rust/search-rs"

# nodejs-таргет: `rust-anything build` кладёт сюда `.node`-мост и index.cjs.
rust-anything build "$root/rust/search-rs"

# web-таргет: свой каталог, ESM + отдельный .wasm, `init()` из адаптера.
#
# `--remap-path-prefix` убирает из публичного `.wasm` абсолютные пути сборочной
# машины: `/Users/<имя>/.cargo/registry/…` и `/.rustup/toolchains/…` уезжали на
# сайт как есть — раскрытие локального пользователя и версий крейтов.
RUSTFLAGS="--remap-path-prefix=${HOME}=/build" \
  cargo build --release --target wasm32-unknown-unknown
wasm-bindgen --target web \
  --out-dir pkg-web \
  --out-name search_rs \
  target/wasm32-unknown-unknown/release/search_rs.wasm

# `package.json` в pkg/ нужен из-за `"type": "module"` в корне: без него node
# читает CommonJS-вывод wasm-bindgen как ESM и падает на `exports`.
printf '{"type":"commonjs"}\n' > pkg/package.json

# Отпечаток исходника в ОБОИХ каталогах. Сборка идёт в два шага, и падение
# между ними оставляло `pkg/` свежим (тесты зелёные), а `pkg-web/` старым —
# то есть браузер тихо работал на прошлом ядре. `tests/search-artifacts.test.ts`
# сверяет отпечатки с `src/port.rs` и падает, если они разошлись.
stamp="$(shasum -a 256 src/port.rs | cut -d' ' -f1)"
printf '%s\n' "$stamp" > pkg/.built-from
printf '%s\n' "$stamp" > pkg-web/.built-from

ls -lh pkg-web/search_rs_bg.wasm
