/**
 * Фильтр города/компании на `/eda/` как Base UI Combobox.
 *
 * Нативный `<select>` остаётся в разметке и остаётся источником истины: он
 * читаем без JS, его слушает `src/scripts/eda.ts`, и он же хранит состояние в
 * URL. Островок только заменяет визуальный контрол: после гидратации он прячет
 * селект и пишет выбранное значение обратно в него, посылая `change`.
 * Обратный путь — `syncControls()` в `eda.ts` шлёт на селект `eda:select-sync`,
 * чтобы комбобокс догнал сброс и переход по ссылке.
 */
import * as React from "react";
import { Combobox } from "@base-ui/react/combobox";

export interface EdaOption {
  value: string;
  label: string;
}

interface Props {
  /** Селектор нативного `<select>`, с которым синхронизируется островок. */
  selectSelector: string;
  /** Значение-заглушка для пункта «все»: в `<select>` он превращается в "". */
  allValue: string;
  items: EdaOption[];
  label: string;
  placeholder: string;
  emptyLabel: string;
  openLabel: string;
  clearLabel: string;
}

function itemValue(next: unknown, allValue: string): string {
  const value = Array.isArray(next) ? next[0] : next;
  if (value && typeof value === "object" && "value" in value) {
    return String((value as EdaOption).value);
  }
  return typeof value === "string" ? value : allValue;
}

export default function EdaCombobox({
  selectSelector,
  allValue,
  items,
  label,
  placeholder,
  emptyLabel,
  openLabel,
  clearLabel,
}: Props) {
  const [current, setCurrent] = React.useState(allValue);
  const selectRef = React.useRef<HTMLSelectElement | null>(null);

  React.useEffect(() => {
    const select = document.querySelector<HTMLSelectElement>(selectSelector);
    selectRef.current = select;
    const wrapper = select?.parentElement ?? null;
    wrapper?.classList.add("eda-combobox-ready");

    // И initial state из URL, и сброс, и выбор в комбобоксе приходят через
    // селект: один слушатель на все три пути, без второго источника правды.
    const sync = () => {
      setCurrent(select?.value || allValue);
    };
    sync();
    select?.addEventListener("change", sync);
    select?.addEventListener("eda:select-sync", sync);
    return () => {
      select?.removeEventListener("change", sync);
      select?.removeEventListener("eda:select-sync", sync);
      wrapper?.classList.remove("eda-combobox-ready");
    };
  }, [selectSelector, allValue]);

  const commit = (next: unknown) => {
    const value = itemValue(next, allValue);
    setCurrent(value);
    const select = selectRef.current;
    if (!select) return;
    const native = value === allValue ? "" : value;
    if (select.value === native) return;
    select.value = native;
    // `eda.ts` слушает именно `change` — тот же путь, что и у нативного селекта.
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const selected = items.find((item) => item.value === current) ?? null;

  return (
    <div className="eda-combobox">
    <Combobox.Root
      items={items}
      value={selected}
      onValueChange={commit}
      autoHighlight
    >
      <Combobox.InputGroup className="eda-combobox-group">
        <Combobox.Input
          className="eda-combobox-input"
          aria-label={label}
          placeholder={placeholder}
        />
        <span className="eda-combobox-actions">
          <Combobox.Clear className="eda-combobox-action" aria-label={clearLabel}>
            ×
          </Combobox.Clear>
          <Combobox.Trigger className="eda-combobox-action" aria-label={openLabel}>
            ▾
          </Combobox.Trigger>
        </span>
      </Combobox.InputGroup>

      <Combobox.Portal>
        <Combobox.Positioner className="eda-combobox-positioner" sideOffset={4}>
          <Combobox.Popup className="eda-combobox-popup">
            <Combobox.Empty className="eda-combobox-empty">{emptyLabel}</Combobox.Empty>
            <Combobox.List className="eda-combobox-list">
              {(item: EdaOption) => (
                <Combobox.Item key={item.value} value={item} className="eda-combobox-item">
                  <Combobox.ItemIndicator className="eda-combobox-indicator">
                    ✓
                  </Combobox.ItemIndicator>
                  <span>{item.label}</span>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
    </div>
  );
}
