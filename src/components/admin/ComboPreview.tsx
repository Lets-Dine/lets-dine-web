import { comboPartLabel, comboSummary } from '../../domain/combo';
import { formatMoney } from '../../domain/money';
import type { KitchenStation } from '../../domain/types';
import { DishImage, Price } from '../Bits';
import { cx } from '../ui';

export interface PreviewPart {
  slot: number;
  name: string;
  quantity: number;
  variantName?: string | null;
  addOnNames?: string[];
  /** One of this part, with its variant and add-ons. */
  price: number;
  station: KitchenStation;
}

interface Props {
  name: string;
  description: string;
  imageUrl: string | null;
  price: number;
  parts: PreviewPart[];
  currency: string;
  /** Whether diners can order it right now. */
  available: boolean;
  className?: string;
}

const STATION: Record<KitchenStation, { slip: string; label: string }> = {
  KITCHEN: { slip: 'KOT', label: 'Kitchen' },
  BAR: { slip: 'BOT', label: 'Bar' },
};

/**
 * The combo as the people it reaches will see it: the card on the diner menu, and the slip each station prints.
 * Both are drawn from the same draft, so an edit shows up here before it is saved.
 */
export function ComboPreview({ name, description, imageUrl, price, parts, currency, available, className }: Props) {
  // A slot of alternatives counts at its cheapest option, matching the editor's "bought separately" figure.
  const slots = [...new Set(parts.map((p) => p.slot))].map((slot) => parts.filter((p) => p.slot === slot));
  const separately = slots.reduce((total, group) => total + Math.min(...group.map((p) => p.price * p.quantity)), 0);
  const saves = separately - price;
  // The slips are drawn for the first option of each slot of alternatives; which one prints depends on what the diner picks.
  const firstOfEach = parts.filter((p, i) => parts.findIndex((q) => q.slot === p.slot) === i);
  const picks = parts.length > firstOfEach.length;
  const stations = (Object.keys(STATION) as KitchenStation[])
    .map((station) => ({ station, parts: firstOfEach.filter((p) => p.station === station) }))
    .filter((group) => group.parts.length > 0);
  const title = name.trim() || 'Your combo';

  return (
    <div className={cx('grid gap-6', className)}>
      <figure className="m-0">
        <figcaption className="mb-2.5 text-[13px] font-semibold text-ink-3">On the diner menu</figcaption>
        <article className={cx('flex gap-3.5 rounded-3xl bg-surface p-3.5 ring-1 ring-hairline ring-inset', !available && 'opacity-70')}>
          <DishImage dish={{ imageUrl, name: title }} className="size-24 shrink-0 rounded-2xl" monogram="text-3xl" />
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-[16px] font-bold leading-tight tracking-tight">{title}</h3>
            {description.trim() && <p className="mt-1 line-clamp-2-safe text-[13px] leading-relaxed text-ink-3">{description}</p>}
            {parts.length > 0 ? (
              <p className="mt-1.5 text-[12.5px] font-medium text-ink-2">
                <span className="text-ink-4">Includes </span>
                {comboSummary(parts)}
              </p>
            ) : (
              <p className="mt-1.5 text-[12.5px] text-ink-4">Add dishes to see what it includes.</p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <Price value={price} was={separately > price ? separately : undefined} currency={currency} className="text-[15px]" />
              {saves > 0 && <span className="rounded-full bg-mint/16 px-2 py-0.5 text-[11px] font-bold text-mint tnum">Save {formatMoney(saves, currency)}</span>}
              {!available && <span className="text-[12px] font-semibold text-ink-3">Not available</span>}
            </div>
          </div>
        </article>
      </figure>

      <figure className="m-0">
        <figcaption className="mb-2.5 text-[13px] font-semibold text-ink-3">On the kitchen and bar tickets</figcaption>
        {stations.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-hairline-strong px-4 py-6 text-center text-[13px] text-ink-3">Each station prints its own share once the combo has dishes.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
            {stations.map(({ station, parts: share }) => (
              <div key={station} className="rounded-2xl bg-docket-surface px-4 py-3.5 font-mono text-[12.5px] leading-[1.55] text-docket-ink ring-1 ring-docket-line">
                <p className="flex items-baseline justify-between gap-3 font-bold">
                  <span>{STATION[station].slip} #12</span>
                  <span className="text-docket-inksoft">{STATION[station].label}</span>
                </p>
                <p className="mt-1 border-t border-dashed border-docket-line pt-2 text-[14px] font-bold">2x {title}</p>
                {share.map((p) => (
                  <p key={p.name} className="pl-3 text-docket-ink/85">
                    {comboPartLabel(p)}
                  </p>
                ))}
              </div>
            ))}
          </div>
        )}
        <p className="mt-2.5 text-[12px] leading-relaxed text-ink-4">Shown for an order of two. Each station sees only the dishes it makes{picks ? ', with the first option picked where the diner chooses' : ''}.</p>
      </figure>
    </div>
  );
}
