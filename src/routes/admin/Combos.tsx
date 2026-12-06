import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { type Combo, fetchCombos, partsTotal, updateCombo } from '../../api/combos';
import { setDishArchived } from '../../api/staff';
import { DishImage } from '../../components/Bits';
import { ADMIN_PRIMARY, ADMIN_TINY, Confirm, INPUT_BOX, PageTitle, Perforation, Segmented, useCommand } from '../../components/admin/kit';
import { Layers, Search } from '../../components/icons';
import { cx } from '../../components/ui';
import { comboSlots, comboSummary } from '../../domain/combo';
import { formatMoney } from '../../domain/money';
import { can } from '../../domain/permissions';
import { useStaff } from '../../state/AuthContext';
import { useAsync } from '../../state/useAsync';
import { useDashboard } from './AdminLayout';

/**
 * Combo offers, laid out like the menu board: one printed sheet per category, a row per combo, the daily switch (selling out,
 * coming back) one tap away and everything slower behind Edit. A combo is a dish to the till, the bill and the reports; what
 * makes it a combo is the dishes inside, so those are what each row leads with.
 */

type Scope = 'live' | 'unavailable' | 'archived';

export function Combos() {
  const staff = useStaff();
  const { menu, reloadMenu } = useDashboard();
  const editable = can(staff.role, 'menu:edit');
  const currency = menu.restaurant.currency;
  const { pending, run } = useCommand();

  const [version, setVersion] = useState(0);
  const list = useAsync(() => fetchCombos(), [version]);
  const [scope, setScope] = useState<Scope>('live');
  const [query, setQuery] = useState('');

  // The till sells combos off the menu, so every change here reloads it too.
  const act = (key: string, action: () => Promise<unknown>, message: string) =>
    void run(key, action, message).then(() => {
      setVersion((v) => v + 1);
      reloadMenu();
    });

  const all = useMemo(() => list.data ?? [], [list.data]);
  const counts = {
    live: all.filter((c) => !c.isArchived).length,
    unavailable: all.filter((c) => !c.isArchived && !c.isAvailable).length,
    archived: all.filter((c) => c.isArchived).length,
  };

  const grouped = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const visible = all.filter((c) => {
      if (scope === 'archived' ? !c.isArchived : c.isArchived) return false;
      if (scope === 'unavailable' && c.isAvailable) return false;
      return !needle || c.name.toLowerCase().includes(needle) || c.components.some((p) => p.name.toLowerCase().includes(needle));
    });
    return menu.categories
      .map((category) => ({ category, combos: visible.filter((c) => c.categoryId === category.id) }))
      .filter((group) => group.combos.length > 0);
  }, [all, scope, query, menu.categories]);

  return (
    <>
      <PageTitle
        title="Combo offers"
        subtitle="Bundle dishes you already sell into one price. It rings up as a single dish; the kitchen and bar each get their share."
        action={
          editable && (
            <Link to="/admin/combos/new" className={ADMIN_PRIMARY}>
              Add a combo
            </Link>
          )
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Segmented
          label="Which combos"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'live', label: `On the menu (${counts.live})` },
            { value: 'unavailable', label: `Unavailable (${counts.unavailable})` },
            { value: 'archived', label: `Archived (${counts.archived})` },
          ]}
        />
        <label className="relative min-w-[180px] flex-1">
          <span className="sr-only">Search combos</span>
          <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-ink-4">
            <Search size={16} />
          </span>
          <input className={cx(INPUT_BOX, 'pl-10')} value={query} placeholder="Search by combo or dish" onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>

      {list.error ? (
        <Empty title="Couldn't read the combos" message={list.error.message} />
      ) : list.loading && !list.data ? (
        <Empty title="Reading the combos…" message="" />
      ) : grouped.length === 0 ? (
        <Empty
          title={all.length === 0 ? 'No combos yet' : 'No combos here'}
          message={
            all.length === 0
              ? 'A momo with a drink, a thali with a dessert — add one and the till can sell it as a single item.'
              : scope === 'archived'
                ? 'Nothing has been archived. Archived combos keep their order history but leave the diner menu.'
                : 'Nothing matches those filters.'
          }
          action={
            editable && all.length === 0 ? (
              <Link to="/admin/combos/new" className={ADMIN_PRIMARY}>
                Add a combo
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4">
          {grouped.map(({ category, combos }, n) => (
            <div key={category.id} style={{ animationDelay: `${Math.min(n, 6) * 70}ms` }} className="animate-rise overflow-hidden rounded-[28px] bg-docket-surface text-docket-ink ring-1 ring-docket-line">
              <div className="flex items-baseline justify-between gap-3 px-6 pt-5 pb-4">
                <h3 className="font-display text-[18px] font-black tracking-tight">
                  {category.emoji} {category.name}
                </h3>
                <span className="shrink-0 text-[11px] font-bold tracking-wide text-docket-inksoft uppercase">
                  {combos.length} combo{combos.length === 1 ? '' : 's'}
                </span>
              </div>
              <Perforation />
              {combos.map((combo) => (
                <ComboRow
                  key={combo.id}
                  combo={combo}
                  currency={currency}
                  editable={editable}
                  busy={pending === combo.id}
                  locked={pending !== null}
                  onToggleAvailable={() =>
                    act(combo.id, () => updateCombo(combo.id, { isAvailable: !combo.isAvailable }), combo.isAvailable ? `${combo.name} marked unavailable` : `${combo.name} is back on`)
                  }
                  onArchive={() => act(combo.id, () => setDishArchived(staff, combo.id, !combo.isArchived), combo.isArchived ? `${combo.name} restored` : `${combo.name} archived`)}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Empty({ title, message, action }: { title: string; message: string; action?: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[28px] bg-docket-surface text-docket-ink ring-1 ring-docket-line">
      <div className="grid justify-items-center gap-2 px-6 py-14 text-center">
        <Layers size={28} className="text-docket-inksoft/70" />
        <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
        {message && <p className="max-w-[38ch] text-[13px] leading-relaxed text-docket-inksoft">{message}</p>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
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

function Stamp({ tone, children }: { tone: 'off' | 'wait'; children: React.ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold tracking-wide uppercase',
        tone === 'wait' ? 'border-docket-ink/35 text-docket-ink/85' : 'border-docket-berry/45 text-docket-berry',
      )}
    >
      {children}
    </span>
  );
}

function ComboRow({
  combo,
  currency,
  editable,
  busy,
  locked,
  onToggleAvailable,
  onArchive,
}: {
  combo: Combo;
  currency: string;
  editable: boolean;
  busy: boolean;
  locked: boolean;
  onToggleAvailable: () => void;
  onArchive: () => void;
}) {
  const saves = partsTotal(combo.components) - combo.price;
  // Unavailable because a dish inside is out: the switch can't fix that, so name the dish instead of offering it.
  // A slot of alternatives only holds it back once none of its options can be made.
  const waitingOn = comboSlots(combo.components)
    .filter((options) => options.every((p) => p.isAvailable === false))
    .map((options) => options.map((p) => p.name).join(' or '));
  const off = !combo.isAvailable && !combo.isArchived;

  return (
    <div className="animate-rise border-t border-dashed border-docket-line first:border-t-0">
      <div className={cx('group flex flex-wrap items-center gap-3.5 px-6 py-4', busy && 'opacity-50')}>
        <Lead {...(editable ? { to: `/admin/combos/${combo.id}` } : {})} className="group flex min-w-0 flex-1 basis-45 items-center gap-3.5 rounded-lg">
          <DishImage dish={combo} className="size-11 shrink-0 rounded-full ring-1 ring-docket-line" monogram="text-[13px]" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={cx('truncate text-[14px] font-bold', editable && 'underline-offset-4 group-hover:underline')}>{combo.name}</span>
              {!combo.isArchived && waitingOn.length > 0 ? <Stamp tone="wait">Waiting on {waitingOn.join(', ')}</Stamp> : off && <Stamp tone="off">Off</Stamp>}
            </div>
            <p className="mt-0.5 truncate text-[12px] text-docket-inksoft">{comboSummary(combo.components)}</p>
          </div>
        </Lead>

        <div className="shrink-0 text-right">
          <span className="font-display block text-[17px] font-black tnum">{formatMoney(combo.price, currency)}</span>
          {saves > 0 && <span className="block text-[11.5px] text-docket-inksoft tnum">Saves {formatMoney(saves, currency)}</span>}
        </div>

        {editable ? (
          <div className="flex shrink-0 items-center gap-1">
            {!combo.isArchived && waitingOn.length === 0 && (
              <button
                type="button"
                disabled={locked}
                className={cx(ADMIN_TINY, combo.isAvailable ? 'bg-docket-line/70 text-docket-ink' : 'bg-mint/16 text-docket-mint')}
                onClick={onToggleAvailable}
              >
                {combo.isAvailable ? 'Mark unavailable' : 'Put back on'}
              </button>
            )}
            <Link to={`/admin/combos/${combo.id}`} className={cx(ADMIN_TINY, 'bg-docket-line/70 text-docket-ink')}>
              Edit
            </Link>
            {combo.isArchived ? (
              <button type="button" disabled={locked} className={cx(ADMIN_TINY, 'text-docket-mint')} onClick={onArchive}>
                Restore
              </button>
            ) : (
              <Confirm label="Archive" question="Archive it?" confirmLabel="Archive" disabled={locked} onConfirm={onArchive} tone="paper" />
            )}
          </div>
        ) : (
          <span className="rounded-lg bg-docket-line/60 px-2.5 py-1 text-[12px] text-docket-inksoft">View only</span>
        )}
      </div>
    </div>
  );
}
