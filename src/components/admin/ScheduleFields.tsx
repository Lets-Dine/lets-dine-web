import { DAYS, clock } from '../../domain/offerSchedule';
import type { ScheduleValue } from '../../domain/offerSchedule';
import { cx } from '../ui';
import { DatePicker } from './DatePicker';
import { Field, Select } from './kit';

const SLOTS = Array.from({ length: 49 }, (_, i) => ({ value: String(i * 30), label: clock(i * 30) }));

export function ScheduleFields({ value, onChange }: { value: ScheduleValue; onChange: (next: ScheduleValue) => void }) {
  const set = (patch: Partial<ScheduleValue>) => onChange({ ...value, ...patch });
  const toggleDay = (d: number) => set({ days: value.days.includes(d) ? value.days.filter((x) => x !== d) : [...value.days, d].sort() });
  return (
    <div className="space-y-4">
      <div>
        <span className="mb-1.5 block text-[12.5px] font-medium text-ink-3">Days (none chosen means every day)</span>
        <div className="flex flex-wrap gap-1.5">
          {DAYS.map((label, d) => (
            <button
              key={label}
              type="button"
              aria-pressed={value.days.includes(d)}
              onClick={() => toggleDay(d)}
              className={cx('h-9 rounded-full px-3.5 text-[13px] font-semibold ring-1 ring-hairline', value.days.includes(d) ? 'bg-ink text-bg' : 'text-ink-3 hover:text-ink')}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="From" className="w-32">
          <Select value={String(value.startMinute)} onChange={(v) => set({ startMinute: Number(v) })} options={SLOTS.slice(0, 48)} />
        </Field>
        <Field label="Until" className="w-32">
          <Select value={String(value.endMinute)} onChange={(v) => set({ endMinute: Number(v) })} options={SLOTS.slice(1)} />
        </Field>
        <Field label="First day (optional)" className="w-44">
          <DatePicker compact value={value.startsOn} onChange={(v) => set({ startsOn: v })} aria-label="First day" />
        </Field>
        <Field label="Last day (optional)" className="w-44">
          <DatePicker compact value={value.endsOn} onChange={(v) => set({ endsOn: v })} aria-label="Last day" />
        </Field>
      </div>
    </div>
  );
}
