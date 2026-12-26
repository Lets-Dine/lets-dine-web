import { useMemo } from 'react';
import { fetchPairings } from '../../api/staff';
import { formatMoney } from '../../domain/money';
import type { Dish, Menu } from '../../domain/types';
import { suggest } from '../../domain/upsell';
import { useAsync } from '../../state/useAsync';
import { Plus } from '../icons';
import { CHIP, cx } from '../ui';
import { isOrderable } from './DishOptionsDialog';

/** "Ask about": up to three dishes that sell with what is on the ticket. One tap adds one, like tapping its tile. */
export function AskAbout({ menu, dishIds, busy, onAsk }: { menu: Menu; dishIds: string[]; busy: boolean; onAsk: (dish: Dish) => void }) {
  const pairings = useAsync(() => fetchPairings(), []);
  const ticketKey = dishIds.join(',');
  const picks = useMemo(
    () => (pairings.data ? suggest(ticketKey ? ticketKey.split(',') : [], pairings.data, menu.dishes.filter(isOrderable)) : []),
    [pairings.data, menu.dishes, ticketKey],
  );
  if (picks.length === 0) return null;
  return (
    <div className="no-scrollbar flex items-center gap-2 overflow-x-auto border-b border-hairline px-3 py-2 sm:px-4" role="group" aria-label="Ask about">
      <span className="shrink-0 text-[14px] font-extrabold tracking-tight text-flame-1">Ask about</span>
      {picks.map((d) => (
        <button key={d.id} type="button" disabled={busy} className={cx(CHIP, 'ask-glow shrink-0 bg-surface text-ink')} onClick={() => onAsk(d)}>
          <Plus size={13} /> {d.name} · {formatMoney(d.price, menu.restaurant.currency)}
        </button>
      ))}
    </div>
  );
}
