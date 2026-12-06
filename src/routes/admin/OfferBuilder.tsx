import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  type DishOffer,
  addOffer,
  fetchOffers,
  updateOffer,
} from "../../api/offers";
import { DishImage } from "../../components/Bits";
import { ScheduleFields } from "../../components/admin/ScheduleFields";
import { useUnsavedGuard } from "../../components/admin/UnsavedGuard";
import {
  ADMIN_GHOST,
  ADMIN_PRIMARY,
  Field,
  INPUT_BOX,
  Loading,
  Segmented,
  TextInput,
  useCommand,
} from "../../components/admin/kit";
import { Check, ChevronLeft, Search } from "../../components/icons";
import { DISPLAY, cx } from "../../components/ui";
import {
  EVERY_DAY_ALL_DAY,
  offerWhen,
  scheduleValid,
} from "../../domain/offerSchedule";
import type { ScheduleValue } from "../../domain/offerSchedule";
import { formatMoney } from "../../domain/money";
import { can } from "../../domain/permissions";
import { useStaff } from "../../state/AuthContext";
import { useAsync } from "../../state/useAsync";
import { useDashboard } from "./AdminLayout";

const QUICK = [10, 15, 20, 25, 30, 50];

const chip = (on: boolean) =>
  cx(
    "inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-[color,background-color,scale] duration-200 active:scale-95",
    on
      ? "bg-flame text-white shadow-flame"
      : "bg-surface-2 text-ink-2 ring-1 ring-hairline ring-inset hover:bg-surface-3",
  );

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-hairline py-9 first:border-t-0 first:pt-0">
      <h2 className={cx(DISPLAY, "text-[24px]")}>{title}</h2>
      {hint && (
        <p className="mt-1.5 max-w-[56ch] text-[14px] leading-relaxed text-ink-3">
          {hint}
        </p>
      )}
      <div className="mt-6">{children}</div>
    </section>
  );
}

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

/** Loads the offer to edit, then hands a settled one to the builder so its draft starts from what is saved. */
export function OfferBuilder() {
  const { offerId } = useParams();
  const isNew = offerId === "new";
  const list = useAsync(
    () => (isNew ? Promise.resolve([] as DishOffer[]) : fetchOffers()),
    [offerId],
  );

  if (!isNew && !list.data) {
    return list.error ? (
      <p className="py-16 text-center text-[14px] text-ink-3">
        Couldn't read this offer: {list.error.message}
      </p>
    ) : (
      <Loading label="Reading the offer…" />
    );
  }
  const existing = isNew
    ? null
    : (list.data?.find((o) => o.id === offerId) ?? null);
  if (!isNew && !existing)
    return (
      <p className="py-16 text-center text-[14px] text-ink-3">
        That offer is no longer here.{" "}
        <Link to="/admin/offers" className="font-semibold text-flame-1">
          Back to offers
        </Link>
      </p>
    );
  return <Builder key={existing?.id ?? "new"} existing={existing} />;
}

/** Where an offer is made or changed: what it covers, how much comes off, and when it runs, with the result shown as the diner will see it. */
function Builder({ existing }: { existing: DishOffer | null }) {
  const isNew = existing === null;
  const staff = useStaff();
  const { menu, reloadMenu } = useDashboard();
  const { busy, run } = useCommand();
  const canEdit = can(staff.role, "menu:edit");
  const currency = menu.restaurant.currency;

  const [target, setTarget] = useState<"dish" | "category">(
    existing?.categoryId ? "category" : "dish",
  );
  // One id for a category; any number for dishes. A dish offer is saved as one offer per dish, so each can be paused or removed alone.
  const [targetIds, setTargetIds] = useState<string[]>(() =>
    existing ? [existing.dishId ?? existing.categoryId ?? ""] : [],
  );
  const [query, setQuery] = useState("");
  const [percent, setPercent] = useState(
    existing ? String(existing.percentOff) : "",
  );
  const [name, setName] = useState(existing?.name ?? "");
  const [schedule, setSchedule] = useState<ScheduleValue>(() =>
    existing
      ? {
          days: existing.days,
          startMinute: existing.startMinute,
          endMinute: existing.endMinute,
          startsOn: day(existing.startsOn),
          endsOn: day(existing.endsOn),
        }
      : EVERY_DAY_ALL_DAY,
  );

  const dishes = useMemo(
    () => menu.dishes.filter((d) => !d.isArchived && d.kind !== "COMBO"),
    [menu.dishes],
  );
  const needle = query.trim().toLowerCase();
  const shown = dishes.filter(
    (d) => !needle || d.name.toLowerCase().includes(needle),
  );
  const picked =
    target === "dish" ? dishes.filter((d) => targetIds.includes(d.id)) : [];
  const dish = picked.length === 1 ? picked[0] : undefined;
  const category =
    target === "category"
      ? menu.categories.find((c) => c.id === targetIds[0])
      : undefined;
  const targetLabel =
    picked.length > 1
      ? `${picked.length} dishes`
      : (dish?.name ?? category?.name ?? "");
  const targetName =
    picked.length > 1
      ? targetLabel
      : (dish?.name ?? (category ? `everything in ${category.name}` : ""));
  const toggle = (id: string) =>
    setTargetIds((all) =>
      all.includes(id) ? all.filter((x) => x !== id) : [...all, id],
    );

  const percentOff = Number(percent);
  const percentOk =
    Number.isInteger(percentOff) && percentOff >= 1 && percentOff <= 99;
  const fallbackName =
    percentOk && targetLabel ? `${percentOff}% off ${targetLabel}` : "";
  const finalName = name.trim() || fallbackName;
  const problem =
    targetIds.length === 0
      ? "Choose what it covers."
      : !percentOk
        ? "Set a discount from 1 to 99."
        : !scheduleValid(schedule)
          ? "The offer must end after it starts."
          : null;
  const dirty = existing
    ? percentOff !== existing.percentOff ||
      finalName !== existing.name ||
      schedule.startMinute !== existing.startMinute ||
      schedule.endMinute !== existing.endMinute ||
      schedule.startsOn !== day(existing.startsOn) ||
      schedule.endsOn !== day(existing.endsOn) ||
      [...schedule.days].sort().join() !== [...existing.days].sort().join()
    : Boolean(targetIds.length || percent || name.trim());
  const guard = useUnsavedGuard(dirty);
  const canSave = canEdit && dirty && !problem && !busy;

  const save = () => {
    if (!canSave) return;
    const base = {
      name: finalName,
      percentOff,
      days: schedule.days,
      startMinute: schedule.startMinute,
      endMinute: schedule.endMinute,
      startsOn: schedule.startsOn || null,
      endsOn: schedule.endsOn || null,
    };
    void run(
      "save",
      async () => {
        if (existing) {
          await updateOffer(existing.id, base);
          return;
        }
        for (const id of targetIds)
          await addOffer({
            ...base,
            dishId: target === "dish" ? id : null,
            categoryId: target === "category" ? id : null,
          });
      },
      existing
        ? "Offer saved"
        : picked.length > 1
          ? `${picked.length} offers added`
          : "Offer added",
    ).then((ok) => {
      reloadMenu();
      if (ok) guard.leave("/admin/offers");
    });
  };

  const menuPrice = dish ? (dish.listPrice ?? dish.price) : null;
  // Display only: the server prices the order.
  const offPrice =
    menuPrice !== null && percentOk
      ? Math.round((menuPrice * (100 - percentOff)) / 100)
      : null;

  return (
    <div className="w-full pb-28">
      <Link
        to="/admin/offers"
        className="mb-6 inline-flex items-center gap-1 text-[13px] font-semibold text-ink-3 transition-colors hover:text-ink"
      >
        <ChevronLeft size={15} /> Offers
      </Link>

      <header className="mb-10 flex animate-rise items-center gap-5 sm:gap-7">
        <div
          aria-hidden
          className="font-display grid size-20 shrink-0 place-items-center rounded-full bg-flame/12 text-flame-1 ring-1 ring-flame/30 ring-inset sm:size-28"
        >
          <span className="text-3xl leading-none font-black tnum sm:text-5xl">
            {percentOk ? percentOff : "–"}
            <span className="text-lg sm:text-2xl">%</span>
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <label className="sr-only" htmlFor="offer-name">
            Offer name
          </label>
          <input
            id="offer-name"
            value={name}
            maxLength={120}
            placeholder={fallbackName || "Name this offer"}
            disabled={!canEdit}
            onChange={(e) => setName(e.target.value)}
            className={cx(
              DISPLAY,
              "w-full border-b border-transparent bg-transparent pb-1 text-[clamp(28px,5vw,46px)] tracking-[-0.02em] outline-none transition-colors duration-200 placeholder:text-ink-4 hover:border-hairline-strong focus:border-flame-2",
            )}
          />
          <p className="mt-2 max-w-[48ch] text-[14px] leading-relaxed text-ink-3">
            {targetName
              ? `${percentOk ? `${percentOff}% off` : "A discount on"} ${targetName}. ${name.trim() || !fallbackName ? "" : "Left unnamed, it is called “" + fallbackName + "”."}`
              : "A percentage off a dish or a whole category, on the days and hours you choose."}
          </p>
        </div>
      </header>

      <div className="grid gap-x-12 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <fieldset disabled={!canEdit} className="min-w-0">
          <Section
            title="What it covers"
            hint={
              existing
                ? "What an offer covers is fixed once made. To cover something else, add a new offer."
                : "Pick any dishes, or every dish in a category. If two offers cover a dish at once, the bigger discount applies."
            }
          >
            {existing ? (
              <div className="flex items-center gap-3 rounded-2xl bg-surface p-3.5 ring-1 ring-hairline ring-inset sm:max-w-md">
                {dish && (
                  <DishImage
                    dish={dish}
                    className="size-9 shrink-0 rounded-lg"
                    monogram="text-[12px]"
                  />
                )}
                <span className="min-w-0 flex-1 truncate text-[14px] font-medium">
                  {category
                    ? `Everything in ${category.emoji} ${category.name}`
                    : (dish?.name ?? "A removed dish")}
                </span>
              </div>
            ) : (
              <div className="grid gap-4">
                <Field label="Applies to" className="sm:max-w-sm">
                  <Segmented
                    fill
                    label="Applies to"
                    value={target}
                    onChange={(next) => {
                      setTarget(next);
                      setTargetIds([]);
                    }}
                    options={[
                      { value: "dish", label: "Dishes" },
                      { value: "category", label: "A category" },
                    ]}
                  />
                </Field>
                {target === "category" ? (
                  <div
                    className="flex flex-wrap gap-2"
                    role="radiogroup"
                    aria-label="Category"
                  >
                    {menu.categories.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        role="radio"
                        aria-checked={c.id === targetIds[0]}
                        onClick={() => setTargetIds([c.id])}
                        className={chip(c.id === targetIds[0])}
                      >
                        {c.emoji} {c.name}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-surface p-3.5 ring-1 ring-hairline ring-inset">
                    <label className="relative block">
                      <span className="sr-only">Search the menu</span>
                      <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-ink-4">
                        <Search size={16} />
                      </span>
                      <input
                        className={cx(INPUT_BOX, "pl-10")}
                        value={query}
                        placeholder="Search the menu"
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    <p
                      className="mt-3 text-[12.5px] text-ink-3"
                      aria-live="polite"
                    >
                      {picked.length === 0
                        ? "Tick every dish this offer covers."
                        : `${picked.length} chosen`}
                    </p>
                    <ul
                      className="mt-1 max-h-72 divide-y divide-hairline overflow-y-auto"
                      role="group"
                      aria-label="Dishes"
                    >
                      {shown.length === 0 && (
                        <li className="px-1 py-6 text-center text-[13px] text-ink-3">
                          No dish by that name.
                        </li>
                      )}
                      {shown.map((d) => (
                        <li key={d.id}>
                          <button
                            type="button"
                            aria-pressed={targetIds.includes(d.id)}
                            onClick={() => toggle(d.id)}
                            className="flex w-full items-center gap-3 px-1 py-2.5 text-left transition-colors hover:bg-surface-2"
                          >
                            <DishImage
                              dish={d}
                              className="size-9 shrink-0 rounded-lg"
                              monogram="text-[12px]"
                            />
                            <span className="min-w-0 flex-1 truncate text-[14px] font-medium">
                              {d.name}
                            </span>
                            <span className="shrink-0 text-[12.5px] text-ink-3 tnum">
                              {formatMoney(d.listPrice ?? d.price, currency)}
                            </span>
                            <span className="grid size-5 shrink-0 place-items-center text-flame-1">
                              {targetIds.includes(d.id) && <Check size={15} />}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </Section>

          <Section
            title="Discount"
            hint="Taken off the menu price while the offer runs."
          >
            <div className="grid gap-4 sm:max-w-md">
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="Common discounts"
              >
                {QUICK.map((q) => (
                  <button
                    key={q}
                    type="button"
                    aria-pressed={percent === String(q)}
                    onClick={() => setPercent(String(q))}
                    className={chip(percent === String(q))}
                  >
                    {q}%
                  </button>
                ))}
              </div>
              <Field label="Percent off">
                <TextInput
                  value={percent}
                  onChange={(v) => setPercent(v.replace(/\D/g, ""))}
                  inputMode="numeric"
                  maxLength={2}
                  placeholder="20"
                />
              </Field>
            </div>
          </Section>

          <Section
            title="When it runs"
            hint="Times are the branch's clock. For an offer that runs past midnight, add two."
          >
            <ScheduleFields value={schedule} onChange={setSchedule} />
          </Section>
        </fieldset>

        <aside
          aria-label="Preview"
          className="mt-4 min-w-0 xl:sticky xl:top-24 xl:mt-0 xl:self-start"
        >
          <h2 className={cx(DISPLAY, "mb-5 text-[20px]")}>Preview</h2>
          <div className="overflow-hidden rounded-[28px] bg-docket-surface text-docket-ink ring-1 ring-docket-line">
            <div className="flex items-center gap-3.5 px-6 py-5">
              <div className="font-display grid size-14 shrink-0 place-items-center rounded-full ring-1 ring-docket-ink/25">
                <span className="text-[17px] leading-none font-black tnum">
                  {percentOk ? percentOff : "–"}
                  <span className="text-[10px] font-bold">%</span>
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-bold">
                  {finalName || "Your offer"}
                </p>
                <p className="mt-0.5 text-[12px] text-docket-inksoft">
                  {offerWhen(schedule)}
                </p>
              </div>
            </div>
            <div className="mx-6 border-t border-dashed border-docket-line" />
            <div className="px-6 py-5">
              {dish && menuPrice !== null ? (
                <div className="flex items-center gap-3.5">
                  <DishImage
                    dish={dish}
                    className="size-11 shrink-0 rounded-full ring-1 ring-docket-line"
                    monogram="text-[13px]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-bold">
                      {dish.name}
                    </p>
                    <p className="mt-0.5 text-[12px] text-docket-inksoft">
                      Diners see
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    {offPrice !== null && (
                      <span className="font-display block text-[17px] font-black tnum">
                        {formatMoney(offPrice, currency)}
                      </span>
                    )}
                    <span
                      className={cx(
                        "block text-[12px] text-docket-inksoft tnum",
                        offPrice !== null && "line-through",
                      )}
                    >
                      {formatMoney(menuPrice, currency)}
                    </span>
                  </div>
                </div>
              ) : picked.length > 1 ? (
                <ul className="grid gap-3">
                  {picked.slice(0, 5).map((d) => {
                    const list = d.listPrice ?? d.price;
                    return (
                      <li key={d.id} className="flex items-center gap-3">
                        <DishImage
                          dish={d}
                          className="size-9 shrink-0 rounded-full ring-1 ring-docket-line"
                          monogram="text-[12px]"
                        />
                        <span className="min-w-0 flex-1 truncate text-[13.5px] font-bold">
                          {d.name}
                        </span>
                        <span className="shrink-0 text-right tnum">
                          {percentOk && (
                            <span className="font-display mr-2 text-[15px] font-black">
                              {formatMoney(
                                Math.round((list * (100 - percentOff)) / 100),
                                currency,
                              )}
                            </span>
                          )}
                          <span
                            className={cx(
                              "text-[12px] text-docket-inksoft",
                              percentOk && "line-through",
                            )}
                          >
                            {formatMoney(list, currency)}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                  {picked.length > 5 && (
                    <li className="text-[12px] text-docket-inksoft">
                      and {picked.length - 5} more
                    </li>
                  )}
                </ul>
              ) : (
                <p className="text-[13px] leading-relaxed text-docket-inksoft">
                  {category
                    ? `Every dish in ${category.name} drops by ${percentOk ? `${percentOff}%` : "the discount"} while it runs.`
                    : "Choose a dish or a category to see the result."}
                </p>
              )}
            </div>
          </div>
        </aside>
      </div>

      {guard.dialog}

      {canEdit && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div className="flex w-full max-w-lg items-center gap-3 rounded-full bg-surface-2/90 py-2 pr-2 pl-5 shadow-deep ring-1 ring-hairline-strong backdrop-blur-xl ring-inset">
            <span className="flex min-w-0 flex-1 items-center gap-2.5 truncate text-[13.5px] text-ink-2">
              <span
                aria-hidden
                className={cx(
                  "size-2 shrink-0 rounded-full",
                  problem ? "bg-gold" : "bg-mint",
                )}
              />
              {problem ??
                (dirty
                  ? isNew
                    ? "Ready to add"
                    : "Unsaved changes"
                  : "No changes")}
            </span>
            <Link
              to="/admin/offers"
              onClick={guard.skip}
              className={cx(ADMIN_GHOST, "h-9 px-3.5")}
            >
              {isNew ? "Cancel" : "Leave"}
            </Link>
            <button
              type="button"
              className={cx(ADMIN_PRIMARY, "h-9 px-4")}
              disabled={!canSave}
              onClick={save}
            >
              {busy ? "Saving…" : isNew ? "Add offer" : "Save"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
