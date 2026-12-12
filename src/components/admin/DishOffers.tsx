import { useState } from 'react';
import { addOffer, deleteOffer, fetchOffers, updateOffer } from '../../api/offers';
import { EVERY_DAY_ALL_DAY, offerWhen, scheduleValid } from '../../domain/offerSchedule';
import type { ScheduleValue } from '../../domain/offerSchedule';
import { cx } from '../ui';
import { ADMIN_GHOST, ADMIN_PRIMARY, Confirm, Field, Loading, Segmented, Select, TextInput, useCommand } from './kit';
import { ScheduleFields } from './ScheduleFields';
import { useAsync } from '../../state/useAsync';

/**
 * A dish's scheduled offers: a percentage off on the days and hours chosen. The lower price is what the diner sees and what the
 * order charges, on the branch's clock; the manual bill discount still applies on top. Lives in the dish editor, so an offer is
 * always set where the dish's price is.
 */
export function DishOffers({ dishId, canEdit }: { dishId: string; canEdit: boolean }) {
  const { run, pending } = useCommand();
  const [version, setVersion] = useState(0);
  // The endpoint lists the whole branch; this dish's are the ones that name it.
  const list = useAsync(() => fetchOffers().then((all) => all.filter((o) => o.dishIds.includes(dishId))), [dishId, version]);
  const [adding, setAdding] = useState(false);
  const reload = () => setVersion((v) => v + 1);
  const rows = list.data ?? [];

  return (
    <div className="grid gap-4">
      {list.loading && !list.data && <Loading label="Reading the offers…" compact />}
      {list.error && <p className="text-[13.5px] text-ink-3">Couldn't read the offers: {list.error.message}</p>}
      {list.data && rows.length === 0 && !adding && (
        <p className="text-[14px] text-ink-3">No offers on this dish. Add one for a happy hour or a lunch discount and it runs on its own schedule.</p>
      )}

      {rows.length > 0 && (
        <ul className="border-t border-hairline">
          {rows.map((o) => (
            <li key={o.id} className={cx('border-b border-hairline py-3.5 last:border-0', !o.isActive && 'opacity-60')}>
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                <span className="min-w-0">
                  <span className="block text-[14.5px] font-semibold">{o.name}</span>
                  <span className="block text-[12.5px] text-ink-3">{offerWhen(o)}</span>
                  {!o.isActive && <span className="block text-[12.5px] text-ink-4">Paused</span>}
                </span>
                <span className="text-[15px] font-semibold tnum">{o.percentOff}% off</span>
              </div>
              {canEdit && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    className="rounded-lg px-2.5 py-1 text-[12.5px] font-semibold text-ink-3 hover:text-ink"
                    disabled={pending !== null}
                    onClick={() => void run(`pause-${o.id}`, () => updateOffer(o.id, { isActive: !o.isActive }), o.isActive ? 'Paused' : 'Resumed').then((ok) => ok && reload())}
                  >
                    {o.isActive ? 'Pause' : 'Resume'}
                  </button>
                  <Confirm label="Delete" question="Delete this offer? Orders already placed keep their price." confirmLabel="Delete" disabled={pending !== null} onConfirm={() => void run(`del-${o.id}`, () => deleteOffer(o.id), 'Removed').then((ok) => ok && reload())} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {canEdit && !adding && (
        <div>
          <button type="button" className={ADMIN_GHOST} onClick={() => setAdding(true)}>
            Add an offer
          </button>
        </div>
      )}
      {adding && (
        <OfferForm
          dishId={dishId}
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
    </div>
  );
}

/**
 * The offer form. With `dishId` it is for that dish alone; without, it also asks what the offer covers: one dish, or a whole category.
 */
export function OfferForm({
  dishId,
  dishes = [],
  categories = [],
  onCancel,
  onSaved,
}: {
  dishId?: string;
  dishes?: { id: string; name: string }[];
  categories?: { id: string; name: string }[];
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { run, busy } = useCommand();
  const [target, setTarget] = useState<'dish' | 'category'>('dish');
  const [targetId, setTargetId] = useState('');
  const [name, setName] = useState('');
  const [percent, setPercent] = useState('');
  const [schedule, setSchedule] = useState<ScheduleValue>(EVERY_DAY_ALL_DAY);

  const percentOff = Number(percent);
  const valid = name.trim() && (dishId || targetId) && Number.isInteger(percentOff) && percentOff >= 1 && percentOff <= 99 && scheduleValid(schedule);

  const save = async () => {
    const ok = await run(
      'save',
      () =>
        addOffer({
          name: name.trim(),
          dishIds: dishId ? [dishId] : target === 'dish' ? [targetId] : [],
          categoryId: dishId || target === 'dish' ? null : targetId,
          percentOff,
          days: schedule.days,
          startMinute: schedule.startMinute,
          endMinute: schedule.endMinute,
          startsOn: schedule.startsOn || null,
          endsOn: schedule.endsOn || null,
        }),
      'Offer added',
    );
    if (ok) onSaved();
  };

  return (
    <form
      className="space-y-4 rounded-2xl border border-hairline p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
        <Field label="Name">
          <TextInput value={name} onChange={setName} maxLength={120} autoFocus placeholder="Happy hour" />
        </Field>
        <Field label="Percent off">
          <TextInput value={percent} onChange={setPercent} inputMode="numeric" maxLength={2} placeholder="20" />
        </Field>
      </div>
      {!dishId && (
        <div className="flex flex-wrap items-end gap-3">
          <Segmented
            label="Applies to"
            value={target}
            onChange={(next) => {
              setTarget(next);
              setTargetId('');
            }}
            options={[
              { value: 'dish', label: 'One dish' },
              { value: 'category', label: 'A category' },
            ]}
          />
          <Field label={target === 'dish' ? 'Dish' : 'Category'} className="min-w-56 flex-1">
            <Select value={targetId} onChange={setTargetId} placeholder="Choose…" options={(target === 'dish' ? dishes : categories).map((x) => ({ value: x.id, label: x.name }))} />
          </Field>
        </div>
      )}
      <ScheduleFields value={schedule} onChange={setSchedule} />
      <p className="text-[12.5px] text-ink-3">Times are the branch's clock. For an offer that runs past midnight, add two. If two offers cover the dish at once, the bigger discount applies.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={ADMIN_PRIMARY} disabled={busy || !valid}>
          {busy ? 'Saving…' : 'Add offer'}
        </button>
        <button type="button" className={ADMIN_GHOST} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
