/** A diner's pick for one slot of alternatives ("Coke or Fanta"). */
export interface ComboChoice {
  slot: number;
  dishId: string;
}

/** One dish inside a combo, per one combo. */
export interface ComboLinePart {
  name: string;
  quantity: number;
  /** The variant picked for this dish, and the add-ons on it. */
  variantName?: string | null;
  addOnNames?: string[];
  /** Parts sharing a slot are alternatives. Absent on an ordered line, where each slot is already settled. */
  slot?: number;
  dishId?: string;
  /** False while this dish (or its variant / add-ons) can't be made. */
  isAvailable?: boolean;
}

const optionsOf = (part: ComboLinePart) =>
  `${part.name}${part.variantName ? ` (${part.variantName})` : ''}${part.addOnNames?.length ? ` + ${part.addOnNames.join(', ')}` : ''}`;

/** "2× Momo (Chicken) + Extra cheese" — the same words the server prints on tickets and invoices. */
export const comboPartLabel = (part: ComboLinePart) => `${part.quantity}× ${optionsOf(part)}`;

/** The parts grouped by slot, in order. A part with no slot is a slot of its own. */
export function comboSlots(parts: ComboLinePart[]): ComboLinePart[][] {
  const slots = new Map<number | string, ComboLinePart[]>();
  parts.forEach((part, i) => slots.set(part.slot ?? `own-${i}`, [...(slots.get(part.slot ?? `own-${i}`) ?? []), part]));
  return [...slots.values()];
}

/** The slots a diner has to pick from — those with more than one option. */
export const choiceSlots = (parts: ComboLinePart[] | undefined) => comboSlots(parts ?? []).filter((options) => options.length > 1);

export const hasChoices = (dish: { kind?: string; components?: ComboLinePart[] }) => dish.kind === 'COMBO' && choiceSlots(dish.components).length > 0;

/** Has the diner picked an available option in every slot of alternatives? */
export const choicesComplete = (parts: ComboLinePart[] | undefined, choices: ComboChoice[]) =>
  choiceSlots(parts).every((options) => choices.some((c) => c.slot === options[0].slot && options.some((o) => o.dishId === c.dishId && o.isAvailable !== false)));

/** The parts an order of this combo contains once the picks are made: fixed parts, plus the picked option of each slot. */
export function resolvedParts(parts: ComboLinePart[] | undefined, choices: ComboChoice[] = []): ComboLinePart[] {
  return comboSlots(parts ?? []).flatMap((options) =>
    options.length === 1 ? options : options.filter((o) => choices.some((c) => c.slot === o.slot && c.dishId === o.dishId)).slice(0, 1),
  );
}

/** Sets or replaces the pick for one slot. */
export const withChoice = (choices: ComboChoice[], slot: number, dishId: string): ComboChoice[] => [...choices.filter((c) => c.slot !== slot), { slot, dishId }];

/** A stable identity for a set of picks, so two lines of the same combo with different picks stay separate. */
export const choiceKey = (choices: ComboChoice[] | undefined) =>
  [...(choices ?? [])]
    .sort((a, b) => a.slot - b.slot)
    .map((c) => `${c.slot}:${c.dishId}`)
    .join(',');

/** "2× Momo + 1× Coke or Fanta" — alternatives share one quantity when they agree on it. */
export const comboSummary = (parts: ComboLinePart[]) =>
  comboSlots(parts)
    .map((options) =>
      options.length > 1 && options.every((o) => o.quantity === options[0].quantity)
        ? `${options[0].quantity}× ${options.map(optionsOf).join(' or ')}`
        : options.map(comboPartLabel).join(' or '),
    )
    .join(' + ');

/** What a bill line says after the combo's name — the same words the server writes on the invoice. */
export const comboSuffix = (parts: ComboLinePart[] | undefined) => (parts?.length ? ` (${parts.map(comboPartLabel).join(' + ')})` : '');

/**
 * A kitchen ticket line carries a combo's parts in `addOnNames` as "2× Momo". Those are what the dish is, not extras on it,
 * so screens draw them without the "+". ponytail: a name convention, no add-on is ever called "2× …"; a flag on the ticket line
 * would replace it if that ever stops being true.
 */
export const isComboPart = (name: string) => /^\d+× /.test(name);

export const splitTicketNames = (names: string[]) => ({
  parts: names.filter(isComboPart),
  extras: names.filter((name) => !isComboPart(name)),
});
