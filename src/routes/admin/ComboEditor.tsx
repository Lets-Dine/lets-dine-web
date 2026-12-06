import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { type Combo, type ComboDraft, addCombo, fetchCombos, updateCombo } from '../../api/combos';
import { setDishArchived } from '../../api/staff';
import { DishImage } from '../../components/Bits';
import { ComboPreview } from '../../components/admin/ComboPreview';
import { ImageUpload } from '../../components/admin/ImageUpload';
import { ADMIN_GHOST, ADMIN_PRIMARY, ADMIN_TINY, Confirm, Field, INPUT_BOX, Loading, MoneyInput, TextArea, Toggle, useCommand } from '../../components/admin/kit';
import { reduced } from '../../components/admin/profile';
import { useUnsavedGuard } from '../../components/admin/UnsavedGuard';
import { Check, ChevronLeft, Minus, Plus, Search, X } from '../../components/icons';
import { DISPLAY, cx } from '../../components/ui';
import { formatMoney } from '../../domain/money';
import { can } from '../../domain/permissions';
import type { Dish, Menu } from '../../domain/types';
import { haptic } from '../../platform/haptics';
import { useStaff } from '../../state/AuthContext';
import { useAsync } from '../../state/useAsync';
import { useDashboard } from './AdminLayout';
import { PhotoLink, PhotoSuggestions } from './DishEditor';

interface Part {
  /** Parts sharing a slot are alternatives the diner picks between. */
  slot: number;
  dishId: string;
  quantity: number;
  /** Set exactly when the dish has live variants. */
  variantId: string | null;
  addOnIds: string[];
}

/** Menu price, not today's discounted one: a combo is priced against what the dishes normally cost. */
const listOf = (item: { price: number; listPrice?: number }) => item.listPrice ?? item.price;
const liveVariants = (dish: Dish) => dish.variants.filter((v) => !v.isArchived);

const MAX_PARTS = 12;
const MAX_QUANTITY = 20;

function Section({ id, title, hint, children }: { id: string; title: string; hint?: string; children: ReactNode }) {
  return (
    <section id={id} data-section className="scroll-mt-24 border-t border-hairline py-10 first:border-t-0 first:pt-0">
      <h2 className={cx(DISPLAY, 'text-[26px]')}>{title}</h2>
      {hint && <p className="mt-1.5 max-w-[56ch] text-[14px] leading-relaxed text-ink-3">{hint}</p>}
      <div className="mt-7">{children}</div>
    </section>
  );
}

const chip = (on: boolean) =>
  cx(
    'inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-[color,background-color,scale] duration-200 active:scale-95',
    on ? 'bg-flame text-white shadow-flame' : 'bg-surface-2 text-ink-2 ring-1 ring-hairline ring-inset hover:bg-surface-3',
  );

/** Loads the combo, then hands a settled one to the editor so its draft starts from what is saved. */
export function ComboEditor() {
  const { comboId } = useParams();
  const isNew = comboId === 'new';
  const list = useAsync(() => (isNew ? Promise.resolve([] as Combo[]) : fetchCombos()), [comboId]);

  if (!isNew && !list.data) {
    return list.error ? <p className="py-16 text-center text-[14px] text-ink-3">Couldn't read this combo: {list.error.message}</p> : <Loading label="Reading the combo…" />;
  }
  const existing = isNew ? null : (list.data?.find((c) => c.id === comboId) ?? null);
  if (!isNew && !existing)
    return (
      <p className="py-16 text-center text-[14px] text-ink-3">
        That combo is no longer here.{' '}
        <Link to="/admin/combos" className="font-semibold text-flame-1">
          Back to combos
        </Link>
      </p>
    );
  return <Editor key={existing?.id ?? 'new'} existing={existing} onSaved={list.reload} />;
}

function Editor({ existing, onSaved }: { existing: Combo | null; onSaved: () => void }) {
  const staff = useStaff();
  const { menu, reloadMenu } = useDashboard();
  const { busy, run } = useCommand();
  const canEdit = can(staff.role, 'menu:edit');
  const currency = menu.restaurant.currency;
  const isNew = existing === null;

  const [draft, setDraft] = useState<ComboDraft>(() => ({
    name: existing?.name ?? '',
    description: existing?.description ?? '',
    categoryId: existing?.categoryId ?? menu.categories[0]?.id ?? '',
    price: existing?.price ?? 0,
    imageUrl: existing?.imageUrl ?? null,
    isAvailable: existing ? existing.isAvailable : true,
    components: [],
  }));
  const [parts, setParts] = useState<Part[]>(() => existing?.components.map((p) => ({ slot: p.slot, dishId: p.dishId, quantity: p.quantity, variantId: p.variantId, addOnIds: p.addOnIds })) ?? []);
  const patch = <K extends keyof ComboDraft>(key: K, value: ComboDraft[K]) => setDraft((prev) => ({ ...prev, [key]: value }));
  // MoneyInput keeps its own text, so a suggested price has to remount it.
  const [priceKey, setPriceKey] = useState(0);
  const [picking, setPicking] = useState(isNew);
  // Set while adding an alternative to a slot ("or this one"); null while adding a dish of its own.
  const [pickSlot, setPickSlot] = useState<number | null>(null);
  // The dish whose variant and add-ons are being chosen; `adding` is false when changing a dish already in the combo.
  const [configuring, setConfiguring] = useState<{ dish: Dish; slot?: number; adding: boolean } | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [active, setActive] = useState('basics');
  const saveRef = useRef<() => void>(() => {});

  const dishById = useMemo(() => new Map(menu.dishes.map((d) => [d.id, d])), [menu.dishes]);
  const addOnById = useMemo(() => new Map(menu.addOns.map((a) => [a.id, a])), [menu.addOns]);
  const lines = parts.flatMap((p) => {
    const dish = dishById.get(p.dishId);
    if (!dish) return [];
    const variant = dish.variants.find((v) => v.id === p.variantId);
    const addOns = p.addOnIds.flatMap((id) => addOnById.get(id) ?? []);
    // One of this part: the variant's own price replaces the dish's, add-ons stack on top.
    const unit = (variant ? listOf(variant) : listOf(dish)) + addOns.reduce((sum, a) => sum + a.price, 0);
    return [{ ...p, dish, variant, addOns, unit }];
  });
  const slotGroups = [...new Set(lines.map((l) => l.slot))].map((slot) => lines.filter((l) => l.slot === slot));
  // A slot of alternatives counts at its cheapest option, so "diners save" never promises more than any pick delivers.
  const sum = slotGroups.reduce((total, group) => total + Math.min(...group.map((l) => l.unit * l.quantity)), 0);
  const hasChoice = slotGroups.some((group) => group.length > 1);
  const saves = sum - draft.price;
  const library = useMemo(() => [...new Set(menu.dishes.map((d) => d.imageUrl).filter((url): url is string => Boolean(url)))], [menu.dishes]);

  const sections = [
    { id: 'basics', label: 'Basics' },
    { id: 'dishes', label: 'Dishes inside' },
    { id: 'price', label: 'Price' },
    { id: 'photo', label: 'Photo' },
    { id: 'menu', label: 'On the menu' },
    { id: 'preview', label: 'Preview' },
  ];
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>('[data-section]')];
    if (els.length === 0 || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => entries.forEach((e) => e.isIntersecting && setActive(e.target.id)), { rootMargin: '-25% 0px -65% 0px' });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });

  const partsKey = (list: Part[]) => list.map((p) => `${p.slot}/${p.dishId}:${p.quantity}:${p.variantId ?? ''}:${[...p.addOnIds].sort().join('+')}`).sort().join(',');
  const dirty =
    !existing ||
    draft.name !== existing.name ||
    draft.description !== existing.description ||
    draft.categoryId !== existing.categoryId ||
    draft.price !== existing.price ||
    draft.imageUrl !== existing.imageUrl ||
    draft.isAvailable !== existing.isAvailable ||
    partsKey(parts) !== partsKey(existing.components.map((p) => ({ slot: p.slot, dishId: p.dishId, quantity: p.quantity, variantId: p.variantId, addOnIds: p.addOnIds })));
  const guard = useUnsavedGuard(isNew ? Boolean(draft.name.trim() || draft.description.trim() || draft.price > 0 || draft.imageUrl || parts.length > 0) : dirty);
  const unchosen = lines.find((l) => liveVariants(l.dish).length > 0 && !l.variant);
  const problem =
    parts.length === 0 ? 'Add at least one dish.' : unchosen ? `Pick a variant of ${unchosen.dish.name}.` : draft.name.trim().length < 2 ? 'Give it a name.' : draft.price <= 0 ? 'Set a price.' : null;
  const canSave = canEdit && dirty && !problem && !busy;

  const save = () => {
    if (!canSave) return;
    const body: ComboDraft = { ...draft, name: draft.name.trim(), description: draft.description.trim(), components: parts };
    void run('save', () => (existing ? updateCombo(existing.id, body) : addCombo(body)), isNew ? 'Combo added' : undefined).then((ok) => {
      reloadMenu();
      if (!ok) return;
      if (isNew) {
        guard.leave('/admin/combos');
        return;
      }
      onSaved();
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 1800);
    });
  };
  saveRef.current = save;

  const setQuantity = (dishId: string, quantity: number) =>
    setParts((all) => all.map((p) => (p.dishId === dishId ? { ...p, quantity: Math.min(MAX_QUANTITY, Math.max(1, quantity)) } : p)));
  const setOptions = (dishId: string, options: Partial<Pick<Part, 'variantId' | 'addOnIds'>>) =>
    setParts((all) => all.map((p) => (p.dishId === dishId ? { ...p, ...options } : p)));
  const addPart = (dish: Dish, slot?: number, options?: Pick<Part, 'variantId' | 'addOnIds'>) => {
    haptic.select();
    setParts((all) =>
      all.length >= MAX_PARTS || all.some((p) => p.dishId === dish.id) ? all : [...all, { slot: slot ?? Math.max(-1, ...all.map((p) => p.slot)) + 1, dishId: dish.id, quantity: 1, ...(options ?? { variantId: null, addOnIds: [] }) }],
    );
  };
  const offeredAddOns = (dish: Dish) => dish.addOnIds.flatMap((id) => addOnById.get(id) ?? []).filter((a) => !a.isArchived);
  // A dish with nothing to choose goes straight in; otherwise the dialog asks first, so the part is never half-configured.
  const pickDish = (dish: Dish, slot?: number) => {
    if (liveVariants(dish).length === 0 && offeredAddOns(dish).length === 0) addPart(dish, slot);
    else setConfiguring({ dish, slot, adding: true });
  };

  const category = menu.categories.find((c) => c.id === draft.categoryId) ?? null;
  // A slot of alternatives only holds the combo back once none of its options can be made.
  const missing = slotGroups.filter((group) => group.every((l) => !l.dish.isAvailable || l.dish.isArchived)).flat();
  const state = existing?.isArchived ? 'Archived' : isNew ? 'Draft' : missing.length > 0 ? 'Waiting on a dish' : draft.isAvailable ? 'On the menu' : 'Sold out';
  const stateDot = existing?.isArchived || state === 'Sold out' || missing.length > 0 ? 'bg-ink-4' : isNew ? 'bg-gold' : 'bg-mint';
  const hue = [...(draft.name || 'combo')].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 40);
  const preview = (
    <ComboPreview
      name={draft.name}
      description={draft.description}
      imageUrl={draft.imageUrl}
      price={draft.price}
      currency={currency}
      available={draft.isAvailable && missing.length === 0}
      parts={lines.map((l) => ({ slot: l.slot, name: l.dish.name, quantity: l.quantity, price: l.unit, station: l.dish.station ?? 'KITCHEN', variantName: l.variant?.name ?? null, addOnNames: l.addOns.map((a) => a.name) }))}
    />
  );
  const pickable = menu.dishes.filter((d) => d.kind !== 'COMBO' && !d.isArchived);

  return (
    <div className="w-full pb-28">
      <Link to="/admin/combos" className="mb-6 inline-flex items-center gap-1 text-[13px] font-semibold text-ink-3 transition-colors hover:text-ink">
        <ChevronLeft size={15} /> Combo offers
      </Link>

      <header className="mb-10 flex animate-rise items-center gap-5 sm:gap-7">
        {draft.imageUrl ? (
          <DishImage dish={{ imageUrl: draft.imageUrl, name: draft.name || '?' }} className="size-20 shrink-0 rounded-3xl ring-1 ring-hairline ring-inset sm:size-28" />
        ) : (
          <div
            aria-hidden
            className="grid size-20 shrink-0 place-items-center rounded-3xl font-display text-4xl font-bold sm:size-28 sm:text-5xl"
            style={{ background: `linear-gradient(145deg, oklch(0.9 0.085 ${hue}), oklch(0.8 0.12 ${(hue + 28) % 360}))`, color: `oklch(0.32 0.08 ${hue})` }}
          >
            {(draft.name.trim()[0] ?? '?').toUpperCase()}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <label className="sr-only" htmlFor="combo-name">
            Combo name
          </label>
          <input
            id="combo-name"
            value={draft.name}
            maxLength={60}
            placeholder="Name this combo"
            disabled={!canEdit}
            onChange={(e) => patch('name', e.target.value)}
            className={cx(
              DISPLAY,
              'w-full border-b border-transparent bg-transparent pb-1 text-[clamp(28px,5vw,46px)] tracking-[-0.02em] outline-none transition-colors duration-200 placeholder:text-ink-4 hover:border-hairline-strong focus:border-flame-2',
            )}
          />
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] text-ink-3">
            <span className="inline-flex items-center gap-2">
              <span className={cx('size-2 rounded-full', stateDot)} aria-hidden />
              {state}
            </span>
            {category && (
              <span>
                {category.emoji} {category.name}
              </span>
            )}
            <span>
              {parts.length} dish{parts.length === 1 ? '' : 'es'}
            </span>
            <span className="tnum text-ink-2">{formatMoney(draft.price, currency)}</span>
          </p>
        </div>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-12 lg:grid-cols-[9.5rem_minmax(0,1fr)] xl:grid-cols-[9.5rem_minmax(0,1fr)_22rem]">
        <nav aria-label="Sections" className="min-w-0 -mx-4 mb-6 px-4 sm:-mx-6 sm:px-6 lg:sticky lg:top-24 lg:z-20 lg:mx-0 lg:mb-0 lg:self-start lg:p-0">
          <ul className="no-scrollbar flex gap-1 overflow-x-auto py-2 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:py-0">
            {sections.map((s) => (
              <li key={s.id} className="shrink-0">
                <button
                  type="button"
                  aria-current={active === s.id ? 'true' : undefined}
                  onClick={() => goTo(s.id)}
                  className={cx(
                    'relative flex h-9 w-full items-center whitespace-nowrap rounded-full px-3.5 text-[13.5px] font-semibold transition-colors duration-200 lg:rounded-xl lg:pl-4',
                    active === s.id ? 'bg-surface-2 text-ink' : 'text-ink-3 hover:text-ink',
                    // The preview has its own column from xl up, so its rail entry would only scroll to nothing.
                    s.id === 'preview' && 'xl:hidden',
                  )}
                >
                  <span
                    aria-hidden
                    className={cx(
                      'absolute left-0 hidden h-4 w-0.5 rounded-full bg-flame transition-[opacity,scale] duration-300 ease-spring lg:block',
                      active === s.id ? 'scale-y-100 opacity-100' : 'scale-y-0 opacity-0',
                    )}
                  />
                  {s.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0">
          <fieldset disabled={!canEdit} className="contents">
            <Section id="basics" title="Basics" hint="What a diner reads before ordering. Two sentences is plenty.">
              <div className="grid gap-6">
                <Field label="Description">
                  <TextArea value={draft.description} onChange={(v) => patch('description', v)} maxLength={300} rows={3} placeholder="Steamed momo and a cold drink, the lunch favourite…" />
                </Field>
                <Field label="Category" hint={isNew ? 'Optional. Left empty, it goes under “Uncategorized”.' : undefined}>
                  <div className="flex flex-wrap gap-2">
                    {isNew && (
                      <button type="button" aria-pressed={draft.categoryId === ''} onClick={() => patch('categoryId', '')} className={chip(draft.categoryId === '')}>
                        No category
                      </button>
                    )}
                    {menu.categories.map((c) => (
                      <button key={c.id} type="button" aria-pressed={c.id === draft.categoryId} onClick={() => patch('categoryId', c.id)} className={chip(c.id === draft.categoryId)}>
                        {c.emoji} {c.name}
                      </button>
                    ))}
                  </div>
                </Field>
              </div>
            </Section>

            <Section id="dishes" title="Dishes inside" hint="Pick from the menu, then choose the variant and add-ons each one comes with. Each station prints only the dishes it makes, and stock comes off per dish.">
              {lines.length === 0 ? (
                <p className="mb-4 max-w-[52ch] text-[13.5px] leading-relaxed text-ink-3">Nothing inside yet. Add the dishes diners get together.</p>
              ) : (
                <div className="mb-4 grid gap-3">
                  {slotGroups.map((group) => (
                    <div key={group[0].slot} className="rounded-2xl bg-surface ring-1 ring-hairline ring-inset">
                      {group.length > 1 && <p className="px-3.5 pt-3 text-[12.5px] font-semibold text-ink-3">Diner picks one of these</p>}
                      <ul className="divide-y divide-hairline">
                  {group.map(({ dish, quantity, variant, addOns, unit }) => {
                    const variants = liveVariants(dish);
                    const offered = offeredAddOns(dish);
                    return (
                      <li key={dish.id} className="px-3.5 py-3">
                        <div className="flex items-center gap-3">
                          <DishImage dish={dish} className="size-11 shrink-0 rounded-xl" monogram="text-[13px]" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-semibold">{dish.name}</p>
                            <p className="text-[12.5px] text-ink-3 tnum">
                              {formatMoney(unit, currency)} each
                              {(!dish.isAvailable || dish.isArchived) && <span className="ml-2 font-semibold text-berry-ink">{dish.isArchived ? 'Archived' : 'Unavailable'}</span>}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1" role="group" aria-label={`Quantity of ${dish.name}`}>
                            <button type="button" aria-label={`One fewer ${dish.name}`} disabled={quantity <= 1} onClick={() => setQuantity(dish.id, quantity - 1)} className={cx(ADMIN_TINY, 'size-8 justify-center bg-surface-2 px-0')}>
                              <Minus size={14} />
                            </button>
                            <span className="w-7 text-center text-[14px] font-semibold tnum" aria-live="polite">
                              {quantity}
                            </span>
                            <button type="button" aria-label={`One more ${dish.name}`} disabled={quantity >= MAX_QUANTITY} onClick={() => setQuantity(dish.id, quantity + 1)} className={cx(ADMIN_TINY, 'size-8 justify-center bg-surface-2 px-0')}>
                              <Plus size={14} />
                            </button>
                          </div>
                          <button type="button" aria-label={`Remove ${dish.name}`} onClick={() => setParts((all) => all.filter((p) => p.dishId !== dish.id))} className={cx(ADMIN_TINY, 'size-8 justify-center px-0 text-ink-3 hover:text-ink')}>
                            <X size={14} />
                          </button>
                        </div>

                        {(variants.length > 0 || offered.length > 0) && (
                          <div className="mt-2 flex items-center gap-2 pl-14">
                            <p className="min-w-0 flex-1 truncate text-[12.5px] text-ink-3">
                              {[variant?.name, ...addOns.map((a) => `+ ${a.name}`)].filter(Boolean).join(' · ') || 'No extras'}
                            </p>
                            <button type="button" aria-label={`Change options for ${dish.name}`} className="shrink-0 text-[12.5px] font-semibold text-flame-1 hover:underline" onClick={() => setConfiguring({ dish, adding: false })}>
                              Change
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                      </ul>
                      {canEdit && picking && pickSlot === group[0].slot ? (
                        <div className="border-t border-hairline p-3">
                          <DishPicker
                            title={`Another choice instead of ${group.map((l) => l.dish.name).join(' or ')}`}
                            note="The diner picks one. It does not add a separate dish."
                            dishes={pickable}
                            chosen={parts.map((p) => p.dishId)}
                            full={parts.length >= MAX_PARTS}
                            currency={currency}
                            onPick={(dish) => pickDish(dish, group[0].slot)}
                            onDone={() => { setPicking(false); setPickSlot(null); }}
                          />
                        </div>
                      ) : (
                        canEdit && (
                          <div className="border-t border-hairline px-3.5 py-2">
                            <button
                              type="button"
                              className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-3 transition-colors hover:text-ink"
                              onClick={() => {
                                setPickSlot(group[0].slot);
                                setPicking(true);
                              }}
                            >
                              <Plus size={13} /> {group.length > 1 ? 'Add another choice' : 'Offer a choice here'}
                            </button>
                          </div>
                        )
                      )}
                    </div>
                  ))}
                </div>
              )}

              {picking && pickSlot === null ? (
                <DishPicker title="Add a dish to the combo" dishes={pickable} chosen={parts.map((p) => p.dishId)} full={parts.length >= MAX_PARTS} currency={currency} onPick={(dish) => pickDish(dish)} onDone={() => setPicking(false)} />
              ) : (
                parts.length < MAX_PARTS && (
                  <button type="button" className={ADMIN_GHOST} onClick={() => { setPickSlot(null); setPicking(true); }}>
                    <Plus size={15} /> Add a dish
                  </button>
                )
              )}
            </Section>

            <Section id="price" title="Price" hint="What the diner pays for the whole combo. It rings up as one dish at this price.">
              <div className="grid gap-4 sm:max-w-md">
                <Field label="Combo price" hint={sum > 0 ? `Bought separately: ${hasChoice ? 'from ' : ''}${formatMoney(sum, currency)}` : undefined}>
                  <MoneyInput key={priceKey} value={draft.price} onChange={(v) => patch('price', v)} currency={currency} />
                </Field>
                {sum > 0 && sum !== draft.price && (
                  <button
                    type="button"
                    className={cx(ADMIN_GHOST, 'justify-self-start')}
                    onClick={() => {
                      patch('price', sum);
                      setPriceKey((k) => k + 1);
                    }}
                  >
                    Use the sum · {formatMoney(sum, currency)}
                  </button>
                )}
                {draft.price > 0 && sum > 0 && (
                  <p className={cx('text-[13px] leading-relaxed tnum', saves < 0 ? 'text-berry-ink' : 'text-ink-3')}>
                    {saves > 0
                      ? `Diners save ${formatMoney(saves, currency)} (${Math.round((saves / sum) * 100)}%) against ordering the dishes separately.`
                      : saves < 0
                        ? `Costs ${formatMoney(-saves, currency)} more than ordering the dishes separately.`
                        : 'The same as ordering the dishes separately.'}
                  </p>
                )}
              </div>
            </Section>

            <Section id="photo" title="Photo" hint="A combo with a photo outsells one without.">
              <div className="grid gap-6 sm:grid-cols-[11rem_minmax(0,1fr)]">
                <div className="relative aspect-square w-44 max-sm:w-full max-sm:max-w-60">
                  <DishImage key={draft.imageUrl ?? 'none'} dish={{ imageUrl: draft.imageUrl, name: draft.name || '?' }} monogram="text-5xl" className="size-full animate-pop rounded-3xl ring-1 ring-hairline ring-inset" />
                  {draft.imageUrl && (
                    <button type="button" aria-label="Remove photo" onClick={() => patch('imageUrl', null)} className="absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-ink/70 text-bg transition-move hover:bg-ink active:scale-90">
                      <X size={14} />
                    </button>
                  )}
                </div>
                <div className="grid content-start gap-3">
                  <PhotoSuggestions
                    name={draft.name}
                    value={draft.imageUrl}
                    onPick={(url) => {
                      haptic.select();
                      patch('imageUrl', url);
                    }}
                    menuPhotos={library}
                    upload={
                      <ImageUpload
                        target="dish"
                        aspect={1}
                        onUploaded={(url) => patch('imageUrl', url)}
                        label={
                          <>
                            <Plus size={16} />
                            Upload
                          </>
                        }
                        className="size-18! flex-col gap-0.5 rounded-xl! border border-dashed border-hairline-strong bg-transparent! px-0! text-[12px]! text-ink-3 ring-0! hover:text-ink"
                      />
                    }
                  />
                  <PhotoLink value={draft.imageUrl} onChange={(v) => patch('imageUrl', v)} />
                </div>
              </div>
            </Section>

            <Section id="menu" title="On the menu" hint="How this combo shows up for diners right now.">
              {missing.length > 0 && (
                <p className="mb-4 max-w-[56ch] rounded-2xl bg-surface-2 px-4 py-3 text-[13px] leading-relaxed text-ink-2 ring-1 ring-hairline ring-inset">
                  Diners can't order it while {missing.map((l) => l.dish.name).join(', ')} {missing.length === 1 ? 'is' : 'are'} unavailable. It comes back by itself when {missing.length === 1 ? 'that dish does' : 'they do'}.
                </p>
              )}
              <div className={cx('rounded-2xl px-4 py-3 transition-[background-color,box-shadow] duration-300 sm:max-w-md', draft.isAvailable ? 'bg-flame-2/10 ring-1 ring-flame-2/30 ring-inset' : 'bg-surface ring-1 ring-hairline ring-inset')}>
                <Toggle checked={draft.isAvailable} onChange={(v) => patch('isAvailable', v)} label="Available today" hint="Unavailable combos stay visible but cannot be ordered." disabled={!canEdit} />
              </div>
              {existing && canEdit && (
                <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-6">
                  <p className="max-w-[50ch] text-[13px] leading-relaxed text-ink-3">
                    {existing.isArchived
                      ? `${existing.name} is off the diner menu. Restoring brings it back as unavailable until you switch it on.`
                      : `Archiving takes ${existing.name} off the diner menu but keeps every order that contained it, at the price those diners actually paid.`}
                  </p>
                  {existing.isArchived ? (
                    <button
                      type="button"
                      className={ADMIN_GHOST}
                      disabled={busy}
                      onClick={() => void run('archive', () => setDishArchived(staff, existing.id, false), `${existing.name} restored`).then((ok) => { reloadMenu(); if (ok) onSaved(); })}
                    >
                      Restore this combo
                    </button>
                  ) : (
                    <Confirm
                      label="Archive this combo"
                      question="Archive it?"
                      confirmLabel="Archive"
                      onConfirm={() => void run('archive', () => setDishArchived(staff, existing.id, true), `${existing.name} archived`).then((ok) => { reloadMenu(); if (ok) guard.leave('/admin/combos'); })}
                    />
                  )}
                </div>
              )}
            </Section>
          </fieldset>

          <section id="preview" data-section className="scroll-mt-24 border-t border-hairline py-10 xl:hidden">
            <h2 className={cx(DISPLAY, 'text-[26px]')}>Preview</h2>
            <p className="mt-1.5 max-w-[56ch] text-[14px] leading-relaxed text-ink-3">How it reads to diners and to each station, as drafted.</p>
            <div className="mt-7 max-w-xl">{preview}</div>
          </section>
        </div>

        <aside aria-label="Preview" className="hidden min-w-0 xl:sticky xl:top-24 xl:block xl:self-start">
          <h2 className={cx(DISPLAY, 'mb-5 text-[20px]')}>Preview</h2>
          {preview}
        </aside>
      </div>

      {guard.dialog}

      {configuring && (
        <OptionsDialog
          dish={configuring.dish}
          part={configuring.adding ? null : (parts.find((p) => p.dishId === configuring.dish.id) ?? null)}
          variants={liveVariants(configuring.dish)}
          addOns={offeredAddOns(configuring.dish)}
          currency={currency}
          confirmLabel={!configuring.adding ? 'Done' : configuring.slot !== undefined ? 'Add as a choice' : 'Add to combo'}
          onClose={() => setConfiguring(null)}
          onConfirm={(options) => {
            if (configuring.adding) addPart(configuring.dish, configuring.slot, options);
            else setOptions(configuring.dish.id, options);
            setConfiguring(null);
          }}
        />
      )}

      {canEdit && (
        <div className={cx('fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 transition-[transform,opacity] duration-500 ease-spring', dirty || justSaved || busy ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-8 opacity-0')}>
          <div className="flex w-full max-w-lg items-center gap-3 rounded-full bg-surface-2/90 py-2 pl-5 pr-2 shadow-deep ring-1 ring-hairline-strong ring-inset backdrop-blur-xl">
            <span className="flex min-w-0 flex-1 items-center gap-2.5 truncate text-[13.5px] text-ink-2">
              <span aria-hidden className={cx('size-2 shrink-0 rounded-full', justSaved ? 'bg-mint' : 'animate-breathe bg-gold')} />
              {justSaved ? 'Saved' : problem && dirty ? problem : isNew ? 'Not saved yet' : 'Unsaved changes'}
            </span>
            <Link to="/admin/combos" onClick={guard.skip} className={cx(ADMIN_GHOST, 'h-9 px-3.5')}>
              {isNew ? 'Cancel' : 'Leave'}
            </Link>
            <button type="button" className={cx(ADMIN_PRIMARY, 'relative h-9 overflow-hidden px-4')} disabled={!canSave && !justSaved} onClick={save}>
              <span aria-hidden className={cx('absolute inset-0 origin-left bg-mint transition-transform duration-500 ease-out-quart', justSaved ? 'scale-x-100' : 'scale-x-0')} />
              <span className="relative inline-flex items-center gap-1.5">
                {justSaved ? (
                  <>
                    <Check size={15} /> Saved
                  </>
                ) : busy ? (
                  'Saving…'
                ) : isNew ? (
                  'Add combo'
                ) : (
                  'Save'
                )}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The menu, searchable, with what is already in the combo greyed out. Stays open so several dishes go in one visit. */
function DishPicker({
  title,
  note,
  dishes,
  chosen,
  full,
  currency,
  onPick,
  onDone,
}: {
  title: string;
  note?: string;
  dishes: Dish[];
  chosen: string[];
  full: boolean;
  currency: string;
  onPick: (dish: Dish) => void;
  onDone: () => void;
}) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const shown = dishes.filter((d) => !needle || d.name.toLowerCase().includes(needle));
  return (
    <div className="rounded-2xl bg-surface p-3.5 ring-1 ring-hairline ring-inset">
      <p className="text-[14px] font-semibold">{title}</p>
      {note && <p className="mt-0.5 text-[12.5px] text-ink-3">{note}</p>}
      <div className="mt-3 flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search the menu</span>
          <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-ink-4">
            <Search size={16} />
          </span>
          <input autoFocus className={cx(INPUT_BOX, 'pl-10')} value={query} placeholder="Search the menu" onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button type="button" className={ADMIN_GHOST} onClick={onDone}>
          Done
        </button>
      </div>
      {full && <p className="mt-3 text-[12.5px] text-ink-3">A combo holds up to {MAX_PARTS} dishes.</p>}
      <ul className="mt-3 max-h-72 divide-y divide-hairline overflow-y-auto">
        {shown.length === 0 && <li className="px-1 py-6 text-center text-[13px] text-ink-3">No dish by that name.</li>}
        {shown.map((dish) => {
          const added = chosen.includes(dish.id);
          return (
            <li key={dish.id}>
              <button type="button" disabled={added || full} onClick={() => onPick(dish)} className="flex w-full items-center gap-3 px-1 py-2.5 text-left transition-colors hover:bg-surface-2 disabled:opacity-50 disabled:hover:bg-transparent">
                <DishImage dish={dish} className="size-9 shrink-0 rounded-lg" monogram="text-[12px]" />
                <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{dish.name}</span>
                <span className="shrink-0 text-[12.5px] text-ink-3 tnum">{formatMoney(dish.price, currency)}</span>
                <span className="w-14 shrink-0 text-right text-[12px] font-semibold text-ink-3">{added ? 'Added' : dish.isAvailable ? '' : 'Off'}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Variant and add-ons for one dish in the combo, chosen before it lands so a part is never half-configured. */
function OptionsDialog({
  dish,
  part,
  variants,
  addOns,
  currency,
  confirmLabel,
  onClose,
  onConfirm,
}: {
  dish: Dish;
  part: Part | null;
  variants: Dish['variants'];
  addOns: Menu['addOns'];
  currency: string;
  confirmLabel: string;
  onClose: () => void;
  onConfirm: (options: Pick<Part, 'variantId' | 'addOnIds'>) => void;
}) {
  const [variantId, setVariantId] = useState<string | null>(part ? part.variantId : (variants.find((v) => v.isAvailable) ?? variants[0])?.id ?? null);
  const [addOnIds, setAddOnIds] = useState<string[]>(part?.addOnIds ?? []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const variant = variants.find((v) => v.id === variantId);
  const total = (variant ? listOf(variant) : listOf(dish)) + addOns.filter((a) => addOnIds.includes(a.id)).reduce((t, a) => t + a.price, 0);
  const row = (on: boolean) =>
    cx('flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-[14px] ring-1 ring-inset transition-colors disabled:opacity-40', on ? 'bg-flame-2/10 font-semibold ring-flame-2/40' : 'bg-surface-2 ring-hairline hover:bg-surface-3');
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" role="presentation" onClick={onClose}>
      <div className="animate-pop max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl bg-surface p-5 text-ink shadow-deep ring-1 ring-hairline ring-inset" role="dialog" aria-modal="true" aria-label={`Options for ${dish.name}`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start gap-3">
          <DishImage dish={dish} className="size-12 shrink-0 rounded-xl" monogram="text-base" />
          <div className="min-w-0 flex-1 pt-0.5">
            <h2 className="truncate text-[16px] font-semibold tracking-tight">{dish.name}</h2>
            <p className="text-[12.5px] text-ink-3">What the combo includes for this dish</p>
          </div>
          <button type="button" aria-label="Close" className={cx(ADMIN_TINY, 'text-ink-3 hover:text-ink')} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="grid gap-5">
          {variants.length > 0 && (
            <div role="radiogroup" aria-label="Variant" className="grid gap-2">
              <p className="text-[12.5px] font-semibold text-ink-3">Variant</p>
              {variants.map((v) => (
                <button key={v.id} type="button" role="radio" aria-checked={v.id === variantId} autoFocus={v.id === variantId} disabled={!v.isAvailable && v.id !== variantId} onClick={() => setVariantId(v.id)} className={row(v.id === variantId)}>
                  <span className="min-w-0 flex-1 truncate">{v.name}</span>
                  <span className="tnum text-ink-3">{formatMoney(listOf(v), currency)}</span>
                  {v.id === variantId && <Check size={15} />}
                </button>
              ))}
            </div>
          )}
          {addOns.length > 0 && (
            <div role="group" aria-label="Add-ons" className="grid gap-2">
              <p className="text-[12.5px] font-semibold text-ink-3">Add-ons, optional</p>
              {addOns.map((a) => {
                const on = addOnIds.includes(a.id);
                return (
                  <button key={a.id} type="button" aria-pressed={on} disabled={!a.isAvailable && !on} onClick={() => setAddOnIds(on ? addOnIds.filter((id) => id !== a.id) : [...addOnIds, a.id])} className={row(on)}>
                    <span className="min-w-0 flex-1 truncate">{a.name}</span>
                    <span className="tnum text-ink-3">+{formatMoney(a.price, currency)}</span>
                    {on && <Check size={15} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="mt-5 flex items-center gap-3">
          <p className="flex-1 text-[13px] text-ink-3 tnum">{formatMoney(total, currency)} each</p>
          <button type="button" className={ADMIN_GHOST} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={ADMIN_PRIMARY} disabled={variants.length > 0 && !variantId} onClick={() => onConfirm({ variantId, addOnIds })}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
