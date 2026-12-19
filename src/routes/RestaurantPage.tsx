import { useEffect, useLayoutEffect, useState } from 'react';
import { clock12 } from '../components/time';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getBranches, getHighlights, getMenu, getRestaurantReviews } from '../api/diner';
import { DishImage, Price } from '../components/Bits';
import { OffersStrip, offersWithDishes } from '../components/OffersStrip';
import { RatingPill } from '../components/Rating';
import { RestaurantMark } from '../components/RestaurantMark';
import { Facebook, Globe, Instagram, MapPin, Navigate, Phone, Share, TikTok, WhatsApp, Star, CalendarDays } from '../components/icons';
import { cx } from '../components/ui';
import { localClock, openStatus } from '../domain/hours';
import type { OpenStatus } from '../domain/hours';
import type { DayKey, Dish, DishRail, PublicBranch, PublicReview, Restaurant, WeeklyHours } from '../domain/types';
import { useAsync } from '../state/useAsync';
import { usePageTitle } from '../state/usePageTitle';
import { BODY, Band, DISPLAY_LG, DISPLAY_MD, DISPLAY_XL, LEAD, PrimaryCta, RAIL, SecondaryCta, SplitHeading } from './landing/kit';
import { ReserveForm } from './restaurant/ReserveForm';
import { YourBooking } from './restaurant/YourBooking';
import { NotFound } from './NotFound';

const SITE = 'https://feastox.com';
const DAYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABEL: Record<DayKey, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const DAY_SHORT: Record<DayKey, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
/** How many dishes "Order of the house" shows: one feature and four runners-up. */
const PICKS = 5;

/** Schema.org wants `HH:MM`, so a range that closes at midnight is stated as the last minute of the day. */
const schemaTime = (t: string) => (t === '24:00' ? '23:59' : t);

function clip(text: string, max = 155) {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

/** Only fields the page itself shows, so the markup never states more than a visitor can read. */
function restaurantLd(r: Restaurant, url: string) {
  const hours = r.openingHours;
  const specs = hours
    ? DAYS.flatMap((day) =>
        (hours[day] ?? []).map((range) => ({
          '@type': 'OpeningHoursSpecification',
          dayOfWeek: DAY_LABEL[day],
          opens: range.open,
          closes: schemaTime(range.close),
        })),
      )
    : [];
  const sameAs = [r.instagramUrl, r.facebookUrl, r.tiktokUrl, r.websiteUrl, r.googleUrl].filter((u): u is string => Boolean(u));
  return {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    '@id': `${url}#restaurant`,
    name: r.name,
    description: r.description || r.tagline || undefined,
    url,
    image: r.coverImageUrl || undefined,
    logo: r.logoUrl || undefined,
    telephone: r.phone || undefined,
    address: r.addressName ? { '@type': 'PostalAddress', streetAddress: r.addressName } : undefined,
    openingHoursSpecification: specs.length ? specs : undefined,
    aggregateRating: r.ratingCount > 0 && r.avgRating != null ? { '@type': 'AggregateRating', ratingValue: r.avgRating, reviewCount: r.ratingCount } : undefined,
    sameAs: sameAs.length ? sameAs : undefined,
    hasMenu: `${url}/delivery`,
  };
}

export function useLandingChrome() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const meta = document.querySelector('meta[name="theme-color"]');
    root.setAttribute('data-page', 'landing');
    meta?.setAttribute('content', '#f6f1e7');
    return () => {
      root.removeAttribute('data-page');
      meta?.setAttribute('content', '#12100e');
    };
  }, []);
}

/** Where to go for this restaurant: its coordinates when pinned, otherwise its address as a search. */
function mapUrl(r: Restaurant, mode: 'dir' | 'search') {
  const hasPin = r.latitude != null && r.longitude != null;
  const place = hasPin ? `${r.latitude},${r.longitude}` : encodeURIComponent(r.addressName ?? r.name);
  return mode === 'dir'
    ? `https://www.google.com/maps/dir/?api=1&destination=${place}`
    : `https://www.google.com/maps/search/?api=1&query=${place}`;
}

const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

/** The stamp's two lines, and the same state as one readable sentence for assistive tech. */
function stampLines(status: OpenStatus): [string, string] {
  if (status.isOpen) return ['Open', status.closesAt ? `till ${clock12(status.closesAt)}` : 'now'];
  if (!status.next) return ['Closed', ''];
  const { day, dayOffset, time } = status.next;
  return ['Closed', dayOffset === 0 ? `opens ${clock12(time)}` : `opens ${DAY_SHORT[day]} ${clock12(time)}`];
}

function openLine(status: OpenStatus): string {
  const [a, b] = stampLines(status);
  return b ? `${a}, ${b}` : a;
}

/** `SecondaryCta`'s look for an in-page jump, which a router `Link` can't scroll to. */
const RESERVE_LINK =
  'group inline-flex h-13 w-full items-center justify-center gap-2 rounded-full bg-transparent px-7 text-[16px] font-semibold tracking-tight text-ink ring-1 ring-hairline-strong transition-move ring-inset select-none hover:bg-surface-2 active:scale-[0.97] sm:h-14 sm:w-auto sm:px-8 sm:text-[16.5px]';

/** Jump to the reservation form. The router would treat a bare `#reserve` as a navigation and reset the scroll. */
function toReserve(e: { preventDefault: () => void }) {
  e.preventDefault();
  document.getElementById('reserve')?.scrollIntoView({ behavior: 'smooth' });
}

const ACTION = 'inline-flex h-11 items-center gap-2 rounded-full bg-surface px-4 text-[14.5px] font-semibold text-ink ring-1 ring-hairline-strong ring-inset transition-move hover:bg-surface-2 active:scale-[0.97]';

function ShareAction({ title, url }: { title: string; url: string }) {
  const [note, setNote] = useState<string | null>(null);
  const share = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        // Dismissed, or unsupported on this device: fall through to copying the link.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setNote('Link copied');
    } catch {
      setNote('Copy this address: ' + url);
    }
  };
  return (
    <>
      <button type="button" onClick={share} className={ACTION}>
        <Share size={16} />
        Share
      </button>
      {note && (
        <span role="status" className="self-center text-[13px] text-ink-3">
          {note}
        </span>
      )}
    </>
  );
}

function SocialLink({ href, label, children }: { href: string; label: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className="grid size-11 place-items-center rounded-full text-ink-2 ring-1 ring-hairline-strong ring-inset transition-move hover:text-flame-1 active:scale-[0.97]"
    >
      {children}
    </a>
  );
}

/** Dishes for "Order of the house": the first rail's picks lead, then each later rail adds what it alone surfaced. */
function pickDishes(rails: DishRail[]): { dish: Dish; why: string }[] {
  const seen = new Set<string>();
  const picks: { dish: Dish; why: string }[] = [];
  for (const rail of rails) {
    for (const dish of rail.dishes) {
      if (seen.has(dish.id) || picks.length >= PICKS) continue;
      seen.add(dish.id);
      picks.push({ dish, why: rail.title });
    }
  }
  return picks;
}

/** Public restaurant page at /r/:slug: the storefront. It persuades and orients; the full menu lives on the delivery page and the table QR. */
export function RestaurantPage() {
  const { slug = '' } = useParams();
  const { data: menu, error } = useAsync(() => getMenu(slug), [slug]);
  useLandingChrome();

  const r = menu?.restaurant;
  const currency = r?.currency ?? '';
  const highlights = useAsync(() => (currency ? getHighlights(slug, currency) : Promise.resolve([] as DishRail[])), [slug, currency]);
  const branches = useAsync(() => getBranches(slug), [slug]);
  const reviews = useAsync(() => getRestaurantReviews(slug, 6).catch(() => [] as PublicReview[]), [slug]);
  // Absent `claimed` means claimed. Restaurants we set up for an owner who hasn't claimed them stay out of search.
  const indexable = Boolean(r) && r?.claimed !== false;
  usePageTitle(
    r ? `${r.name} · ${r.reservationsEnabled ? 'menu, hours and reservations' : 'menu and hours'} · FeastoX` : 'Restaurant · FeastoX',
    r ? clip(r.tagline || r.description || `Hours and top dishes at ${r.name}. Scan the code on your table to order.`) : undefined,
    undefined,
    indexable,
  );

  const reserveReady = Boolean(r?.reservationsEnabled);
  useEffect(() => {
    if (!reserveReady || window.location.hash !== '#reserve') return;
    // A shared link ending in #reserve should land on the form; a reload should not drag the visitor back to it.
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type === 'reload') {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      return;
    }
    document.getElementById('reserve')?.scrollIntoView();
  }, [reserveReady]);

  if (error) return <NotFound />;

  const url = `${SITE}/r/${encodeURIComponent(slug)}`;
  const menuPath = `/r/${encodeURIComponent(slug)}/delivery`;
  const picks = pickDishes(highlights.data ?? []);
  const running = offersWithDishes(menu?.offers, menu?.dishes ?? []);
  const quotes = reviews.data ?? [];

  return (
    <div className="min-h-dvh bg-stock text-ink">
      <main id="main" className="pt-[calc(32px+var(--safe-t))] lg:pt-[calc(56px+var(--safe-t))]">
        {menu && r && (
          <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(restaurantLd(r, url)).replace(/</g, '\\u003c') }} />
            <Hero r={r} menuPath={menuPath} />
            {r.reservationsEnabled && <YourBooking slug={slug} timezone={r.timezone} />}
            <QuickActions r={r} url={url} />
            {running.length > 0 && (
              <Band>
                <div className={RAIL}>
                  <h2 className={cx(DISPLAY_LG, 'max-w-[18ch] text-ink')}>Offers going on today.</h2>
                  <p className={cx(LEAD, 'mt-4 max-w-[54ch]')}>These offers are running today. The prices shown already have the discount taken off, and go back to normal when an offer ends.</p>
                  <OffersStrip className="mt-10" items={running} href={(d) => `/r/${encodeURIComponent(slug)}/delivery/d/${d.id}`} />
                </div>
              </Band>
            )}
            {picks.length > 0 && <OrderOfTheHouse picks={picks} slug={slug} menuPath={menuPath} />}
            {quotes.length > 0 && <Quotes quotes={quotes} />}
            <Visit r={r} branches={branches.data ?? []} />
            {r.reservationsEnabled && (
              <Band id="reserve" className="scroll-mt-6">
                <div className={RAIL}>
                  <h2 className={cx(DISPLAY_LG, 'text-ink')}>Save us a table.</h2>
                  <p className={cx(LEAD, 'mt-4 max-w-[56ch]')}>Send a request. It is not booked until the restaurant confirms it.</p>
                  <div className="mt-10">
                    <ReserveForm slug={slug} timezone={r.timezone} hours={r.openingHours} />
                  </div>
                </div>
              </Band>
            )}
            <Close r={r} menuPath={menuPath} />
          </>
        )}
      </main>
    </div>
  );
}

function Hero({ r, menuPath }: { r: Restaurant; menuPath: string }) {
  const status = openStatus(r.openingHours, r.timezone);
  return (
    <header className={cx(RAIL, 'grid items-center gap-10 pb-16 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-16 lg:pb-24')}>
      <div className="order-2 lg:order-1">
        <SplitHeading text={r.name} as="h1" className={cx(DISPLAY_XL, 'text-ink')} />
        {r.tagline && <p className={cx(LEAD, 'mt-6 max-w-[44ch]')}>{r.tagline}</p>}
        {r.ratingCount > 0 && r.avgRating != null && (
          <p className="mt-6 inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[15px] text-ink-2">
            <Star size={16} className="text-gold" />
            <b className="font-display text-[22px] font-semibold tnum text-ink">{r.avgRating.toFixed(1)}</b>
            <span className="tnum text-ink-3">
              from {r.ratingCount.toLocaleString('en-US')} {r.ratingCount === 1 ? 'rating' : 'ratings'} from diners who ordered
            </span>
          </p>
        )}
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <PrimaryCta to={menuPath} size="lg">
            {r.deliveryEnabled && r.pickupEnabled ? 'Order delivery or pick-up' : r.deliveryEnabled ? 'Order delivery' : r.pickupEnabled ? 'Order for pick-up' : 'See the menu'}
          </PrimaryCta>
          {r.reservationsEnabled && (
            <a href="#reserve" onClick={toReserve} className={RESERVE_LINK}>
              <CalendarDays size={18} />
              Reserve a table
            </a>
          )}
        </div>
        <p className="mt-6 text-[14.5px] text-ink-3">At the restaurant? Scan the code on your table to order from your seat.</p>
      </div>

      <div className="relative order-1 lg:order-2">
        {r.coverImageUrl ? (
          <img
            src={r.coverImageUrl}
            alt=""
            className="aspect-[5/4] w-full rounded-[28px] object-cover ring-1 ring-hairline shadow-deep lg:rotate-[1.4deg]"
          />
        ) : (
          <div className="grid aspect-[5/4] w-full place-items-center rounded-[28px] bg-surface-2 ring-1 ring-hairline lg:rotate-[1.4deg]">
            <RestaurantMark name={r.name} logoUrl={r.logoUrl} className="size-28 rounded-3xl text-[48px]" />
          </div>
        )}
        {r.coverImageUrl && (
          <RestaurantMark
            name={r.name}
            logoUrl={r.logoUrl}
            className="absolute -bottom-5 right-5 size-16 rounded-2xl text-[26px] shadow-lift ring-4 ring-[var(--color-bg)] sm:size-20"
          />
        )}
        {status && (
          <div
            className={cx(
              'absolute -left-1 -top-5 grid size-[104px] animate-stamp place-items-center rounded-full border-2 bg-[var(--color-bg)] text-center sm:-left-4 sm:size-[116px]',
              status.isOpen ? 'border-mint-ink text-mint-ink' : 'border-ink-3 text-ink-3',
            )}
          >
            <span className="sr-only">{openLine(status)}</span>
            <span aria-hidden className="flex flex-col items-center leading-none">
              <span className="font-display text-[26px] font-semibold tracking-[-0.02em] sm:text-[30px]">{stampLines(status)[0]}</span>
              <span className="label mt-1.5 text-[10px] tracking-[0.12em]">{stampLines(status)[1]}</span>
            </span>
          </div>
        )}
      </div>
    </header>
  );
}

function QuickActions({ r, url }: { r: Restaurant; url: string }) {
  const hasLocation = r.latitude != null || Boolean(r.addressName);
  return (
    <nav aria-label="Quick actions" className={cx(RAIL, 'flex flex-wrap gap-2.5 pb-16 lg:pb-24')}>
      {r.phone && (
        <a href={telHref(r.phone)} className={ACTION}>
          <Phone size={16} />
          Call
        </a>
      )}
      {hasLocation && (
        <a href={mapUrl(r, 'dir')} target="_blank" rel="noopener noreferrer" className={ACTION}>
          <Navigate size={16} />
          Directions
        </a>
      )}
      {r.whatsappNumber && (
        <a href={`https://wa.me/${r.whatsappNumber.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" className={ACTION}>
          <WhatsApp size={16} />
          WhatsApp
        </a>
      )}
      <ShareAction title={r.name} url={url} />
    </nav>
  );
}

function PickMeta({ dish, why }: { dish: Dish; why?: string }) {
  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <RatingPill rating={dish.stats.avgRating} count={dish.stats.ratingCount} />
        {why && <span className="text-[13px] text-ink-3">{why}</span>}
      </div>
      <Price value={dish.price} was={dish.listPrice} currency={dish.currency} className="mt-2 block text-[15.5px] text-ink-2" />
    </>
  );
}

/** What diners here rate and reorder most: one dish big, the rest beside it, each tagged with the rail that picked it. */
function OrderOfTheHouse({ picks, slug, menuPath }: { picks: { dish: Dish; why: string }[]; slug: string; menuPath: string }) {
  const [lead, ...rest] = picks;
  const dishPath = (d: Dish) => `/r/${encodeURIComponent(slug)}/delivery/d/${d.id}`;
  return (
    <Band>
      <div className={RAIL}>
        <h2 className={cx(DISPLAY_LG, 'max-w-[18ch] text-ink')}>Order of the house.</h2>
        <p className={cx(LEAD, 'mt-4 max-w-[54ch]')}>What diners here rate highest, reorder and keep coming back for. Every rating shows how many people gave it.</p>

        <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-16">
          <Link to={dishPath(lead.dish)} className="group block">
            <div className="relative overflow-hidden rounded-3xl ring-1 ring-hairline ring-inset">
              <DishImage dish={lead.dish} eager monogram="text-6xl" className="aspect-[5/4] w-full transition-transform duration-500 ease-out group-hover:scale-[1.03]" />
              <span className="label absolute left-4 top-4 rounded-full bg-[var(--color-bg)] px-3 py-1.5 text-ink">{lead.why}</span>
            </div>
            <h3 className={cx(DISPLAY_MD, 'mt-5 text-ink')}>{lead.dish.name}</h3>
            {lead.dish.description && <p className={cx(BODY, 'mt-2 max-w-[52ch]')}>{lead.dish.description}</p>}
            <PickMeta dish={lead.dish} />
          </Link>

          {rest.length > 0 && (
            <ul className="divide-y divide-hairline border-y border-hairline self-start">
              {rest.map(({ dish, why }) => (
                <li key={dish.id}>
                  <Link to={dishPath(dish)} className="group flex items-center gap-4 py-4 transition-move hover:bg-surface-2/60 sm:gap-5 sm:py-5">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-[17px] font-semibold leading-tight tracking-tight text-ink">{dish.name}</h3>
                      <PickMeta dish={dish} why={why} />
                    </div>
                    <DishImage dish={dish} className="size-20 shrink-0 rounded-2xl ring-1 ring-hairline ring-inset sm:size-24" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-12">
          <SecondaryCta to={menuPath} size="lg">
            See the full menu
          </SecondaryCta>
        </div>
      </div>
    </Band>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span role="img" aria-label={`${value} out of 5`} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={13} className={n <= value ? 'text-gold' : 'text-ink-4'} />
      ))}
    </span>
  );
}

/** Real comments from completed orders, set big. Only reviews with words in them, each naming its dish. */
function Quotes({ quotes }: { quotes: PublicReview[] }) {
  return (
    <Band night>
      <div className={RAIL}>
        <h2 className={cx(DISPLAY_LG, 'max-w-[16ch] text-ink')}>Straight from the table.</h2>
        <p className={cx(LEAD, 'mt-4 max-w-[54ch]')}>Written by diners after a completed order. Nothing is edited.</p>
        <div className="mt-12 gap-x-12 md:columns-2 lg:columns-3">
          {quotes.map((q) => (
            <figure key={q.id} className="mb-12 break-inside-avoid border-t border-hairline-strong pt-6">
              <blockquote className="font-display text-[clamp(19px,1.9vw,24px)] leading-[1.3] tracking-[-0.01em] text-ink [font-optical-sizing:auto]">
                &ldquo;{q.comment}&rdquo;
              </blockquote>
              <figcaption className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13.5px] text-ink-3">
                <Stars value={q.overall} />
                <span className="font-semibold text-ink-2">{q.dishName}</span>
                {q.wouldOrderAgain && <span>Would order again</span>}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </Band>
  );
}

function Visit({ r, branches }: { r: Restaurant; branches: PublicBranch[] }) {
  const today = localClock(new Date(), r.timezone).day;
  const hours: WeeklyHours | null = r.openingHours;
  const hasLocation = r.latitude != null || Boolean(r.addressName);
  if (!hours && !hasLocation && !r.phone && branches.length < 2) return null;
  return (
    <Band>
      <div className={cx(RAIL, 'grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-20')}>
        <div>
          <h2 className={cx(DISPLAY_LG, 'text-ink')}>Come find us.</h2>
          {r.addressName && <p className="mt-6 text-[18px] text-ink">{r.addressName}</p>}
          <div className="mt-5 flex flex-wrap gap-2.5">
            {r.phone && (
              <a href={telHref(r.phone)} className={ACTION}>
                <Phone size={16} />
                {r.phone}
              </a>
            )}
            {hasLocation && (
              <a href={mapUrl(r, 'search')} target="_blank" rel="noopener noreferrer" className={ACTION}>
                <MapPin size={16} />
                Open in Maps
              </a>
            )}
          </div>
          {branches.length > 1 && (
            <ul className="mt-10 divide-y divide-hairline border-y border-hairline">
              {branches.map((b) => (
                <li key={b.id} className="py-4">
                  <p className="font-semibold text-ink">{b.name}</p>
                  <p className="mt-1 text-[14px] text-ink-3">{b.address}</p>
                  <p className="mt-1 text-[13px] text-ink-3">
                    {b.phone && <a href={telHref(b.phone)} className="text-flame-1 underline underline-offset-4">{b.phone}</a>}
                    {b.phone && ' · '}
                    {b.isOpenNow ? 'Open now' : 'Closed now'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
        {hours && (
          <div>
            <h3 className={cx(DISPLAY_MD, 'text-ink')}>Hours</h3>
            <dl className="mt-6 divide-y divide-hairline border-y border-hairline">
              {DAYS.map((key) => {
                const ranges = hours[key] ?? [];
                const isToday = key === today;
                return (
                  <div key={key} aria-current={isToday ? 'date' : undefined} className={cx('grid grid-cols-[7rem_1fr] gap-4 py-3 text-[15px]', isToday && 'font-semibold text-ink')}>
                    <dt className={isToday ? 'text-flame-1' : 'text-ink-2'}>{DAY_LABEL[key]}</dt>
                    <dd className={cx('tnum', ranges.length === 0 && 'text-ink-3')}>
                      {ranges.length === 0 ? 'Closed' : ranges.map((x) => `${clock12(x.open)} – ${clock12(x.close)}`).join(', ')}
                    </dd>
                  </div>
                );
              })}
            </dl>
            <p className="mt-4 text-[12.5px] text-ink-3">Times are local to the restaurant.</p>
          </div>
        )}
      </div>
    </Band>
  );
}

/** The page's last word: one more way in, and wherever else the restaurant lives online. */
function Close({ r, menuPath }: { r: Restaurant; menuPath: string }) {
  const links = [
    r.instagramUrl && <SocialLink key="ig" href={r.instagramUrl} label="Instagram"><Instagram size={18} /></SocialLink>,
    r.facebookUrl && <SocialLink key="fb" href={r.facebookUrl} label="Facebook"><Facebook size={18} /></SocialLink>,
    r.tiktokUrl && <SocialLink key="tt" href={r.tiktokUrl} label="TikTok"><TikTok size={18} /></SocialLink>,
    r.websiteUrl && <SocialLink key="web" href={r.websiteUrl} label="Website"><Globe size={18} /></SocialLink>,
    r.googleUrl && <SocialLink key="g" href={r.googleUrl} label="Google"><MapPin size={18} /></SocialLink>,
  ].filter(Boolean);
  return (
    <Band>
      <div className={cx(RAIL, 'flex flex-col items-start gap-8')}>
        <h2 className={cx(DISPLAY_XL, 'max-w-[14ch] text-ink')}>Hungry yet?</h2>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <PrimaryCta to={menuPath} size="lg">
            {r.deliveryEnabled || r.pickupEnabled ? 'Order now' : 'See the menu'}
          </PrimaryCta>
          {r.reservationsEnabled && (
            <a href="#reserve" onClick={toReserve} className={RESERVE_LINK}>
              <CalendarDays size={18} />
              Reserve a table
            </a>
          )}
        </div>
        {links.length > 0 && <div className="flex flex-wrap gap-2">{links}</div>}
      </div>
    </Band>
  );
}
