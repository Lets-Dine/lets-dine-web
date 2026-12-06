import { type ComboChoice, type ComboLinePart, choiceSlots } from '../domain/combo';
import { haptic } from '../platform/haptics';
import { Check } from './icons';
import { cx } from './ui';

const nameOf = (part: ComboLinePart) =>
  `${part.name}${part.variantName ? ` (${part.variantName})` : ''}${part.addOnNames?.length ? ` + ${part.addOnNames.join(', ')}` : ''}`;

/**
 * The "pick one" parts of a combo — "Coke or Fanta" — as one question each. Fixed parts aren't asked about: they are in the combo
 * whatever is picked. Used by the diner's add sheet and detail page and by staff taking an order, so the question reads the same.
 */
export function ComboChoices({
  parts,
  value,
  onPick,
}: {
  parts: ComboLinePart[] | undefined;
  value: ComboChoice[];
  onPick: (slot: number, dishId: string) => void;
}) {
  const slots = choiceSlots(parts);
  if (slots.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      {slots.map((options) => {
        const slot = options[0].slot ?? 0;
        const picked = value.find((c) => c.slot === slot)?.dishId;
        return (
          <div key={slot} role="radiogroup" aria-label="Choose one" className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-semibold text-ink-3">Choose one</span>
            <div className="flex flex-col gap-2">
              {options.map((option) => {
                const active = option.dishId === picked;
                const off = option.isAvailable === false;
                return (
                  <button
                    key={option.dishId}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={off}
                    onClick={() => {
                      haptic.select();
                      onPick(slot, option.dishId as string);
                    }}
                    className={cx(
                      'flex w-full items-center gap-3.5 rounded-2xl p-3.5 text-left transition-colors duration-150 disabled:opacity-45',
                      active ? 'bg-flame-2/14 ring-[1.5px] ring-flame-2/35 ring-inset' : 'bg-surface ring-1 ring-hairline ring-inset hover:bg-surface-2',
                    )}
                  >
                    <span
                      className={cx('grid size-5.5 shrink-0 place-items-center rounded-full text-white transition-colors duration-150', active ? 'bg-flame' : 'ring-[1.5px] ring-hairline-strong ring-inset')}
                      aria-hidden
                    >
                      {active && <Check size={13} />}
                    </span>
                    <span className="flex-1 text-[14.5px] font-semibold">
                      {option.quantity > 1 && <span className="text-ink-3 tnum">{option.quantity}× </span>}
                      {nameOf(option)}
                    </span>
                    {off && <span className="text-[12px] font-semibold text-ink-3">Sold out</span>}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
