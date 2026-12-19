/**
 * Выбор роли, опыта и формата на `/eda/` — одна кнопка с поповером Base UI.
 *
 * Нативные chip-кнопки остаются в разметке: они работают без JS и их слушает
 * `src/scripts/eda.ts`. Островок не дублирует состояние фильтра — по клику он
 * нажимает соответствующую нативную кнопку, а `syncControls()` в `eda.ts`
 * шлёт `eda:chip-sync`, чтобы кнопки в поповере догнали сброс и URL.
 */
import * as React from "react";
import { Popover } from "@base-ui/react/popover";

export interface EdaChoice {
  /** Имя data-атрибута нативной chip-кнопки. */
  attr: string;
  /** Его значение, уникальное в пределах оси. */
  value: string;
  label: string;
}

export interface EdaChoiceGroup {
  label: string;
  choices: EdaChoice[];
}

interface Props {
  triggerLabel: string;
  closeLabel: string;
  groups: EdaChoiceGroup[];
}

const keyOf = (choice: EdaChoice) => `${choice.attr}|${choice.value}`;

export default function EdaFilterPopover({ triggerLabel, closeLabel, groups }: Props) {
  const [pressed, setPressed] = React.useState<Record<string, boolean>>({});

  React.useEffect(() => {
    const panel = document.querySelector<HTMLElement>("[data-eda-filters]");
    panel?.classList.add("eda-choice-ready");

    const sync = () => {
      const next: Record<string, boolean> = {};
      panel?.querySelectorAll<HTMLButtonElement>("[data-eda-role], [data-eda-exp], [data-eda-format]").forEach((button) => {
        for (const attr of ["data-eda-role", "data-eda-exp", "data-eda-format"]) {
          const value = button.getAttribute(attr);
          if (value !== null) next[`${attr}|${value}`] = button.getAttribute("aria-pressed") === "true";
        }
      });
      setPressed(next);
    };
    sync();
    panel?.addEventListener("eda:chip-sync", sync);
    return () => {
      panel?.removeEventListener("eda:chip-sync", sync);
      panel?.classList.remove("eda-choice-ready");
    };
  }, []);

  const choose = (choice: EdaChoice) => {
    const panel = document.querySelector<HTMLElement>("[data-eda-filters]");
    const native = [...(panel?.querySelectorAll<HTMLButtonElement>(`[${choice.attr}]`) ?? [])].find(
      (button) => button.getAttribute(choice.attr) === choice.value,
    );
    // Не `.click()`: Base UI принял бы программный клик по элементу вне
    // поповера за outside-press и закрыл его. Своё событие ведёт в тот же
    // `applyChip` в eda.ts, что и клик по нативной кнопке.
    native?.dispatchEvent(new CustomEvent("eda:choice", { bubbles: true }));
  };

  const selected = Object.values(pressed).filter(Boolean).length;

  return (
    <Popover.Root>
      <Popover.Trigger className="eda-choice-trigger" aria-label={triggerLabel}>
        {triggerLabel}
        {selected > 0 && <span className="eda-choice-badge">{selected}</span>}
        <span aria-hidden="true" className="eda-choice-caret">▾</span>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner className="eda-choice-positioner" sideOffset={6} align="start">
          <Popover.Popup className="eda-choice-popup">
            <Popover.Arrow className="eda-choice-arrow" />
            <div className="eda-choice-head">
              <Popover.Title className="eda-choice-title">{triggerLabel}</Popover.Title>
              <Popover.Close className="eda-choice-close" aria-label={closeLabel}>
                ×
              </Popover.Close>
            </div>

            {groups.map((group) => (
              <div className="eda-choice-group" key={group.label}>
                <p className="eda-choice-group-label">{group.label}</p>
                <div className="eda-choice-buttons">
                  {group.choices.map((choice) => {
                    const key = keyOf(choice);
                    return (
                      <button
                        className="eda-choice-button"
                        type="button"
                        key={key}
                        aria-pressed={pressed[key] ?? false}
                        onClick={() => choose(choice)}
                      >
                        {choice.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
