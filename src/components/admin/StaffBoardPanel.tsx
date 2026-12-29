import { useState } from 'react';
import { fetchStaffBoard } from '../../api/staff';
import type { StaffBoard, StaffBoardPeriod } from '../../api/live-admin';
import { useAsync } from '../../state/useAsync';
import { DISPLAY, cx } from '../ui';
import { HelpTip } from './HelpTip';
import { Loading, Segmented } from './kit';

const PERIODS = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
] as const;

/** What each label means, in plain words for someone mid-shift. */
const HELP = {
  board: "Who's doing best at this branch. Today starts fresh at midnight; This week starts on Sunday.",
  orders: "How many orders you took. Adding a dish to someone else's order counts too.",
  suggestions: 'How many dishes you added from the "Ask about" suggestions while taking an order. Two plates count as two.',
};

/**
 * The team's own race, shown to everyone on shift: who took the most orders and who sold the most suggested
 * dishes. Top three plus where the viewer stands — never the full ranking, so nobody is shown up as last.
 */
export function StaffBoardPanel({ memberId, refreshKey }: { memberId: string; refreshKey: string }) {
  const [period, setPeriod] = useState<StaffBoardPeriod>('today');
  const boards = useAsync(() => fetchStaffBoard(period), [period, refreshKey]);
  // Worded from the board on screen, which during a switch is still the previous period's.
  const when = boards.data?.period === 'week' ? 'this week' : 'today';
  const switching = boards.loading && boards.data?.period !== period;

  return (
    <section aria-label="Top staff" className="mb-14 animate-rise">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-hairline pt-8">
        <div className="flex items-center gap-1">
          <h2 className={cx(DISPLAY, 'text-[24px]')}>Top staff</h2>
          <HelpTip label="Top staff" text={HELP.board} />
        </div>
        <Segmented label="Period" value={period} onChange={setPeriod} options={PERIODS} />
      </div>
      {boards.loading && !boards.data ? (
        <Loading label="Counting the team…" compact />
      ) : !boards.data ? (
        <p className="text-[14px] text-ink-3">The board could not be loaded right now.</p>
      ) : (
        <div aria-busy={switching} className={cx('grid gap-x-12 gap-y-8 transition-opacity duration-200 sm:grid-cols-2', switching && 'opacity-50')}>
          <Race
            title="Most orders"
            help={HELP.orders}
            board={boards.data.orders}
            memberId={memberId}
            unit={['order', 'orders']}
            empty={`No orders taken yet ${when}. The first one leads.`}
            join="Take an order to get on the board."
          />
          <Race
            title="Most suggestions sold"
            help={HELP.suggestions}
            board={boards.data.suggestions}
            memberId={memberId}
            unit={['suggestion', 'suggestions']}
            empty={`No suggested dishes sold yet ${when}. Offer one with the next order.`}
            join="Sell a suggested dish to get on the board."
          />
        </div>
      )}
    </section>
  );
}

function Race({
  title,
  help,
  board,
  memberId,
  unit,
  empty,
  join,
}: {
  title: string;
  help: string;
  board: StaffBoard;
  memberId: string;
  unit: [string, string];
  empty: string;
  join: string;
}) {
  const count = (n: number) => `${n} ${n === 1 ? unit[0] : unit[1]}`;
  const { rank, behindBy } = board.me;

  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center gap-0.5">
        <h3 className="text-[14px] font-semibold text-ink-2">{title}</h3>
        <HelpTip label={title} text={help} />
      </div>
      {board.top.length === 0 ? (
        <p className="text-[14px] text-ink-3">{empty}</p>
      ) : (
        <>
          <ol className="grid gap-1">
            {board.top.map((entry) => {
              const mine = entry.memberId === memberId;
              return (
                <li key={entry.memberId} className={cx('flex items-center gap-3 rounded-xl px-3 py-2.5', mine && 'bg-flame-2/12')}>
                  <span className="w-5 shrink-0 text-[13px] font-semibold tnum text-ink-4">{entry.rank}</span>
                  <span className="min-w-0 flex-1 truncate text-[14.5px] font-semibold">
                    {entry.name}
                    {mine && <span className="ml-1.5 font-normal text-ink-4">(you)</span>}
                  </span>
                  <span className="shrink-0 text-[14.5px] font-bold tnum" aria-label={count(entry.value)}>
                    {entry.value}
                  </span>
                </li>
              );
            })}
          </ol>
          <p className={cx('mt-3 px-3 text-[13px]', rank === 1 ? 'font-semibold text-flame-1' : 'text-ink-3')}>
            {rank === 1
              ? "You're leading."
              : rank !== null && behindBy !== null
                ? `You're #${rank}, ${count(behindBy)} behind the next place.`
                : join}
          </p>
        </>
      )}
    </div>
  );
}
