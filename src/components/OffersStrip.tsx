import { useState } from 'react';
import { Link } from 'react-router-dom';
import { clock } from '../domain/offerSchedule';
import type { Dish, RunningOffer } from '../domain/types';
import { DishImage, Price } from './Bits';
import { Clock } from './icons';
import { cx } from './ui';

/** A named offer with the dishes it is cutting right now. */
export interface OfferWithDishes {
  offer: RunningOffer;
  dishes: Dish[];
}

/** Each running offer with its dishes, biggest discount first. An offer that matches no sellable dish is left out. */
export function offersWithDishes(offers: RunningOffer[] | undefined, dishes: Dish[]): OfferWithDishes[] {
  return (offers ?? [])
    .map((offer) => ({
      offer,
      dishes: dishes.filter(
        (d) =>
          !d.isArchived &&
          d.isAvailable &&
          d.listPrice !== undefined &&
          d.listPrice > d.price &&
          (offer.dishIds.length > 0 ? offer.dishIds.includes(d.id) : offer.categoryId === d.categoryId),
      ),
    }))
    .filter((o) => o.dishes.length > 0)
    .sort((a, b) => b.offer.percentOff - a.offer.percentOff);
}

/** "Until 18:00 today", "All day", plus "through 12 Dec" when it has a last day. */
function whenLine(o: RunningOffer): string {
  const today = o.endMinute >= 1440 ? 'All day' : `Until ${clock(o.endMinute)} today`;
  if (!o.endsOn) return today;
  const [y, m, d] = o.endsOn.split('-').map(Number);
  const last = new Date(y, m - 1, d).toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  return `${today} · through ${last}`;
}

const SHOWN = 3;

function OfferCard({ item, href, index }: { item: OfferWithDishes; href: (dish: Dish) => string; index: number }) {
  const { offer, dishes } = item;
  const [open, setOpen] = useState(false);
  const list = open ? dishes : dishes.slice(0, SHOWN);
  return (
    <li
      style={{ animationDelay: `${Math.min(index, 5) * 70}ms` }}
      className="relative flex w-[86%] shrink-0 animate-rise snap-start flex-col overflow-hidden rounded-[28px] bg-surface-2 bg-[radial-gradient(120%_90%_at_100%_0%,rgb(255_138_61/0.16),transparent_60%)] p-5 ring-1 ring-hairline ring-inset sm:w-auto"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="font-display text-[22px] font-semibold leading-[1.15] tracking-[-0.015em] text-balance text-ink">{offer.name}</h3>
          <p className="mt-2 inline-flex items-center gap-1.5 text-[13px] text-ink-2">
            <Clock size={14} className="shrink-0 text-flame-1" />
            {whenLine(offer)}
          </p>
        </div>
        <span
          role="img"
          aria-label={`${offer.percentOff} percent off`}
          className="grid size-[68px] shrink-0 -rotate-6 place-items-center rounded-full border-2 border-flame-1 text-flame-1"
        >
          <span aria-hidden className="flex flex-col items-center leading-none">
            <b className="font-display text-[24px] font-semibold tracking-[-0.02em] tnum">{offer.percentOff}%</b>
            <span className="label mt-1 text-[9px] tracking-[0.14em]">off</span>
          </span>
        </span>
      </div>

      <ul className="mt-4 divide-y divide-hairline border-t border-hairline">
        {list.map((d) => (
          <li key={d.id}>
            <Link to={href(d)} className="flex items-center gap-3 py-2.5 transition-move active:scale-[0.98]">
              <DishImage dish={d} className="size-11 shrink-0 rounded-xl ring-1 ring-hairline ring-inset" monogram="text-[15px]" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14.5px] font-semibold tracking-tight text-ink">{d.name}</span>
                <Price value={d.price} was={d.listPrice} currency={d.currency} className="text-[13.5px] text-ink-2" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {dishes.length > SHOWN && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="mt-auto self-start pt-2 text-[13.5px] font-semibold text-flame-1 underline-offset-4 hover:underline"
        >
          {open ? 'Show fewer' : `Show all ${dishes.length} dishes`}
        </button>
      )}
    </li>
  );
}

/** The offers running now, one named card each. Renders nothing when none run. */
export function OffersStrip({ items, href, className }: { items: OfferWithDishes[]; href: (dish: Dish) => string; className?: string }) {
  if (items.length === 0) return null;
  return (
    <ul
      className={cx(
        'no-scrollbar -mx-4 flex snap-x snap-mandatory items-start gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3',
        className,
      )}
    >
      {items.map((item, n) => (
        <OfferCard key={item.offer.id} item={item} href={href} index={n} />
      ))}
    </ul>
  );
}
