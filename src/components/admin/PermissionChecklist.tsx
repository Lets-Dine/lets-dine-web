import { useId, useState } from 'react';
import { PERMISSION_GROUPS } from '../../domain/permissions';
import type { Permission } from '../../domain/permissions';
import { Check, ChevronDown } from '../icons';
import { cx } from '../ui';

type Tag = 'Extra' | 'Removed';

/**
 * Everything a person or a role may do, in the groups people think in, as a list of collapsed groups: a header with how
 * many are on ("3 of 5") opens to its rows. Six headers fit on a phone; the full list never has to be scrolled to find
 * one thing.
 *
 * `value` is what is ticked now. Given `base` (what the role alone would grant), a row that differs from it is tagged
 * "Extra" or "Removed", and a group that holds any such row starts open and says "2 changed" in words, so a per-person
 * tweak is found without opening anything. `locked` marks a row that cannot be switched to its opposite: the editor may
 * not hand out what they do not hold themselves.
 */
export function PermissionChecklist({
  value,
  onToggle,
  base,
  locked,
  disabled = false,
}: {
  value: ReadonlySet<Permission>;
  onToggle: (permission: Permission, on: boolean) => void;
  base?: ReadonlySet<Permission>;
  locked?: (permission: Permission, on: boolean) => boolean;
  disabled?: boolean;
}) {
  const uid = useId();
  const tagOf = (permission: Permission): Tag | null => {
    if (!base) return null;
    const on = value.has(permission);
    return on && !base.has(permission) ? 'Extra' : !on && base.has(permission) ? 'Removed' : null;
  };

  const groups = PERMISSION_GROUPS.map((group) => ({
    ...group,
    on: group.items.filter((i) => value.has(i.permission)).length,
    changed: group.items.filter((i) => tagOf(i.permission)).length,
  }));

  // Only what already differs opens by itself; the rest waits to be asked for.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(groups.filter((g) => g.changed > 0).map((g) => g.label)));
  const allOpen = open.size === groups.length;
  const flip = (label: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });

  return (
    <div>
      <div className="mb-1 flex justify-end">
        <button
          type="button"
          className="rounded-md px-2 py-1 text-[13px] font-semibold text-ink-3 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame"
          onClick={() => setOpen(allOpen ? new Set() : new Set(groups.map((g) => g.label)))}
        >
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>
      </div>

      <div className="border-t border-hairline">
        {groups.map((group, g) => {
          const isOpen = open.has(group.label);
          const panelId = `${uid}-panel-${g}`;
          const headId = `${uid}-head-${g}`;
          const canAll = group.items.some((i) => !value.has(i.permission) && !disabled && !locked?.(i.permission, false));
          const canNone = group.items.some((i) => value.has(i.permission) && !disabled && !locked?.(i.permission, true));
          return (
            <section key={group.label} className="border-b border-hairline">
              <h3 id={headId}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => flip(group.label)}
                  className="flex min-h-12 w-full items-center gap-3 py-2 text-left transition-colors hover:text-flame-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame"
                >
                  <ChevronDown
                    size={16}
                    className={cx('shrink-0 text-ink-3 transition-transform duration-200 motion-reduce:transition-none', isOpen ? 'rotate-0' : '-rotate-90')}
                  />
                  <span className="min-w-0 flex-1 text-[15.5px] font-semibold">{group.label}</span>
                  {group.changed > 0 && (
                    <span className="shrink-0 rounded-full bg-gold/12 px-2.5 py-0.5 text-[12px] font-semibold text-gold ring-1 ring-gold/30 ring-inset">
                      {group.changed} changed
                    </span>
                  )}
                  <span className="shrink-0 text-[13.5px] text-ink-3 tnum">
                    {group.on} of {group.items.length}
                  </span>
                </button>
              </h3>

              {isOpen && (
                <div id={panelId} role="group" aria-labelledby={headId} className="@container pb-3 pl-7">
                  <div className="mb-1 flex gap-1">
                    <button
                      type="button"
                      disabled={!canAll}
                      className="rounded-md px-2 py-1 text-[13px] font-semibold text-ink-3 transition-colors enabled:hover:text-ink disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame"
                      onClick={() => {
                        for (const i of group.items) if (!value.has(i.permission) && !locked?.(i.permission, false)) onToggle(i.permission, true);
                      }}
                    >
                      Select all<span className="sr-only"> in {group.label}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canNone}
                      className="rounded-md px-2 py-1 text-[13px] font-semibold text-ink-3 transition-colors enabled:hover:text-ink disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame"
                      onClick={() => {
                        for (const i of group.items) if (value.has(i.permission) && !locked?.(i.permission, true)) onToggle(i.permission, false);
                      }}
                    >
                      Clear<span className="sr-only"> {group.label}</span>
                    </button>
                  </div>

                  <ul className="grid gap-x-8 @lg:grid-cols-2">
                    {group.items.map(({ permission, label, hint }) => {
                      const on = value.has(permission);
                      const stuck = disabled || (locked?.(permission, on) ?? false);
                      const tag = tagOf(permission);
                      return (
                        <li key={permission}>
                          <label
                            title={stuck && !disabled ? 'You do not hold this permission yourself, so you cannot give it to others.' : undefined}
                            className={cx('flex items-start gap-3 border-t border-dashed border-hairline py-2.5', disabled ? 'cursor-default' : stuck ? 'cursor-not-allowed opacity-50' : 'cursor-pointer')}
                          >
                            <input type="checkbox" className="peer sr-only" checked={on} disabled={stuck} onChange={(e) => onToggle(permission, e.target.checked)} />
                            <span
                              aria-hidden
                              className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md text-transparent ring-1 ring-hairline-strong ring-inset transition-colors duration-200 peer-checked:bg-flame peer-checked:text-white peer-checked:ring-flame peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-flame"
                            >
                              <Check size={12} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[14px] leading-snug font-semibold">
                                {label}
                                {stuck && !disabled && <span className="sr-only"> (you cannot give this permission)</span>}
                              </span>
                              {hint && <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-3">{hint}</span>}
                            </span>
                            {tag && (
                              <span
                                className={cx(
                                  'mt-0.5 shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ring-1 ring-inset',
                                  tag === 'Extra' ? 'bg-mint/12 text-mint ring-mint/30' : 'bg-berry/10 text-berry ring-berry/25',
                                )}
                              >
                                {tag}
                              </span>
                            )}
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
