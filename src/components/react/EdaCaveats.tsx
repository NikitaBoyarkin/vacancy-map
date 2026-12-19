/**
 * Оговорки срезов на `/eda/`: Base UI Tooltip как визуальная подсказка к
 * кнопке и Base UI Dialog как доступное объяснение.
 *
 * По документации Base UI тултип — только для зрячих и не работает на тач- и
 * скринридерном вводе, поэтому все существенные оговорки лежат в диалоге, а
 * не спрятаны за подсказкой. У триггера есть `aria-label`, совпадающий с
 * содержимым тултипа. Серверный текст «Как это читать» остаётся на странице:
 * диалог повторяет его, не заменяет.
 */
import * as React from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Tooltip } from "@base-ui/react/tooltip";

export interface Caveat {
  term: string;
  text: string;
}

interface Props {
  trigger: string;
  tooltip: string;
  title: string;
  intro: string;
  items: Caveat[];
  close: string;
  footnote: string;
}

export default function EdaCaveats({
  trigger,
  tooltip,
  title,
  intro,
  items,
  close,
  footnote,
}: Props) {
  return (
    <Tooltip.Provider>
      <Dialog.Root>
        <Tooltip.Root>
          <Tooltip.Trigger
            aria-label={tooltip}
            render={<Dialog.Trigger className="eda-caveat-trigger" />}
          >
            {trigger}
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Positioner sideOffset={8}>
              <Tooltip.Popup className="eda-caveat-tooltip">
                <Tooltip.Arrow className="eda-caveat-arrow" />
                {tooltip}
              </Tooltip.Popup>
            </Tooltip.Positioner>
          </Tooltip.Portal>
        </Tooltip.Root>

        <Dialog.Portal>
          <Dialog.Backdrop className="eda-caveat-backdrop" />
          <Dialog.Popup className="eda-caveat-dialog">
            <div className="eda-caveat-head">
              <Dialog.Title className="eda-caveat-title">{title}</Dialog.Title>
              <Dialog.Close className="eda-caveat-close" aria-label={close}>
                ×
              </Dialog.Close>
            </div>
            <Dialog.Description className="eda-caveat-intro">{intro}</Dialog.Description>
            <dl className="eda-caveat-list">
              {items.map((item) => (
                <React.Fragment key={item.term}>
                  <dt>{item.term}</dt>
                  <dd>{item.text}</dd>
                </React.Fragment>
              ))}
            </dl>
            <p className="eda-caveat-footnote">{footnote}</p>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </Tooltip.Provider>
  );
}
