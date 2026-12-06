import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { type DishOffer, deleteOffer, fetchOffers, updateOffer } from '../../api/offers';
import { DishImage } from '../../components/Bits';
import type { Dish } from '../../domain/types';
import { ADMIN_PRIMARY, ADMIN_TINY, Confirm, Loading, PageTitle, Perforation, Segmented, useCommand } from '../../components/admin/kit';
import { Ticket } from '../../components/icons';
import { cx } from '../../components/ui';
import { offerWhen } from '../../domain/offerSchedule';
import { formatMoney } from '../../domain/money';
import { can } from '../../domain/permissions';
import { useStaff } from '../../state/AuthContext';
import { useAsync } from '../../state/useAsync';
import { useDashboard } from './AdminLayout';

type Scope = 'running' | 'paused';

/**
 * Every offer at the branch, laid out like the menu board: one printed sheet per category, a row per offer, the percentage
 * as the figure each row leads with. The only place to make an offer for a whole category; a dish's own offers are also on
 * its page. The discounted price is what the diner sees and what the order charges; the manual bill discount still applies on top.
 */
export function Offers() {
  const staff = useStaff();
  const { menu, reloadMenu } = useDashboard();
  const canManage = can(staff.role, 'menu:edit');
  const currency = menu.restaurant.currency;
  const { run, pending } = useCommand();

  const [version, setVersion] = useState(0);
  const list = useAsync(() => fetchOffers(), [version]);
  const [scope, setScope] = useState<Scope>('running');
  // The till's prices come from the menu, so a change here reloads it too.
  const reload = () => {
    setVersion((v) => v + 1);
    reloadMenu();
  };

  const all = useMemo(() => list.data ?? [], [list.data]);
  const counts = { running: all.filter((o) => o.isActive).length, paused: all.filter((o) => !o.isActive).length };

  const grouped = useMemo(() => {
    const dishById = new Map(menu.dishes.map((d) => [d.id, d]));
    const visible = all.filter((o) => o.isActive === (scope === 'running')).sort((a, b) => b.percentOff - a.percentOff);
    return menu.categories
      .map((category) => ({
        category,
        offers: visible.filter((o) => (o.dishIds.length > 0 ? dishById.get(o.dishIds[0])?.categoryId : o.categoryId) === category.id),
      }))
      .filter((group) => group.offers.length > 0);
  }, [all, scope, menu.dishes, menu.categories]);

  return (
    <>
      <PageTitle
        title="Offers"
        subtitle="Take a percentage off a dish or a whole category, on the days and hours you choose. The price falls by itself while the offer runs."
        action={
          canManage && (
            <Link to="/admin/offers/new" className={ADMIN_PRIMARY}>
              Add an offer
            </Link>
          )
        }
      />

      {all.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <Segmented
            label="Which offers"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'running', label: `Running (${counts.running})` },
              { value: 'paused', label: `Paused (${counts.paused})` },
            ]}
          />
          <p className="text-[12.5px] text-ink-3">If two offers cover a dish, the bigger discount applies.</p>
        </div>
      )}

      {list.error ? (
        <EmptySheet title="Couldn't read the offers" message={list.error.message} />
      ) : list.loading && !list.data ? (
        <Loading label="Reading the offers…" />
      ) : grouped.length === 0 ? (
        <EmptySheet
            title={all.length === 0 ? 'No offers yet' : scope === 'paused' ? 'Nothing is paused' : 'Nothing is running'}
            message={
              all.length === 0
                ? 'Happy hour on drinks, a lunch discount on mains. Add one and it runs on its own schedule.'
                : scope === 'paused'
                  ? 'Paused offers wait here until you resume them.'
                  : 'Resume a paused offer or add a new one.'
            }
            action={
              canManage && all.length === 0 ? (
                <Link to="/admin/offers/new" className={ADMIN_PRIMARY}>
                  Add an offer
                </Link>
              ) : undefined
            }
          />
      ) : (
        <div className="grid gap-4">
          {grouped.map(({ category, offers }, n) => (
            <div key={category.id} style={{ animationDelay: `${Math.min(n, 6) * 70}ms` }} className="animate-rise overflow-hidden rounded-[28px] bg-docket-surface text-docket-ink ring-1 ring-docket-line">
              <div className="flex items-baseline justify-between gap-3 px-6 pt-5 pb-4">
                <h3 className="font-display text-[18px] font-black tracking-tight">
                  {category.emoji} {category.name}
                </h3>
                <span className="shrink-0 text-[11px] font-bold tracking-wide text-docket-inksoft uppercase">
                  {offers.length} offer{offers.length === 1 ? '' : 's'}
                </span>
              </div>
              <Perforation />
              {offers.map((o) => {
                const dishes = menu.dishes.filter((d) => o.dishIds.includes(d.id));
                const dish = dishes.length === 1 ? dishes[0] : undefined;
                return (
                  <OfferRow
                    key={o.id}
                    offer={o}
                    target={o.dishIds.length > 0 ? (dishes.map((d) => d.name).join(', ') || 'A removed dish') : `Everything in ${category.name}`}
                    menuPrice={dish ? formatMoney(dish.listPrice ?? dish.price, currency) : null}
                    dish={dish}
                    canManage={canManage}
                    busy={pending === o.id}
                    locked={pending !== null}
                    onToggle={() => void run(o.id, () => updateOffer(o.id, { isActive: !o.isActive }), o.isActive ? 'Paused' : 'Resumed').then((ok) => ok && reload())}
                    onDelete={() => void run(o.id, () => deleteOffer(o.id), 'Removed').then((ok) => ok && reload())}
                  />
                );
              })}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function EmptySheet({ title, message, action }: { title: string; message: string; action?: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[28px] bg-docket-surface text-docket-ink ring-1 ring-docket-line">
      <div className="grid justify-items-center gap-2 px-6 py-14 text-center">
        <Ticket size={28} className="text-docket-inksoft/70" />
        <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
        <p className="max-w-[38ch] text-[13px] leading-relaxed text-docket-inksoft">{message}</p>
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}

function OfferRow({
  offer,
  target,
  menuPrice,
  dish,
  canManage,
  busy,
  locked,
  onToggle,
  onDelete,
}: {
  offer: DishOffer;
  target: string;
  menuPrice: string | null;
  dish: Dish | undefined;
  canManage: boolean;
  busy: boolean;
  locked: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="animate-rise border-t border-dashed border-docket-line first:border-t-0">
      <div className={cx('flex flex-wrap items-center gap-3.5 px-6 py-4', busy && 'opacity-50')}>
        <div className="font-display grid size-14 shrink-0 place-items-center rounded-full ring-1 ring-docket-ink/25">
          <span className="text-[17px] leading-none font-black tnum">
            {offer.percentOff}
            <span className="text-[10px] font-bold">%</span>
          </span>
        </div>
        {dish && <DishImage dish={dish} className="size-11 shrink-0 rounded-full ring-1 ring-docket-line" monogram="text-[13px]" />}
        <div className="min-w-0 flex-1 basis-48">
          <p className="truncate text-[14px] font-bold">{offer.name}</p>
          <p className="mt-0.5 truncate text-[12px] text-docket-inksoft">
            {target}
            {menuPrice && <span className="tnum"> · menu price {menuPrice}</span>}
          </p>
          <p className="mt-0.5 text-[12px] text-docket-inksoft">{offerWhen(offer)}</p>
        </div>
        {canManage && (
          <div className="flex shrink-0 items-center gap-1">
            <Link to={`/admin/offers/${offer.id}`} className={cx(ADMIN_TINY, 'bg-docket-line/70 text-docket-ink')}>
              Edit
            </Link>
            <button type="button" disabled={locked} className={cx(ADMIN_TINY, offer.isActive ? 'bg-docket-line/70 text-docket-ink' : 'bg-mint/16 text-docket-mint')} onClick={onToggle}>
              {offer.isActive ? 'Pause' : 'Resume'}
            </button>
            <Confirm label="Delete" question="Delete this offer? Orders already placed keep their price." confirmLabel="Delete" disabled={locked} onConfirm={onDelete} tone="paper" />
          </div>
        )}
      </div>
    </div>
  );
}
