import { useEffect, useMemo, useRef, useState } from 'react';
import { getPairings } from '../api/diner';
import { track } from '../domain/analytics';
import { formatMoney } from '../domain/money';
import { suggest } from '../domain/upsell';
import { markUpsell } from '../domain/upsellAttribution';
import type { UpsellSource } from '../domain/upsellAttribution';
import type { Dish } from '../domain/types';
import { useRestaurant } from '../routes/RestaurantLayout';
import { useAsync } from '../state/useAsync';
import { useCart } from '../state/CartContext';
import { DishImage } from './Bits';
import { AddControl } from './DishCard';
import { QuickAddSheet } from './QuickAddSheet';
import { EYEBROW } from './ui';

/**
 * Up to three dishes that sell with what is in the cart (plus `basis`, e.g. what the table already ordered), one tap to add.
 * "People also add" in the cart; on the order page, a follow-up question for a table whose food is on its way.
 */
export function UpsellStrip({ basis = [], title = 'People also add', source = 'cart_strip' }: { basis?: string[]; title?: string; source?: UpsellSource }) {
  const { menu, session, base, browseOnly } = useRestaurant();
  const cart = useCart();
  const pairings = useAsync(() => getPairings(menu.restaurant.slug, session.branchId), [menu.restaurant.slug, session.branchId]);
  const [sheet, setSheet] = useState<{ dish: Dish; trigger: HTMLElement } | null>(null);

  const cartIds = cart.lines.map((l) => l.dishId);
  const dishIds = [...new Set([...basis, ...cartIds])];
  const picks = useMemo(
    () => (pairings.data ? suggest(dishIds, pairings.data, menu.dishes) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pairings.data, menu.dishes, dishIds.join(',')],
  );
  const shown = picks;

  // `upsell_shown` once per dish; `upsell_added` once, when a dish that was shown turns up in the cart (a dismissed sheet adds nothing).
  const seen = useRef(new Set<string>());
  const counted = useRef(new Set<string>());
  const cartKey = cartIds.join(',');
  useEffect(() => {
    for (const id of cartKey ? cartKey.split(',') : []) {
      if (seen.current.has(id) && !counted.current.has(id)) {
        counted.current.add(id);
        markUpsell(id, source);
        track('upsell_added', { dishId: id });
      }
    }
  }, [cartKey, source]);
  useEffect(() => {
    for (const d of picks) if (!seen.current.has(d.id)) {
      seen.current.add(d.id);
      track('upsell_shown', { dishId: d.id });
    }
  }, [picks]);

  if (browseOnly || shown.length === 0) return null;
  const closeSheet = () => {
    sheet?.trigger.focus();
    setSheet(null);
  };

  return (
    <section className="mt-6 flex flex-col gap-2.5" aria-label={title}>
      <h2 className={EYEBROW}>{title}</h2>
      <ul className="flex gap-3 overflow-x-auto pb-1 [scrollbar-width:none]">
        {shown.map((dish) => (
          <li key={dish.id} className="flex w-40 shrink-0 flex-col gap-2 rounded-3xl bg-surface p-2.5 ring-1 ring-hairline ring-inset">
            <DishImage dish={dish} className="aspect-[4/3] w-full rounded-2xl" />
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold text-ink">{dish.name}</p>
              <p className="text-[13px] text-ink-3 tnum">{formatMoney(dish.price, menu.restaurant.currency)}</p>
            </div>
            <div className="self-start">
              <AddControl dish={dish} onQuickAdd={(d, trigger) => setSheet({ dish: d, trigger })} tone="inset" />
            </div>
          </li>
        ))}
      </ul>
      {sheet && <QuickAddSheet dish={sheet.dish} href={`${base}/d/${sheet.dish.id}`} onClose={closeSheet} />}
    </section>
  );
}
