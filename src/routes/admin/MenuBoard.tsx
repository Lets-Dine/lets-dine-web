import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { moveDish, setDishArchived, updateDish } from '../../api/staff';
import { dishPriceRange, formatMoney } from '../../domain/money';
import type { Dish, MenuCategory } from '../../domain/types';
import { useAuth, useStaff } from '../../state/AuthContext';
import { DishImage, PriceRange } from '../../components/Bits';
import {
  ADMIN_PRIMARY,
  Segmented,
  ADMIN_TINY,
  Confirm,
  INPUT_BOX,
  Select,
  PageTitle,
  Perforation,
  useCommand,
} from '../../components/admin/kit';
import { ChevronLeft, Plate, Search, Sparkle } from '../../components/icons';
import { cx } from '../../components/ui';
import { DragHandle } from '../../components/admin/DragHandle';
import { useDragReorder } from '../../components/admin/useDragReorder';
import { useDashboard } from './AdminLayout';

/**
 * §28. The menu, as the restaurant sees it — styled as the board it is:
 * one printed sheet, categories torn apart by a dashed rule, same paper
 * the till ledger (Payments.tsx) reads off. The two changes that happen
 * daily — a dish selling out, a dish coming back — are one tap from the
 * list. Everything slower lives behind Edit. Archived dishes are hidden
 * by default but never gone: they hold the names and prices that
 * historical orders point at.
 */

type Scope = 'live' | 'unavailable' | 'archived';

export function MenuBoard() {
  const staff = useStaff();
  const { allows } = useAuth();
  const { menu, reloadMenu } = useDashboard();
  const { pending, run } = useCommand();

  const [scope, setScope] = useState<Scope>('live');
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState<string>('all');

  const editable = allows('menu:edit');

  // Combos are managed on their own screen.
  const singles = useMemo(() => menu.dishes.filter((d) => d.kind !== 'COMBO'), [menu.dishes]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return singles.filter((dish) => {
      if (scope === 'archived' ? !dish.isArchived : dish.isArchived) return false;
      if (scope === 'unavailable' && dish.isAvailable) return false;
      if (categoryId !== 'all' && dish.categoryId !== categoryId) return false;
      if (needle && !dish.name.toLowerCase().includes(needle) && !dish.description.toLowerCase().includes(needle))
        return false;
      return true;
    });
  }, [singles, scope, query, categoryId]);

  const grouped = useMemo(() => {
    const byCategory = new Map<string, Dish[]>();
    for (const dish of visible) {
      const list = byCategory.get(dish.categoryId) ?? [];
      list.push(dish);
      byCategory.set(dish.categoryId, list);
    }
    for (const list of byCategory.values()) list.sort((a, b) => a.sortOrder - b.sortOrder);
    return menu.categories
      .map((category) => ({ category, dishes: byCategory.get(category.id) ?? [] }))
      .filter((group) => group.dishes.length > 0);
  }, [visible, menu.categories]);

  const counts = {
    live: singles.filter((d) => !d.isArchived).length,
    unavailable: singles.filter((d) => !d.isArchived && !d.isAvailable).length,
    archived: singles.filter((d) => d.isArchived).length,
  };

  const act = (key: string, action: () => Promise<unknown>, message: string) =>
    void run(key, action, message).then(reloadMenu);

  return (
    <>
      <PageTitle
        title="Menu"
        subtitle={
          staff.branches && staff.branches.length > 1
            ? `${staff.branches.find((b) => b.id === staff.branchId)?.name ?? 'This branch'}'s own menu. Every dish live on the board, one tap from selling out or coming back.`
            : 'Every dish live on the board, one tap from selling out or coming back.'
        }
        action={
          editable && (
            <Link to="/admin/menu/new" className={ADMIN_PRIMARY} data-tour="add-dish">
              Add a dish
            </Link>
          )
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-auto sm:min-w-[28rem]">
          <Segmented
            fill
            label="Which dishes"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'live', label: `On the menu (${counts.live})` },
              { value: 'unavailable', label: `Unavailable (${counts.unavailable})` },
              { value: 'archived', label: `Archived (${counts.archived})` },
            ]}
          />
        </div>

        <label className="relative min-w-[180px] flex-1">
          <span className="sr-only">Search dishes</span>
          <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-ink-4">
            <Search size={16} />
          </span>
          <input
            className={cx(INPUT_BOX, 'pl-10')}
            value={query}
            placeholder="Search dishes"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>

        <Select
          className="w-52"
          aria-label="Filter by category"
          value={categoryId}
          onChange={setCategoryId}
          options={[{ value: 'all', label: 'All categories' }, ...menu.categories.map((c) => ({ value: c.id, label: `${c.emoji} ${c.name}` }))]}
        />
      </div>

      {grouped.length === 0 ? (
        <div className="overflow-hidden rounded-[28px] bg-docket-surface text-docket-ink ring-1 ring-docket-line">
          <div className="grid justify-items-center gap-2 px-6 py-14 text-center">
            <Plate size={28} className="text-docket-inksoft/70" />
            <h3 className="text-[15px] font-semibold tracking-tight">No dishes here</h3>
            <p className="max-w-[38ch] text-[13px] leading-relaxed text-docket-inksoft">
              {scope === 'archived'
                ? 'Nothing has been archived. Archived dishes keep their order history but leave the diner menu.'
                : 'Nothing matches those filters.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid gap-4">
          {grouped.map(({ category, dishes }, n) => (
            <CategorySection
              key={category.id}
              delay={Math.min(n, 6) * 70}
              category={category}
              dishes={dishes}
              currency={menu.restaurant.currency}
              editable={editable}
              pending={pending}
              onToggleAvailable={(dish) =>
                act(
                  dish.id,
                  () => updateDish(staff, dish.id, { isAvailable: !dish.isAvailable }),
                  dish.isAvailable ? `${dish.name} marked unavailable` : `${dish.name} is back on`,
                )
              }
              onToggleFeatured={(dish) =>
                act(
                  dish.id,
                  () => updateDish(staff, dish.id, { isFeatured: !dish.isFeatured }),
                  dish.isFeatured ? `${dish.name} is no longer a staff pick` : `${dish.name} is a staff pick`,
                )
              }
              onMove={(dish, overId) => act(dish.id, () => moveDish(staff, dish.id, overId), `${dish.name} moved`)}
              onArchive={(dish) =>
                act(
                  dish.id,
                  () => setDishArchived(staff, dish.id, !dish.isArchived),
                  dish.isArchived ? `${dish.name} restored` : `${dish.name} archived`,
                )
              }
            />
          ))}
        </div>
      )}
    </>
  );
}

interface GroupProps {
  delay: number;
  category: MenuCategory;
  dishes: Dish[];
  currency: string;
  editable: boolean;
  pending: string | null;
  onToggleAvailable: (dish: Dish) => void;
  onToggleFeatured: (dish: Dish) => void;
  onMove: (dish: Dish, overId: string) => void;
  onArchive: (dish: Dish) => void;
}

function CategorySection({ category, dishes, currency, editable, pending, delay, ...handlers }: GroupProps) {
  // Local to the section, so a dish can only be dropped among its own category's rows.
  const { list, dragId, rowProps, handleProps } = useDragReorder(dishes, (id, overId) => handlers.onMove(dishes.find((d) => d.id === id)!, overId));
  return (
    <div style={{ animationDelay: `${delay}ms` }} className="animate-rise overflow-hidden rounded-[28px] bg-docket-surface text-docket-ink ring-1 ring-docket-line">
      <div className="flex items-baseline justify-between gap-3 px-6 pt-5 pb-4">
        <h3 className="font-display text-[18px] font-black tracking-tight">
          {category.emoji} {category.name}
        </h3>
        <span className="shrink-0 text-[11px] font-bold tracking-wide text-docket-inksoft uppercase">
          {dishes.length} dish{dishes.length === 1 ? '' : 'es'}
        </span>
      </div>
      <Perforation />
      {list.map((dish, index) => (
        <DishRow
          key={dish.id}
          dish={dish}
          index={index}
          delay={delay + 120 + Math.min(index, 8) * 40}
          count={list.length}
          currency={currency}
          editable={editable}
          pending={pending}
          onToggleAvailable={() => handlers.onToggleAvailable(dish)}
          onToggleFeatured={() => handlers.onToggleFeatured(dish)}
          dragging={dragId === dish.id}
          dragProps={rowProps(dish.id)}
          handle={editable && !dish.isArchived ? handleProps(pending === null) : undefined}
          onMove={(offset) => handlers.onMove(dish, list[index + offset].id)}
          onArchive={() => handlers.onArchive(dish)}
        />
      ))}
    </div>
  );
}

function Stamp({ tone, children }: { tone: 'pick' | 'off' | 'offer'; children: React.ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold tracking-wide uppercase',
        tone === 'pick'
          ? 'border-docket-ink/35 text-docket-ink/85'
          : tone === 'offer'
            ? 'border-mint/45 bg-mint/10 text-mint-ink'
            : 'border-docket-berry/45 text-docket-berry',
      )}
    >
      {children}
    </span>
  );
}

function Lead({ to, className, children }: { to?: string; className: string; children: React.ReactNode }) {
  return to ? (
    <Link to={to} className={className}>
      {children}
    </Link>
  ) : (
    <div className={className}>{children}</div>
  );
}

function DishRow({
  dish,
  index,
  delay,
  count,
  currency,
  editable,
  pending,
  onToggleAvailable,
  onToggleFeatured,
  onMove,
  dragging,
  dragProps,
  handle,
  onArchive,
}: {
  dish: Dish;
  index: number;
  delay: number;
  count: number;
  currency: string;
  editable: boolean;
  pending: string | null;
  onToggleAvailable: () => void;
  onToggleFeatured: () => void;
  onMove: (offset: -1 | 1) => void;
  dragging: boolean;
  dragProps: React.ComponentProps<'div'>;
  handle?: React.ComponentProps<'span'>;
  onArchive: () => void;
}) {
  const busy = pending === dish.id;
  const off = !dish.isAvailable && !dish.isArchived;

  return (
    <div
      style={{ animationDelay: `${delay}ms` }}
      className={cx('animate-rise border-t border-dashed border-docket-line first:border-t-0', dragging && 'bg-flame-2/10 ring-1 ring-flame-2/40 ring-inset [&>*]:invisible')}
      {...dragProps}
    >
    <div className={cx('group flex flex-wrap items-center gap-3.5 px-6 py-4', busy && 'opacity-50')}>
      {handle && <DragHandle {...handle} className="[@media(hover:hover)]:-mr-3.5 [@media(hover:hover)]:group-hover:mr-0" />}
      {/* The photo and name open the dish, so editing is one click on the row, not a hunt for the button. */}
      <Lead {...(editable ? { to: `/admin/menu/${dish.id}` } : {})} className="group flex min-w-0 flex-1 basis-45 items-center gap-3.5 rounded-lg">
      <DishImage dish={dish} className="size-11 shrink-0 rounded-full ring-1 ring-docket-line" monogram="text-[13px]" />

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={cx('truncate text-[14px] font-bold', editable && 'underline-offset-4 group-hover:underline')}>{dish.name}</span>
          {dish.isFeatured && (
            <Stamp tone="pick">
              <Sparkle size={9} /> Pick
            </Stamp>
          )}
          {((dish.listPrice !== undefined && dish.listPrice > dish.price) ||
            dish.variants.some((v) => !v.isArchived && v.listPrice !== undefined && v.listPrice > v.price)) && (
            <Stamp tone="offer">Offer</Stamp>
          )}
          {off && <Stamp tone="off">Off</Stamp>}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-docket-inksoft">
          <span className="tnum">
            {dish.stats.avgRating !== null
              ? `${dish.stats.avgRating.toFixed(1)} ★ (${dish.stats.ratingCount})`
              : 'No ratings yet'}
          </span>
          <span aria-hidden className="hidden sm:inline">
            ·
          </span>
          <span className="hidden tnum sm:inline">{dish.stats.orders30d} orders / 30d</span>
        </div>
      </div>
      </Lead>

      {dish.variants.some((v) => !v.isArchived) ? (
        <PriceRange {...dishPriceRange(dish)} currency={currency} className="font-display shrink-0 text-[17px] font-black" />
      ) : (
        <span className="font-display shrink-0 text-[17px] font-black tnum">{formatMoney(dish.price, currency)}</span>
      )}

      {editable ? (
        <div className="flex shrink-0 items-center gap-1">
          {!dish.isArchived && (
            <>
              <div className="mr-0.5 hidden items-center gap-0.5 sm:flex">
                <button
                  type="button"
                  aria-label={`Move ${dish.name} up`}
                  disabled={index === 0 || pending !== null}
                  className={cx(ADMIN_TINY, 'px-1.5 text-docket-inksoft hover:text-docket-ink')}
                  onClick={() => onMove(-1)}
                >
                  <span className="rotate-90">
                    <ChevronLeft size={15} />
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Move ${dish.name} down`}
                  disabled={index === count - 1 || pending !== null}
                  className={cx(ADMIN_TINY, 'px-1.5 text-docket-inksoft hover:text-docket-ink')}
                  onClick={() => onMove(1)}
                >
                  <span className="-rotate-90">
                    <ChevronLeft size={15} />
                  </span>
                </button>
              </div>

              <button
                type="button"
                disabled={pending !== null}
                className={cx(ADMIN_TINY, dish.isAvailable ? 'bg-docket-line/70 text-docket-ink' : 'bg-mint/16 text-docket-mint')}
                onClick={onToggleAvailable}
              >
                {dish.isAvailable ? 'Mark unavailable' : 'Put back on'}
              </button>

              <button
                type="button"
                disabled={pending !== null}
                className={cx(ADMIN_TINY, 'hidden text-docket-inksoft hover:text-docket-ink lg:inline-flex')}
                onClick={onToggleFeatured}
              >
                {dish.isFeatured ? 'Unpick' : 'Staff pick'}
              </button>
            </>
          )}

          <Link to={`/admin/menu/${dish.id}`} className={cx(ADMIN_TINY, 'bg-docket-line/70 text-docket-ink')}>
            Edit
          </Link>

          {dish.isArchived ? (
            <button
              type="button"
              disabled={pending !== null}
              className={cx(ADMIN_TINY, 'text-docket-mint')}
              onClick={onArchive}
            >
              Restore
            </button>
          ) : (
            <Confirm
              label="Archive"
              question="Archive it?"
              confirmLabel="Archive"
              disabled={pending !== null}
              onConfirm={onArchive}
              tone="paper"
            />
          )}
        </div>
      ) : (
        <span className="rounded-lg bg-docket-line/60 px-2.5 py-1 text-[12px] text-docket-inksoft">View only</span>
      )}
    </div>
    </div>
  );
}
