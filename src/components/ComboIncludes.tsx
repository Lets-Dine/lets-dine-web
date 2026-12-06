import { type ComboChoice, comboSummary, resolvedParts } from '../domain/combo';
import type { Dish } from '../domain/types';

/** What a combo bundles, in one line; nothing for a plain dish. With `choices`, only the options actually picked. */
export function ComboIncludes({ dish, choices, className }: { dish: Dish; choices?: ComboChoice[]; className?: string }) {
  if (dish.kind !== 'COMBO' || !dish.components?.length) return null;
  const parts = choices ? resolvedParts(dish.components, choices) : dish.components;
  return (
    <p className={className ?? 'text-[12.5px] font-medium text-ink-2'}>
      <span className="text-ink-4">Includes </span>
      {comboSummary(parts)}
    </p>
  );
}
