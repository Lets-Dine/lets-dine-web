import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { cleanPhone, phoneError } from '../../domain/phone';
import { IS_LIVE_API } from '../../api/http';
import { INVENTORY_ENABLED } from '../../api/inventory';
import { listAudit, updateSettings } from '../../api/staff';
import { BranchAddressMap } from '../../components/admin/BranchAddressMap';
import type { LatLng } from '../../domain/location';
import { ROLE_LABEL, ROLE_SCOPE } from '../../domain/permissions';
import type { AuditEntry, DayKey, DeliveryChannel, OpeningRange, Restaurant, WeeklyHours } from '../../domain/types';
import { planAllowsAutoStock } from '../../domain/subscription';
import { AutoConsumeLockedNote } from '../../components/admin/AutoConsumeChoice';
import { useSubscription } from '../../state/SubscriptionContext';
import { useAuth, useStaff } from '../../state/AuthContext';
import { useAsync } from '../../state/useAsync';
import { relativeTime } from '../../components/time';
import { useUnsavedGuard } from '../../components/admin/UnsavedGuard';
import { ADMIN_GHOST, ADMIN_PRIMARY, Field, INPUT_BOX, LABEL, MoneyInput, PercentInput, TextArea, TextInput, Toggle, useCommand } from '../../components/admin/kit';
import { Block } from '../../components/admin/profile';
import { CHIP, CHIP_OFF, CHIP_ON, DISPLAY, cx } from '../../components/ui';
import { ImageUpload } from '../../components/admin/ImageUpload';
import { LoyaltySettings } from '../../components/admin/Loyalty';
import { PrinterSettings } from '../../components/admin/PrinterSettings';
import { RestaurantMark } from '../../components/RestaurantMark';
import { Bag, Bike, Box, Building, Check, Globe, History, Photo, Printer, Receipt, Star, WhatsApp } from '../../components/icons';
import type { ComponentType } from 'react';
import { useDashboard } from './AdminLayout';

/**
 * §26 settings, §51 audit log.
 *
 * Fees live here rather than in the checkout code, because a restaurant's
 * service charge is its own business decision and the diner app should never
 * hold a hardcoded copy of it. Changing one is logged, along with every other
 * management action, with the person who made it attached.
 */
type TabKey = 'restaurant' | 'public' | 'branding' | 'charges' | 'delivery' | 'loyalty' | 'stock' | 'printing' | 'activity';
const TABS: { key: TabKey; label: string; Icon: ComponentType<{ size?: number; className?: string }> }[] = [
  { key: 'restaurant', label: 'Restaurant', Icon: Building },
  { key: 'public', label: 'Public page', Icon: Globe },
  { key: 'branding', label: 'Logo & cover', Icon: Photo },
  { key: 'charges', label: 'Tax & charges', Icon: Receipt },
  { key: 'delivery', label: 'Delivery', Icon: Bike },
  { key: 'loyalty', label: 'Loyalty', Icon: ({ size, className }) => <Star size={size} className={className} filled={false} /> },
  { key: 'stock', label: 'Stock', Icon: Box },
  { key: 'printing', label: 'Printing', Icon: Printer },
  { key: 'activity', label: 'Activity', Icon: History },
];

const HOUR_DAYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const HOUR_LABEL: Record<DayKey, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const MAX_RANGES = 3;
type HoursDraft = Record<DayKey, OpeningRange[]>;

const draftFrom = (hours: WeeklyHours | null): HoursDraft =>
  hours ? { ...hours } : { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] };

/** "HH:mm" strings sort in time order, so a plain comparison is enough. */
/** Ranges must each open before they close, and sit in order without overlapping, as the server requires. One message per row. */
const dayProblems = (ranges: OpeningRange[]): (string | null)[] =>
  ranges.map((r, i) => {
    if (!r.open || !r.close || r.open >= r.close) return 'Closing must be after opening.';
    if (i > 0 && r.open < ranges[i - 1].close) return 'Overlaps the range above. Keep them in order without overlap.';
    return null;
  });
/** Native time inputs cannot hold "24:00", so midnight is shown as 23:59 and entered as 00:00 on a close. */
const toInputTime = (t: string) => (t === '24:00' ? '23:59' : t);
const fromInputClose = (t: string) => (t === '00:00' ? '24:00' : t);

/** Every day closed means no hours published, so the open/closed badge stays hidden. */
const hoursPayload = (draft: HoursDraft): WeeklyHours | null => (HOUR_DAYS.some((d) => draft[d].length > 0) ? draft : null);

/** Native time inputs, up to three ranges a day, and a copy to every other day. */
function OpeningHoursEditor({ value, onChange }: { value: HoursDraft; onChange: (next: HoursDraft) => void }) {
  return (
    <div className="grid gap-4">
      {HOUR_DAYS.map((day) => {
        const ranges = value[day];
        const closed = ranges.length === 0;
        const set = (next: OpeningRange[]) => onChange({ ...value, [day]: next });
        const update = (i: number, patch: Partial<OpeningRange>) => set(ranges.map((r, j) => (j === i ? { ...r, ...patch } : r)));
        return (
          <div key={day} className="grid gap-2.5 border-b border-hairline pb-4 last:border-0 sm:grid-cols-[8rem_1fr] sm:items-start">
            <div className="flex items-center justify-between gap-3 sm:block sm:pt-2">
              <span className="text-[14.5px] font-semibold">{HOUR_LABEL[day]}</span>
              <label className="flex items-center gap-2 text-[13px] text-ink-3">
                <input type="checkbox" checked={closed} onChange={(e) => set(e.target.checked ? [] : [{ open: '11:00', close: '22:00' }])} />
                Closed
              </label>
            </div>
            {!closed && (
              <div className="grid gap-2.5">
                {ranges.map((r, i) => {
                  const problem = dayProblems(ranges)[i];
                  return (
                    <div key={i} className="flex flex-wrap items-center gap-2">
                      <input type="time" aria-label={`${HOUR_LABEL[day]} opens`} className={cx(INPUT_BOX, 'h-10 w-32')} value={toInputTime(r.open)} onChange={(e) => update(i, { open: e.target.value })} />
                      <span className="text-ink-4" aria-hidden>–</span>
                      <input type="time" aria-label={`${HOUR_LABEL[day]} closes`} className={cx(INPUT_BOX, 'h-10 w-32')} value={toInputTime(r.close)} onChange={(e) => update(i, { close: fromInputClose(e.target.value) })} />
                      {ranges.length > 1 && (
                        <button type="button" className="px-2 text-[13px] font-semibold text-ink-3 hover:text-ink" onClick={() => set(ranges.filter((_, j) => j !== i))}>
                          Remove
                        </button>
                      )}
                      {problem && <span className="text-[12.5px] text-berry">{problem}</span>}
                    </div>
                  );
                })}
                <div className="flex flex-wrap gap-4 text-[13px] font-semibold">
                  {ranges.length < MAX_RANGES && (
                    <button type="button" className="text-flame-1 hover:text-flame-2" onClick={() => set([...ranges, { open: '17:00', close: '22:00' }])}>
                      Add hours
                    </button>
                  )}
                  <button
                    type="button"
                    className="text-ink-3 hover:text-ink"
                    onClick={() => onChange(Object.fromEntries(HOUR_DAYS.map((d) => [d, ranges.map((r) => ({ ...r }))])) as HoursDraft)}
                  >
                    Copy to all days
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

const CHANNELS = [
  {
    value: 'APP' as const,
    label: 'In the app',
    hint: 'Diners place the order here. It shows up in Orders and Delivery.',
    Icon: Bag,
    tile: 'bg-flame-2/14 text-flame-1 ring-1 ring-flame-2/30 ring-inset',
    selected: 'peer-checked:bg-surface-2 peer-checked:ring-flame-2/60',
  },
  {
    value: 'WHATSAPP' as const,
    label: 'Through WhatsApp',
    hint: 'Diners build a cart and send it to your WhatsApp. Nothing is recorded here.',
    Icon: WhatsApp,
    tile: 'bg-mint/14 text-mint-ink ring-1 ring-mint/30 ring-inset',
    selected: 'peer-checked:bg-surface-2 peer-checked:ring-mint/60',
  },
];

/** Nepal, the home market — the sign-up form takes a bare 10-digit number, so the code is added here. */
const COUNTRY_CODE = '977';

/** Remounting the form is how "Discard" puts every field back to what is saved. */
export function Settings() {
  const [formKey, setFormKey] = useState(0);
  return <SettingsForm key={formKey} onDiscard={() => setFormKey((k) => k + 1)} />;
}

function SettingsForm({ onDiscard }: { onDiscard: () => void }) {
  const staff = useStaff();
  const { allows } = useAuth();
  const { menu, applyRestaurant } = useDashboard();
  const { busy, run } = useCommand();

  const restaurant = menu.restaurant;
  const canEdit = allows('settings:edit');

  const [name, setName] = useState(restaurant.name);
  const [legalName, setLegalName] = useState(restaurant.legalName);
  const [tagline, setTagline] = useState(restaurant.tagline);
  const [description, setDescription] = useState(restaurant.description);
  const [coverImageUrl, setCoverImageUrl] = useState(restaurant.coverImageUrl);
  const [logoUrl, setLogoUrl] = useState(restaurant.logoUrl);
  const [service, setService] = useState((restaurant.serviceChargeRate * 100).toFixed(1));
  const [tax, setTax] = useState((restaurant.taxRate * 100).toFixed(1));
  const [vatPan, setVatPan] = useState(restaurant.vatPanNumber ?? '');
  const [vatOn, setVatOn] = useState(restaurant.vatRegistered ?? false);
  // The pin is the source of truth for coordinates; the name starts as the map's guess and the owner can retype it.
  const [pin, setPin] = useState<LatLng | null>(
    restaurant.latitude != null && restaurant.longitude != null ? { lat: restaurant.latitude, lng: restaurant.longitude } : null,
  );
  const [addressName, setAddressName] = useState(restaurant.addressName ?? '');
  const [deliveryFee, setDeliveryFee] = useState(restaurant.deliveryFeeAmount ?? 0);
  const [deliveryOn, setDeliveryOn] = useState(restaurant.deliveryEnabled ?? true);
  const [pickupOn, setPickupOn] = useState(restaurant.pickupEnabled ?? false);
  const [channel, setChannel] = useState<DeliveryChannel>(restaurant.deliveryChannel ?? 'APP');
  // Typed the way the sign-up form takes a phone number: 10 digits, nothing else. Stored with Nepal's 977 so wa.me can route it.
  const [whatsapp, setWhatsapp] = useState(() => {
    const stored = restaurant.whatsappNumber ?? '';
    return stored.startsWith(COUNTRY_CODE) && stored.length > 10 ? stored.slice(COUNTRY_CODE.length) : stored;
  });
  const whatsappError = phoneError(whatsapp);
  const whatsappFull = whatsapp ? `${COUNTRY_CODE}${whatsapp}` : '';
  const needsWhatsapp = deliveryOn && channel === 'WHATSAPP' && !whatsapp;
  const [autoConsume, setAutoConsume] = useState(restaurant.autoConsumeStock ?? true);
  const [phone, setPhone] = useState(restaurant.phone ?? '');
  const [instagramUrl, setInstagramUrl] = useState(restaurant.instagramUrl ?? '');
  const [facebookUrl, setFacebookUrl] = useState(restaurant.facebookUrl ?? '');
  const [tiktokUrl, setTiktokUrl] = useState(restaurant.tiktokUrl ?? '');
  const [websiteUrl, setWebsiteUrl] = useState(restaurant.websiteUrl ?? '');
  const [reservationsOn, setReservationsOn] = useState(restaurant.reservationsEnabled ?? false);
  const [hoursDraft, setHoursDraft] = useState<HoursDraft>(() => draftFrom(restaurant.openingHours));
  const hoursError = HOUR_DAYS.some((d) => dayProblems(hoursDraft[d]).some(Boolean));
  const hoursNext = hoursPayload(hoursDraft);
  // Compared day by day in a fixed order, so a copy that changes nothing does not mark the form unsaved.
  const canonHours = (h: WeeklyHours | null) => JSON.stringify(HOUR_DAYS.map((d) => h?.[d] ?? []));
  const hoursChanged = canonHours(hoursNext) !== canonHours(restaurant.openingHours);
  const planAllowsStockUse = planAllowsAutoStock(useSubscription().subscription);
  const [justSaved, setJustSaved] = useState(false);
  const saveRef = useRef<() => void>(() => {});

  // Which tabs hold unsaved edits, so the switcher can say where they are.
  const unsaved: Partial<Record<TabKey, boolean>> = {
    restaurant:
      name !== restaurant.name ||
      legalName.trim() !== restaurant.legalName ||
      tagline !== restaurant.tagline ||
      description !== restaurant.description ||
      vatPan.trim() !== (restaurant.vatPanNumber ?? '') ||
      vatOn !== (restaurant.vatRegistered ?? false) ||
      pin?.lat !== (restaurant.latitude ?? undefined) ||
      pin?.lng !== (restaurant.longitude ?? undefined) ||
      addressName.trim() !== (restaurant.addressName ?? ''),
    branding: coverImageUrl !== restaurant.coverImageUrl || logoUrl !== restaurant.logoUrl,
    charges: Number(service) / 100 !== restaurant.serviceChargeRate || Number(tax) / 100 !== restaurant.taxRate,
    delivery:
      deliveryFee !== (restaurant.deliveryFeeAmount ?? 0) ||
      deliveryOn !== (restaurant.deliveryEnabled ?? true) ||
      pickupOn !== (restaurant.pickupEnabled ?? false) ||
      channel !== (restaurant.deliveryChannel ?? 'APP') ||
      whatsappFull !== (restaurant.whatsappNumber ?? ''),
    stock: autoConsume !== (restaurant.autoConsumeStock ?? true),
    public:
      phone.trim() !== (restaurant.phone ?? '') ||
      instagramUrl.trim() !== (restaurant.instagramUrl ?? '') ||
      facebookUrl.trim() !== (restaurant.facebookUrl ?? '') ||
      tiktokUrl.trim() !== (restaurant.tiktokUrl ?? '') ||
      websiteUrl.trim() !== (restaurant.websiteUrl ?? '') ||
      reservationsOn !== (restaurant.reservationsEnabled ?? false) ||
      hoursChanged,
  };
  const dirty = Object.values(unsaved).some(Boolean);
  const guard = useUnsavedGuard(dirty);

  const tabs = TABS.filter(
    (t) => (t.key !== 'loyalty' || (IS_LIVE_API && allows('settings:view'))) && (t.key !== 'stock' || INVENTORY_ENABLED) && (t.key !== 'printing' || (IS_LIVE_API && allows('settings:view'))),
  );
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab = tabs.find((t) => t.key === requested)?.key ?? 'restaurant';
  // Loyalty reads its rules from the server, so it is only mounted once opened — and then kept, so edits survive a tab switch.
  const [loyaltySeen, setLoyaltySeen] = useState(false);
  useEffect(() => {
    if (tab === 'loyalty') setLoyaltySeen(true);
  }, [tab]);
  const savesHere = tab !== 'loyalty' && tab !== 'activity' && tab !== 'printing';
  const legalNameError = legalName.trim() ? undefined : 'Enter the legal business name.';
  const canSave = canEdit && dirty && !busy && !whatsappError && !needsWhatsapp && !legalNameError && !hoursError;

  // ⌘S / Ctrl+S saves, as on a dish.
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

  const flashSaved = () => {
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1800);
  };

  // Only the Activity tab shows the log, so it is only read (fresh) when that tab opens.
  const onActivity = tab === 'activity';
  const audit = useAsync(async () => (onActivity ? (await listAudit(staff, 5)).rows : null), [staff, onActivity]);

  const save = () => {
    if (!canSave) return;
    // The save answers with the restaurant as stored, so that is all the dashboard needs — no re-read of the menu.
    const saved: { restaurant?: Restaurant } = {};
    void run(
      'settings',
      async () => {
        saved.restaurant = await updateSettings(staff, {
          name,
          legalName: legalName.trim(),
          tagline,
          description,
          coverImageUrl: coverImageUrl.trim() || null,
          logoUrl: logoUrl.trim() || null,
          vatPanNumber: vatPan.trim() || null,
          vatRegistered: vatOn && !!vatPan.trim(),
          addressName: pin ? addressName.trim() || null : null,
          latitude: pin?.lat ?? null,
          longitude: pin?.lng ?? null,
          serviceChargeRate: Number(service) / 100,
          taxRate: Number(tax) / 100,
          deliveryFeeAmount: deliveryFee,
          deliveryEnabled: deliveryOn,
          pickupEnabled: pickupOn,
          deliveryChannel: channel,
          whatsappNumber: whatsappFull || null,
          phone: phone.trim() || null,
          instagramUrl: instagramUrl.trim() || null,
          facebookUrl: facebookUrl.trim() || null,
          tiktokUrl: tiktokUrl.trim() || null,
          websiteUrl: websiteUrl.trim() || null,
          openingHours: hoursNext,
          reservationsEnabled: reservationsOn,
          ...(INVENTORY_ENABLED && planAllowsStockUse && { autoConsumeStock: autoConsume }),
        });
      },
    ).then((ok) => {
      if (ok && saved.restaurant) {
        applyRestaurant(saved.restaurant);
        flashSaved();
      }
    });
  };
  saveRef.current = save;

  const locked = canEdit ? undefined : 'Only an owner can change these';

  return (
    <div className={cx('w-full', canEdit && 'pb-28')}>
      <h1 className={cx(DISPLAY, 'animate-rise text-[clamp(40px,7vw,76px)] leading-[0.98] tracking-[-0.03em]')}>Settings</h1>
      <p className="mt-5 max-w-[40ch] animate-rise text-[clamp(18px,2.2vw,24px)] font-medium leading-[1.3] text-ink-2 [animation-delay:120ms]">
        {canEdit ? 'Changes apply to the next order, as soon as you save.' : 'You can look, but only an owner can change these.'}
      </p>

      <div className="mt-6 flex animate-rise flex-wrap items-center gap-2 [animation-delay:80ms]" role="group" aria-label="Settings section">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={tab === t.key}
            className={cx(CHIP, tab === t.key ? CHIP_ON : CHIP_OFF)}
            onClick={() => setParams({ tab: t.key }, { replace: true })}
          >
            <t.Icon size={15} />
            {t.label}
            {unsaved[t.key] && (
              <>
                <span aria-hidden className={cx('size-1.5 rounded-full', tab === t.key ? 'bg-white' : 'bg-flame')} />
                <span className="sr-only">, unsaved changes</span>
              </>
            )}
          </button>
        ))}
      </div>

      {tabs.some((t) => t.key === 'loyalty') && (loyaltySeen || tab === 'loyalty') && (
        <div className={cx('mt-8', tab !== 'loyalty' && 'hidden')}>
          <LoyaltySettings currency={restaurant.currency} canEdit={canEdit} />
        </div>
      )}

      <div className={cx('mt-8 grid gap-6', tab === 'loyalty' && 'hidden')} key={tab}>
        {tab === 'restaurant' && (
          <Block title="Restaurant" hint={locked} delay={0}>
            <fieldset disabled={!canEdit} className="grid gap-4 disabled:opacity-60">
              <Field label="Name" hint="What guests see on the menu.">
                <TextInput value={name} onChange={setName} maxLength={60} />
              </Field>
              <Field label="Legal business name" hint="The registered name printed on every receipt." error={legalNameError}>
                <TextInput value={legalName} onChange={setLegalName} maxLength={120} placeholder="e.g. Sekuwa Ghar Pvt. Ltd." />
              </Field>
              <Field label="Tagline" hint="Shown under the name on the diner menu.">
                <TextInput value={tagline} onChange={setTagline} maxLength={80} />
              </Field>
              <Field label="Description">
                <TextArea value={description} onChange={setDescription} maxLength={400} rows={3} />
              </Field>
              <Field label="PAN number" hint="Printed on every receipt. Leave blank to omit it.">
                <TextInput value={vatPan} onChange={setVatPan} maxLength={30} placeholder="e.g. 123456789" />
              </Field>
              <Toggle
                checked={vatOn && !!vatPan.trim()}
                onChange={(on) => {
                  if (vatPan.trim()) setVatOn(on);
                }}
                label="Registered for VAT"
                hint={vatPan.trim() ? 'On: bills are tax invoices (with VAT shown and an optional buyer PAN). Off: bills say they are not tax invoices, even though they are still numbered.' : 'Add your PAN first. Without it bills cannot be tax invoices.'}
              />
              <Field label="WhatsApp number" hint="Where delivery orders go when delivery runs through WhatsApp." error={whatsappError}>
                <TextInput
                  type="tel"
                  value={whatsapp}
                  onChange={(v) => setWhatsapp(cleanPhone(v))}
                  maxLength={10}
                  placeholder="9800000000"
                />
              </Field>
              <div>
                <span className={LABEL}>Address</span>
                <p className="mt-1.5 text-[12px] text-ink-4">Pin the restaurant on the map, then edit the name if it needs it. Delivery routes start here.</p>
                <div className="mt-2 grid gap-3">
                  <BranchAddressMap pin={pin} onPick={setPin} onAddress={setAddressName} clearOnMiss title="Where is the restaurant?" />
                  <TextInput
                    value={addressName}
                    onChange={setAddressName}
                    maxLength={200}
                    placeholder={pin ? 'Address name' : 'Set the location from the map first'}
                    disabled={!pin}
                  />
                </div>
              </div>
            </fieldset>
          </Block>
        )}

        {tab === 'public' && (
          <>
            <Block title="Contact & links" hint={locked ?? 'Shown on your public page'} delay={0}>
              <fieldset disabled={!canEdit} className="grid gap-4 disabled:opacity-60">
                <Field label="Phone" hint="Gets a Call button on the page.">
                  <TextInput type="tel" value={phone} onChange={setPhone} maxLength={30} placeholder="+977 01 4000000" />
                </Field>
                <Field label="Instagram" hint="Full link to your profile.">
                  <TextInput value={instagramUrl} onChange={setInstagramUrl} maxLength={300} placeholder="https://instagram.com/…" />
                </Field>
                <Field label="Facebook">
                  <TextInput value={facebookUrl} onChange={setFacebookUrl} maxLength={300} placeholder="https://facebook.com/…" />
                </Field>
                <Field label="TikTok">
                  <TextInput value={tiktokUrl} onChange={setTiktokUrl} maxLength={300} placeholder="https://tiktok.com/@…" />
                </Field>
                <Field label="Website">
                  <TextInput value={websiteUrl} onChange={setWebsiteUrl} maxLength={300} placeholder="https://…" />
                </Field>
              </fieldset>
            </Block>

            <Block title="Reservations" hint={locked} delay={60}>
              <fieldset disabled={!canEdit} className="disabled:opacity-60">
                <Toggle
                  checked={reservationsOn}
                  onChange={setReservationsOn}
                  label="Take reservation requests"
                  hint="Guests send a request from your page. Nothing is booked until you confirm it on Reservations."
                />
              </fieldset>
            </Block>

            <Block title="Opening hours" hint={locked ?? 'Leave every day closed to hide the open or closed badge'} delay={120}>
              <fieldset disabled={!canEdit} className="disabled:opacity-60">
                <OpeningHoursEditor value={hoursDraft} onChange={setHoursDraft} />
              </fieldset>
              <p className="mt-4 text-[12.5px] leading-relaxed text-ink-4">
                Ranges cannot run past midnight. For a close at midnight, pick 00:00 as the closing time. Times are the restaurant’s local time.
              </p>
            </Block>
          </>
        )}

        {tab === 'branding' && (
          <>
            <Block title="Logo" hint="Beside your name in the dashboard and on the diner menu" delay={0}>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                <RestaurantMark name={name || restaurant.name} logoUrl={logoUrl} className="size-28 text-[44px]" />
                <fieldset disabled={!canEdit} className="min-w-0 flex-1 disabled:opacity-60">
                  <Field label="Logo" hint="A square image works best. Upload one, or paste a URL below.">
                    <div className="flex flex-wrap items-center gap-2" data-tour="logo">
                      <ImageUpload target="restaurant-logo" aspect={1} label="Upload logo" onUploaded={setLogoUrl} />
                      {logoUrl && (
                        <button type="button" onClick={() => setLogoUrl('')} className="px-2 text-[13px] font-semibold text-ink-3 hover:text-ink">
                          Remove
                        </button>
                      )}
                    </div>
                  </Field>
                  <Field label="Image URL" className="mt-3">
                    <TextInput value={logoUrl} onChange={setLogoUrl} placeholder="https://…/logo.png" maxLength={5000} />
                  </Field>
                </fieldset>
              </div>
            </Block>

            <Block title="Cover image" hint="At the top of the diner menu" delay={60}>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                <div className="h-28 w-full shrink-0 overflow-hidden rounded-2xl ring-1 ring-hairline ring-inset sm:w-44">
                  {coverImageUrl ? (
                    <img src={coverImageUrl} alt="" className="size-full object-cover" />
                  ) : (
                    <div className="size-full bg-surface-2 bg-[radial-gradient(circle_at_50%_-10%,rgb(255_138_61/0.35),transparent_68%)]" aria-hidden />
                  )}
                </div>
                <fieldset disabled={!canEdit} className="min-w-0 flex-1 disabled:opacity-60">
                  <Field label="Photo" hint="Upload a wide, landscape photo, or paste a URL below.">
                    <ImageUpload target="restaurant-cover" aspect={16 / 9} label="Upload photo" onUploaded={setCoverImageUrl} />
                  </Field>
                  <Field label="Image URL" className="mt-3">
                    <TextInput value={coverImageUrl} onChange={setCoverImageUrl} placeholder="https://…/cover.jpg" maxLength={5000} />
                  </Field>
                </fieldset>
              </div>
            </Block>
          </>
        )}

        {tab === 'charges' && (
          <Block title="Tax & charges" hint={locked ?? 'Added to every order the moment it is placed'} delay={0}>
            <fieldset disabled={!canEdit} className="grid gap-4 disabled:opacity-60 sm:grid-cols-2" data-tour="charges">
              <Field label="Service charge" hint="Percent of the subtotal.">
                <PercentInput value={service} onChange={setService} />
              </Field>
              <Field label="Tax" hint="Percent of subtotal plus service charge.">
                <PercentInput value={tax} onChange={setTax} />
              </Field>
            </fieldset>
            <p className="mt-4 text-[12.5px] leading-relaxed text-ink-4">
              The diner app reads these from the server on every order, so a change applies to the next order placed — including one already sitting in somebody&apos;s cart.
            </p>
          </Block>
        )}

        {tab === 'delivery' && (
          <Block title="Delivery" hint={locked} delay={0}>
            <fieldset disabled={!canEdit} className="grid gap-5 disabled:opacity-60">
              <Toggle
                checked={deliveryOn}
                onChange={setDeliveryOn}
                label="Accept delivery orders"
                hint="Off: diners can still browse the menu, but can't start or place a delivery order."
              />
              {deliveryOn && (
                <>
                  <div role="radiogroup" aria-label="Delivery channel" className="grid gap-3 sm:grid-cols-2">
                    {CHANNELS.map(({ value, label, hint, Icon, tile, selected }) => (
                      <label key={value} className="relative block cursor-pointer">
                        <input type="radio" name="delivery-channel" className="peer sr-only" checked={channel === value} onChange={() => setChannel(value)} />
                        <span
                          className={cx(
                            'flex h-full gap-3.5 rounded-2xl bg-surface p-4 ring-1 ring-hairline ring-inset transition-[background-color,box-shadow] duration-200 ease-out-quart',
                            'hover:bg-surface-2/60 peer-focus-visible:ring-2 peer-focus-visible:ring-flame-2',
                            selected,
                          )}
                        >
                          <span className={cx('grid size-11 shrink-0 place-items-center rounded-xl', tile)}>
                            <Icon size={22} />
                          </span>
                          <span className="min-w-0 pr-7">
                            <span className="block text-[15px] font-semibold tracking-tight">{label}</span>
                            <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-3">{hint}</span>
                          </span>
                        </span>
                        <span
                          aria-hidden
                          className={cx(
                            'pointer-events-none absolute right-3.5 top-3.5 grid size-5 place-items-center rounded-full ring-1 ring-inset transition-colors duration-200',
                            channel === value ? 'bg-ink text-bg ring-transparent' : 'text-transparent ring-hairline-strong',
                          )}
                        >
                          <Check size={12} />
                        </span>
                      </label>
                    ))}
                  </div>
                  {needsWhatsapp && (
                    <p role="note" className="rounded-xl bg-surface-2 px-4 py-3 text-[13px] text-ink-3 ring-1 ring-hairline ring-inset">
                      Add your WhatsApp number in the{' '}
                      <button type="button" className="font-semibold text-flame-1 underline underline-offset-2" onClick={() => setParams({ tab: 'restaurant' }, { replace: true })}>
                        Restaurant
                      </button>{' '}
                      section so orders have somewhere to go.
                    </p>
                  )}
                  <Field label="Delivery fee" hint="Flat amount added to a delivery order only. Leave at 0 for none.">
                    <MoneyInput value={deliveryFee} onChange={setDeliveryFee} currency={restaurant.currency} />
                  </Field>
                </>
              )}
            </fieldset>
          </Block>
        )}

        {tab === 'delivery' && (
          <Block title="Pick up" hint={locked} delay={0}>
            <fieldset disabled={!canEdit} className="grid gap-5 disabled:opacity-60">
              <Toggle
                checked={pickupOn}
                onChange={setPickupOn}
                label="Accept pick-up orders"
                hint="On: diners can order ahead and collect at the counter, paying when they collect. Staff can always ring up a pick-up, whatever this says."
              />
            </fieldset>
          </Block>
        )}


        {tab === 'stock' && (
          <Block title="Stock" hint={locked} delay={0}>
            {planAllowsStockUse ? (
              <fieldset disabled={!canEdit} className="disabled:opacity-60">
                <Toggle
                  checked={autoConsume}
                  onChange={setAutoConsume}
                  label="Take stock off automatically"
                  hint="When the kitchen starts a dish, its recipe comes off stock. A branch or a single dish can override this."
                />
              </fieldset>
            ) : (
              <AutoConsumeLockedNote />
            )}
          </Block>
        )}

        {tab === 'printing' && <PrinterSettings canEdit={canEdit} />}

        {tab === 'activity' && (
          <>
            <Block title="Recent activity" hint="Who changed what" delay={0}>
              {audit.loading && !audit.data ? (
                <p className="py-4 text-[13.5px] text-ink-3">Loading…</p>
              ) : (audit.data ?? []).length === 0 ? (
                <p className="py-4 text-[13.5px] leading-relaxed text-ink-3">Every management action from here on is recorded with who did it and what changed.</p>
              ) : (
                <ul className="-mx-5 border-t border-hairline sm:-mx-6">
                  {(audit.data ?? []).map((entry, i) => (
                    <ActivityRow key={entry.id} entry={entry} delay={100 + Math.min(i, 4) * 40} />
                  ))}
                </ul>
              )}
              <Link to="/admin/audit" className="mt-3 inline-flex items-center gap-2 text-[13px] font-semibold text-flame-1 transition-colors hover:text-flame-2">
                <History size={15} />
                View the full audit log
              </Link>
            </Block>

            <Block title="Your access" hint={`${staff.name} · ${ROLE_LABEL[staff.role]}`} delay={60}>
              <p className="text-[14px] leading-relaxed text-ink-3">{ROLE_SCOPE[staff.role]}</p>
              <p className="mt-3 text-[12.5px] leading-relaxed text-ink-4">
                Roles are checked twice: the dashboard hides what you cannot use, and the API refuses it again if it is called anyway.
              </p>
            </Block>
          </>
        )}
      </div>

      {guard.dialog}

      {canEdit && savesHere && (
        <div
          className={cx(
            'fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 transition-[transform,opacity] duration-500 ease-spring',
            dirty || justSaved || busy ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-8 opacity-0',
          )}
          aria-hidden={!dirty && !justSaved && !busy}
        >
          <div className="flex w-full max-w-lg items-center gap-3 rounded-full bg-surface-2/90 py-2 pl-5 pr-2 shadow-deep ring-1 ring-hairline-strong ring-inset backdrop-blur-xl">
            <span className="flex min-w-0 flex-1 items-center gap-2.5 truncate text-[13.5px] text-ink-2" aria-live="polite">
              <span aria-hidden className={cx('size-2 shrink-0 rounded-full', justSaved ? 'bg-mint' : 'animate-breathe bg-gold')} />
              {justSaved ? 'Saved' : 'Unsaved changes'}
            </span>
            <button type="button" className={cx(ADMIN_GHOST, 'h-9 px-3.5')} disabled={busy || justSaved} onClick={onDiscard}>
              Discard
            </button>
            <button type="button" className={cx(ADMIN_PRIMARY, 'relative h-9 overflow-hidden px-4')} disabled={!canSave && !justSaved} onClick={save} data-tour="save-settings">
              <span aria-hidden className={cx('absolute inset-0 origin-left bg-mint transition-transform duration-500 ease-out-quart', justSaved ? 'scale-x-100' : 'scale-x-0')} />
              <span className="relative inline-flex items-center gap-1.5">
                {justSaved ? (
                  <>
                    <Check size={15} /> Saved
                  </>
                ) : busy ? (
                  'Saving…'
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

/** Deliberately quiet — no colour coding here. The full-colour, filterable
 *  version of this same row lives on the dedicated audit page (`AuditLog.tsx`),
 *  which is where a long list actually needs to be scanned at a glance. */
function ActivityRow({ entry, delay }: { entry: AuditEntry; delay: number }) {
  return (
    <li style={{ animationDelay: `${delay}ms` }} className="animate-rise flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b border-hairline px-4 py-2.5 last:border-0 sm:px-5">
      <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-4">{entry.action.replace(/_/g, ' ')}</span>
      <span className="text-[13.5px] font-semibold">{entry.subject}</span>
      <span className="ml-auto whitespace-nowrap text-[12px] text-ink-4">
        {entry.actorName} · {relativeTime(entry.at)}
      </span>
    </li>
  );
}
