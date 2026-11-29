import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cx } from '../../components/ui';
import { QrImage } from '../../components/admin/QrCard';
import { AREAS, MENU_DISHES, VERIFIED_REVIEWS } from './data';
import { Band, BODY, DISPLAY_LG, DISPLAY_XL, LEAD, Mark, PrimaryCta, RAIL, SecondaryCta, SplitHeading } from './kit';
import { gsap, prefersReducedMotion, useReveal } from './motion';

/**
 * Landing v2 — the same product told as one story instead of a feature tour.
 *
 *   promise → the problem → one order, scene by scene → the six things that
 *   matter → ratings → how to start → who it's for.
 *
 * Only the sections that exist nowhere else live here; the FAQ, the close, the
 * rating strip and the "who it's for" index are the v1 components, untouched.
 */

/* ── 1. The promise + core functions ──────────────────────────────── */

/* ── Feature scenes ──────────────────────────────────────────────────
 * Each card is a gradient with a drawn scene behind its copy: paper tickets,
 * a floor plan, a menu card, a receipt. They are sketches of the idea, not the
 * real components, and they bleed off the card edge so the card reads as one
 * picture rather than text-plus-thumbnail. */

const PAPER = 'bg-[#fffcf6] text-[#241910] shadow-[0_14px_30px_-14px_rgb(40_20_8/0.45)]';
const CHIP = 'rounded-full px-2 py-0.5 text-[10px] font-bold';
const FLOAT = 'absolute rounded-full bg-[#fffcf6] px-3 py-1.5 text-[12px] font-semibold text-[#241910] shadow-[0_10px_22px_-10px_rgb(40_20_8/0.5)]';

function Ticket({ table, chip, chipCls, items, cls }: { table: string; chip: string; chipCls: string; items: string[]; cls: string }) {
  return (
    <div className={cx('absolute w-[176px] rounded-lg p-3.5', PAPER, cls)}>
      <div className="flex items-center justify-between">
        <b className="font-mono text-[13px]">{table}</b>
        <span className={cx(CHIP, chipCls)}>{chip}</span>
      </div>
      <ul className="mt-2.5 space-y-1.5 border-t border-dashed border-[#241910]/25 pt-2.5 text-[12px] text-[#564636]">
        {items.map((l) => <li key={l} className="flex items-center gap-2"><span className="size-1 rounded-full bg-[#d97816]" />{l}</li>)}
      </ul>
    </div>
  );
}

function OrdersScene() {
  return (
    <div className="relative h-[300px] w-[400px]">
      <Ticket cls="left-0 top-16 -rotate-6" table="T-04" chip="Ready" chipCls="bg-[#187a4e]/15 text-[#187a4e]" items={['Thukpa x2', 'Lemon soda']} />
      <Ticket cls="left-[112px] top-6 rotate-2" table="T-12" chip="Cooking" chipCls="bg-[#ffc53d]/40 text-[#8a5a08]" items={['Sekuwa x1', 'Buff momo x3', 'Chiya x2']} />
      <Ticket cls="left-[200px] top-24 rotate-[8deg]" table="Takeaway" chip="New" chipCls="bg-[#ff5e3a]/15 text-[#c2410c]" items={['Chowmein x2', 'Fries']} />
    </div>
  );
}

function Seat({ x, y, round, state, label }: { x: number; y: number; round?: boolean; state: 'free' | 'busy' | 'bill'; label: string }) {
  const fill = { free: 'bg-[#fffcf6]/80', busy: 'bg-[#2f7d4e] text-white', bill: 'bg-[#ffc53d]' }[state];
  const chair = 'absolute rounded-full bg-[#1f4d33]/35';
  return (
    <div className="absolute" style={{ left: x, top: y }}>
      <span className={cx(chair, 'left-1/2 -top-2.5 h-2 w-7 -translate-x-1/2')} />
      <span className={cx(chair, 'left-1/2 -bottom-2.5 h-2 w-7 -translate-x-1/2')} />
      <div className={cx('grid size-[62px] place-items-center text-[12px] font-bold shadow-[0_8px_16px_-8px_rgb(20_60_30/0.5)]', round ? 'rounded-full' : 'rounded-xl', fill)}>{label}</div>
    </div>
  );
}

function TablesScene() {
  return (
    <div className="relative h-[270px] w-[330px]">
      <div className="absolute inset-0 rounded-[28px] border-2 border-dashed border-[#1f4d33]/25" />
      <Seat x={24} y={34} label="A1" state="busy" />
      <Seat x={118} y={34} label="A2" state="busy" round />
      <Seat x={212} y={34} label="A3" state="free" />
      <Seat x={24} y={150} label="B1" state="free" round />
      <Seat x={118} y={150} label="B2" state="bill" />
      <Seat x={212} y={150} label="B3" state="free" round />
      <span className={cx(FLOAT, '-left-4 top-[104px] !rounded-xl !py-1')}>Ground floor</span>
      <span className={cx(FLOAT, 'right-12 top-[112px]')}><span className="mr-1.5 inline-block size-2 rounded-full bg-[#2f7d4e]" />A2 · 19:30</span>
    </div>
  );
}

function MenuScene() {
  const rows: [string, string, boolean][] = [['Chicken sekuwa', '390', true], ['Buff momo', '240', true], ['Thukpa', '260', false]];
  return (
    <div className="relative h-[260px] w-[330px]">
      <div className="absolute -right-4 top-10 size-[190px] rounded-full bg-[radial-gradient(circle_at_40%_35%,#ffe9b0_0_32%,#e9a93a_33%_36%,#fff3d0_37%_62%,#e0982a_63%_66%,#f6c86b_67%)] shadow-[0_24px_40px_-18px_rgb(120_70_0/0.55)]" />
      <div className={cx('absolute left-2 top-0 w-[210px] -rotate-3 rounded-xl p-4', PAPER)}>
        <b className="font-display text-[15px]">Mains</b>
        <ul className="mt-3 space-y-3">
          {rows.map(([n, p, on]) => (
            <li key={n} className="flex items-center gap-2.5 text-[12px]">
              <span className="size-7 shrink-0 rounded-md bg-gradient-to-br from-[#ff8a3d] to-[#ffc24b]" />
              <span className="min-w-0 flex-1"><b className="block truncate">{n}</b><span className="font-mono text-[11px] text-[#6f5c4b]">Rs. {p}</span></span>
              <span className={cx('flex h-4 w-7 items-center rounded-full p-0.5', on ? 'justify-end bg-[#2f7d4e]' : 'bg-[#241910]/20')}><span className="size-3 rounded-full bg-white" /></span>
            </li>
          ))}
        </ul>
      </div>
      <span className={cx(FLOAT, 'bottom-14 right-20')}>Sold out · off</span>
    </div>
  );
}

function CustomersScene() {
  const bubble = (cls: string, g: string, t: string) => (
    <span className={cx('absolute grid place-items-center rounded-full font-bold text-white shadow-[0_12px_22px_-10px_rgb(120_20_40/0.55)] ring-4 ring-[#fffcf6]/70', g, cls)}>{t}</span>
  );
  return (
    <div className="relative h-[260px] w-[320px]">
      <span className="absolute left-[60px] top-[10px] size-[210px] rounded-full border-2 border-dashed border-[#9f2a45]/30" />
      {bubble('left-[110px] top-[56px] size-[104px] text-[28px]', 'bg-gradient-to-br from-[#ff8a3d] to-[#d63a56]', 'AS')}
      {bubble('left-[36px] top-[118px] size-14 text-[16px]', 'bg-gradient-to-br from-[#4ecb8f] to-[#187a4e]', 'BR')}
      {bubble('left-[228px] top-[40px] size-12 text-[14px]', 'bg-gradient-to-br from-[#ffc24b] to-[#d97816]', 'PK')}
      {bubble('left-[232px] top-[150px] size-[60px] text-[16px]', 'bg-gradient-to-br from-[#c05ad6] to-[#7a2a9e]', 'SM')}
      <span className={cx(FLOAT, 'left-[74px] top-[184px]')}>Regular · 12 visits</span>
      <span className={cx(FLOAT, 'left-[150px] top-[6px] !text-[11px]')}>Usually: buff momo</span>
    </div>
  );
}

function BillingScene() {
  const zig = 'conic-gradient(from -45deg at bottom, transparent, #000 1deg 89deg, transparent 90deg) 50% / 14px 100% repeat-x';
  return (
    <div className="relative h-[280px] w-[310px]">
      <div className="absolute left-8 top-2 -rotate-2 [filter:drop-shadow(0_14px_16px_rgb(40_20_8/0.3))]">
      <div className={cx('w-[190px] rounded-t-lg px-4 pb-7 pt-4', PAPER)} style={{ mask: zig, WebkitMask: zig }}>
        <b className="block text-center font-mono text-[11px] tracking-widest text-[#8a7460]">RECEIPT · T-12</b>
        <ul className="mt-3 space-y-1.5 border-y border-dashed border-[#241910]/25 py-3 font-mono text-[11px] text-[#564636]">
          {[['Sekuwa', '390'], ['Buff momo ×3', '720'], ['Chiya ×2', '80']].map(([n, p]) => (
            <li key={n} className="flex justify-between"><span>{n}</span><span>{p}</span></li>
          ))}
        </ul>
        <div className="mt-2.5 flex items-baseline justify-between"><span className="text-[12px] font-semibold">Total</span><b className="font-mono text-[18px]">Rs. 1,190</b></div>
      </div>
      </div>
      <span className="absolute left-[150px] top-[150px] -rotate-12 rounded-md border-[3px] border-[#2f7d4e] px-3 py-0.5 font-mono text-[18px] font-bold tracking-widest text-[#2f7d4e]">PAID</span>
      <span className={cx(FLOAT, 'right-8 top-8')}>Fonepay</span>
      <span className={cx(FLOAT, 'right-10 top-[84px]')}>Split ×2</span>
    </div>
  );
}

function StockFinanceScene() {
  const stock: [string, number, string][] = [['Rice', 82, '#4ecb8f'], ['Buff', 24, '#ffc24b'], ['Oil', 56, '#4ecb8f']];
  return (
    <div className="relative h-[280px] w-[520px] max-w-full">
      <div className="absolute inset-x-0 top-0 h-[170px] overflow-hidden rounded-2xl bg-[#fffcf6]/80 p-4 ring-1 ring-black/5">
        <div className="flex items-baseline justify-between text-[#241910]">
          <span className="text-[12px] opacity-70">Sales this week</span>
          <b className="font-mono text-[16px]">Rs. 4,82,000</b>
        </div>
        <svg viewBox="0 0 480 110" className="mt-2 h-[100px] w-full" fill="none" aria-hidden="true">
          <defs><linearGradient id="bk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2f9e6a" stopOpacity=".35" /><stop offset="1" stopColor="#2f9e6a" stopOpacity="0" /></linearGradient></defs>
          <path d="M0 90 C40 80 60 60 100 66 S170 90 210 58 S290 20 330 40 S420 12 480 8 V110 H0Z" fill="url(#bk)" />
          <path d="M0 90 C40 80 60 60 100 66 S170 90 210 58 S290 20 330 40 S420 12 480 8" stroke="#2f9e6a" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </div>
      <div className="absolute left-6 right-0 top-[150px] space-y-2.5 rounded-2xl bg-[#fffcf6] p-4 text-[#241910] shadow-[0_18px_34px_-16px_rgb(40_60_40/0.45)]">
        {stock.map(([n, w, c]) => (
          <div key={n} className="flex items-center gap-3 text-[12px]">
            <span className="w-9 font-semibold">{n}</span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-[#241910]/10"><span className="block h-full rounded-full" style={{ width: `${w}%`, background: c }} /></span>
            <span className={cx('w-16 text-right font-mono text-[11px]', w < 30 ? 'font-bold text-[#c12d4c]' : 'text-[#6f5c4b]')}>{w < 30 ? 'Low · 3 kg' : `${w}%`}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

type Feature = { title: string; body: string; slug: string | null; grid: string; dark: boolean; bg: string; scene: ReactNode; sceneCls: string };

const HERO_FEATURES: Feature[] = [
  {
    title: 'Order management', body: 'Dine-in, takeaway and delivery land in one live queue, from new to served. Nothing shouted, nothing missed.',
    slug: 'qr-ordering', grid: 'sm:col-span-2 lg:col-span-7', dark: false,
    bg: 'radial-gradient(90% 90% at 100% 100%, #f8c7a4 0%, transparent 65%), linear-gradient(150deg, #fff3ea, #fde2cf)',
    scene: <OrdersScene />, sceneCls: '-bottom-6 -right-10 scale-[.82] sm:-right-6 sm:scale-100 lg:-bottom-12 lg:-right-12 lg:scale-90',
  },
  {
    title: 'Tables and spaces', body: 'Lay out every floor, see who is seated and who is waiting on the bill.',
    slug: 'table-management', grid: 'sm:col-span-2 lg:col-span-5', dark: false,
    bg: 'radial-gradient(80% 70% at 100% 100%, #cfe8cb 0%, transparent 70%), linear-gradient(160deg, #f6faee, #e3efd6)',
    scene: <TablesScene />, sceneCls: '-bottom-8 -right-12 scale-[.85] sm:right-6 sm:scale-100 lg:-right-10 lg:scale-90',
  },
  {
    title: 'Dishes and menu', body: 'Change a price or sell out a dish once. QR, POS and delivery all update.',
    slug: null, grid: 'lg:col-span-4', dark: false,
    bg: 'radial-gradient(80% 70% at 0% 100%, #ffecb5 0%, transparent 70%), linear-gradient(160deg, #fffaea, #fcefc9)',
    scene: <MenuScene />, sceneCls: '-bottom-8 -right-14 scale-[.82] sm:-right-10 sm:scale-90 lg:-right-14',
  },
  {
    title: 'Customer management', body: 'Know your regulars, what they order and when they last came in.',
    slug: null, grid: 'lg:col-span-4', dark: false,
    bg: 'radial-gradient(80% 70% at 100% 100%, #f9cdcc 0%, transparent 70%), linear-gradient(160deg, #fff6f1, #fce3dd)',
    scene: <CustomersScene />, sceneCls: '-bottom-8 -right-10 scale-[.85] sm:right-2 sm:scale-95 lg:-right-8',
  },
  {
    title: 'Billing and POS', body: 'Close a table in seconds. Split the bill, take cash or Fonepay, print the receipt.',
    slug: 'restaurant-pos', grid: 'sm:col-span-2 lg:col-span-4', dark: false,
    bg: 'radial-gradient(80% 70% at 100% 100%, #ecd7b9 0%, transparent 70%), linear-gradient(160deg, #fcf6ec, #f2e5d1)',
    scene: <BillingScene />, sceneCls: '-bottom-10 -right-6 scale-[.9] sm:right-16 sm:scale-100 lg:-right-6 lg:scale-90',
  },
  {
    title: 'Inventory and finance', body: 'Stock that drops as you sell, a low-stock nudge before you run out, and daily sales and expenses without the spreadsheet.',
    slug: null, grid: 'sm:col-span-2 lg:col-span-12', dark: false,
    bg: 'radial-gradient(70% 90% at 90% 100%, #bfe3cd 0%, transparent 65%), linear-gradient(140deg, #f3f9f1, #dcefe0)',
    scene: <StockFinanceScene />, sceneCls: '-bottom-10 left-5 -right-12 sm:left-[320px] sm:right-8 lg:left-auto lg:right-12',
  },
];

export function HeroV2() {
  const heroRef = useRef<HTMLElement>(null);
  const gridRef = useReveal<HTMLDivElement>();

  useEffect(() => {
    const root = heroRef.current;
    if (!root || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      const q = gsap.utils.selector(root);
      gsap.set(q('[data-hero-rise]'), { opacity: 0, y: 24 });
      gsap.to(q('[data-hero-rise]'), {
        opacity: 1, y: 0, duration: 0.8, ease: 'power3.out', stagger: 0.09, delay: 0.1,
      });
    }, root);
    return () => ctx.revert();
  }, []);

  return (
    <section
      ref={heroRef}
      className="relative overflow-hidden bg-stock pt-[calc(112px+var(--safe-t))] lg:pt-[calc(136px+var(--safe-t))]"
    >
      {/* ── Product introduction ────────────────────── */}
      <div className={cx(RAIL, 'text-center')}>
        <p data-hero-rise className="label text-ink-4">
          Restaurant software for Nepal <span className="text-xl">🇳🇵</span>
        </p>
        <h1
          data-hero-rise
          className={cx(DISPLAY_XL, 'mx-auto mt-5 max-w-[16ch] text-balance text-ink')}
        >
          Your whole restaurant,{' '}
          <span className="italic text-flame-2">in one place.</span>
        </h1>
        <p data-hero-rise className={cx(LEAD, 'mx-auto mt-6 max-w-[52ch]')}>
          Ordering, kitchen tickets, billing, stock, analytics and
          ratings&nbsp;&mdash; one system built for restaurants and cafes in Nepal.
        </p>
        <div data-hero-rise className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <PrimaryCta to="/get-started" size="lg">
            Start free trial
          </PrimaryCta>
          <SecondaryCta to="/pricing" size="lg">
            See pricing
          </SecondaryCta>
        </div>
      </div>

      {/* ── Core functions bento grid ───────────────── */}
      <div ref={gridRef} className={cx(RAIL, 'mt-20 pb-20 sm:mt-24 sm:pb-24 lg:mt-32 lg:pb-32')}>
        <h2 data-reveal className="label flex items-center justify-center gap-2.5 text-ink-4">
          <span className="h-px w-6 bg-hairline-strong" aria-hidden />
          Everything you need
          <span className="h-px w-6 bg-hairline-strong" aria-hidden />
        </h2>

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-12">
          {HERO_FEATURES.map((f) => {
            const inner = (
              <>
                <div
                  className={cx(
                    'pointer-events-none absolute origin-bottom-right transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-safe:group-hover:-translate-y-2 motion-safe:group-hover:-rotate-1',
                    f.sceneCls,
                  )}
                  aria-hidden="true"
                >
                  {f.scene}
                </div>
                <div className="relative z-10 p-7 sm:p-9">
                  <h3 className={cx('font-display text-[26px] font-semibold leading-[1.1] tracking-[-0.02em] text-balance sm:text-[30px]', f.dark ? 'text-[#fff4e8]' : 'text-[#241910]')}>
                    {f.title}
                  </h3>
                  <p className={cx('mt-3 max-w-[30ch] text-[15px] leading-[1.6] text-pretty lg:max-w-[34ch]', f.dark ? 'text-[#fff4e8]/75' : 'text-[#46372a]')}>
                    {f.body}
                  </p>
                </div>
              </>
            );
            const cls = 'relative block h-full min-h-[460px] overflow-hidden rounded-[28px] shadow-lift ring-1 ring-black/5 ring-inset transition-move sm:min-h-[420px] lg:min-h-[400px]';
            const style = { backgroundImage: f.bg };
            return (
              <div key={f.title} data-reveal className={f.grid}>
                {f.slug ? (
                  <Link to={`/${f.slug}`} style={style} className={cx(cls, 'group hover:-translate-y-0.5')}>
                    {inner}
                  </Link>
                ) : (
                  <div style={style} className={cls}>{inner}</div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ── 2. The problem ───────────────────────────────────────────────── */

export function ProblemV2() {
  const ref = useReveal<HTMLElement>();
  const lost = ['Orders shouted across the room', 'A drink the bar never saw', 'Stock counted on paper', 'Accounts left until midnight'];

  return (
    <Band ref={ref} rule={false} className="bg-stock">
      <div className={cx(RAIL, 'lg:grid lg:grid-cols-12 lg:gap-10')}>
        <div className="lg:col-span-7">
          <Mark>The hard part</Mark>
          <SplitHeading text="The food is the easy part." className={cx(DISPLAY_LG, 'mt-5 text-ink')} />
          <p data-reveal className={cx(LEAD, 'mt-6 max-w-[42ch]')}>
            Most of the work is everything around the food.
          </p>
        </div>
        <ul className="mt-12 flex flex-col lg:col-span-5 lg:mt-0 lg:self-end">
          {lost.map((line, i) => (
            <li key={line} data-reveal className="flex gap-4 border-t border-hairline-strong py-4 text-[17px] text-ink-2 last:border-b">
              <span className="label mt-1 text-flame-1">0{i + 1}</span>
              {line}
            </li>
          ))}
        </ul>
      </div>
    </Band>
  );
}

/* ── 3. One order, scene by scene ─────────────────────────────────── */

/** One order, the same three dishes, in every scene. 450 + 320 + 520 = 1,290. */
const ORDER = [MENU_DISHES[0], MENU_DISHES[1], MENU_DISHES[3]];

/**
 * The story's right-hand side is one stage, not six scenes. Five things stay
 * on it all night and change pose each chapter — the order slip (always the
 * same three dishes), the surface it lands on, a role badge, a clock and a
 * notification toast — while small floating widgets drift in and out around
 * them. Everything slides, resizes, tilts and swaps contents, so the eye
 * follows one order through the building.
 */

const MORPH = 'transition-[transform,width,height,opacity,border-radius,box-shadow] duration-[900ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none';
const SPRING = 'cubic-bezier(0.34, 1.32, 0.64, 1)';
const SETTLE = 'cubic-bezier(0.22, 1, 0.36, 1)';

type Pose = { x: number; y: number; w: number; h: number; r: number; s?: number; o?: number };

const place = (p: Pose): CSSProperties => ({
  width: p.w,
  height: p.h,
  opacity: p.o ?? 1,
  transform: `translate(${p.x}px, ${p.y}px) rotate(${p.r}deg) scale(${p.s ?? 1})`,
});

// Stage is 560 × 520. One pose per chapter: table, kitchen, counter, store, accounts, ratings.
const SLIP: (Pose & { radius: number })[] = [
  { x: 70, y: 36, w: 250, h: 448, r: 0, radius: 34 },
  { x: 36, y: 70, w: 236, h: 340, r: -4, radius: 14 },
  { x: 130, y: 36, w: 268, h: 420, r: 0, radius: 14 },
  { x: 20, y: 50, w: 232, h: 300, r: -5, s: 0.92, radius: 14 },
  { x: 20, y: 60, w: 232, h: 300, r: -4, s: 0.8, radius: 14 },
  { x: 28, y: 80, w: 232, h: 310, r: -5, s: 0.9, radius: 14 },
];

const SURFACE: Pose[] = [
  { x: 350, y: 110, w: 180, h: 250, r: 6 },
  { x: 296, y: 40, w: 244, h: 400, r: 0 },
  { x: 380, y: 130, w: 170, h: 250, r: 3 },
  { x: 250, y: 70, w: 290, h: 380, r: 2 },
  { x: 250, y: 40, w: 290, h: 430, r: 0 },
  { x: 246, y: 50, w: 294, h: 420, r: 2 },
];

const BADGE: Pose[] = [
  { x: 6, y: 200, w: 52, h: 52, r: 0 },
  { x: 230, y: 8, w: 52, h: 52, r: 0 },
  { x: 56, y: 190, w: 52, h: 52, r: 0 },
  { x: 200, y: 372, w: 52, h: 52, r: 0 },
  { x: 192, y: 350, w: 52, h: 52, r: 0 },
  { x: 190, y: 410, w: 52, h: 52, r: 0 },
];
const BADGE_COLOR = ['#bc3b22', '#c2701a', '#2f7d4e', '#3f8a63', '#b8862f', '#b3294a'];
const BADGE_ICON: GlyphName[] = ['phone', 'chef', 'wallet', 'box', 'chart', 'star'];

const CLOCK: Pose[] = [
  { x: 100, y: 0, w: 116, h: 28, r: 0 },
  { x: 60, y: 26, w: 116, h: 28, r: -3 },
  { x: 150, y: 2, w: 116, h: 28, r: 0 },
  { x: 30, y: 10, w: 116, h: 28, r: -2 },
  { x: 30, y: 20, w: 116, h: 28, r: 0 },
  { x: 40, y: 36, w: 116, h: 28, r: -2 },
];
const CLOCK_TEXT = ['7:42 pm', '7:43 pm', '8:36 pm', '10:50 pm', '11:40 pm', 'Next morning'];

const TOAST: Pose[] = [
  { x: 290, y: 380, w: 164, h: 52, r: 2 },
  { x: 40, y: 430, w: 164, h: 52, r: -2 },
  { x: 392, y: 420, w: 164, h: 52, r: 2 },
  { x: 20, y: 372, w: 164, h: 52, r: -2 },
  { x: 20, y: 350, w: 164, h: 52, r: 2 },
  { x: 20, y: 410, w: 164, h: 52, r: -2 },
];
const TOAST_TEXT: [GlyphName, string, string][] = [
  ['check', 'Sent to kitchen', 'Table 12 · 3 dishes'],
  ['bell', 'Bar sees it too', '2 drinks queued'],
  ['printer', 'Bill ready', 'Rs. 1,290 · T-12'],
  ['truck', 'Reorder chicken', '10 kg · supplier'],
  ['chart', 'Auto-added', 'Rs. 1,290 to sales'],
  ['star', 'New 5★ review', 'Verified order'],
];

/* ── Drawn icons and dish glyphs (no photos) ─────────────────────── */

type GlyphName = 'phone' | 'scan' | 'bell' | 'flame' | 'coin' | 'printer' | 'truck' | 'warn' | 'trend' | 'thumb' | 'heart' | 'check' | 'user' | 'clock' | 'chef' | 'wallet' | 'box' | 'chart' | 'star' | 'fork';

const GLYPHS: Record<GlyphName, ReactNode> = {
  phone: <><rect x="5" y="2" width="14" height="20" rx="2" /><path d="M12 18h.01" /></>,
  scan: <><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" /><path d="M4 12h16" /></>,
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>,
  flame: <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z" />,
  coin: <><circle cx="12" cy="12" r="9" /><path d="M8 7.5h8M8 11h8M10 7.5c4.5 0 4.5 6 0 6l4.5 4" /></>,
  printer: <><path d="M6 9V3h12v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M7 14h10v7H7z" /></>,
  truck: <><path d="M3 6h11v10H3zM14 9h4l3 3v4h-7" /><circle cx="7" cy="18" r="2" /><circle cx="17" cy="18" r="2" /></>,
  warn: <><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17h.01" /></>,
  trend: <><path d="m3 17 6-6 4 4 8-8" /><path d="M15 7h6v6" /></>,
  thumb: <path d="M7 11v9H3v-9h4zm0 0 4-8c1.5 0 2.5 1 2.5 2.5V9H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7" />,
  heart: <path d="M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z" />,
  check: <path d="M20 6 9 17l-5-5" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  chef: <><path d="M17 21a1 1 0 0 0 1-1v-5.35c0-.457.316-.844.727-1.041a4 4 0 0 0-2.134-7.589 5 5 0 0 0-9.186 0 4 4 0 0 0-2.134 7.588c.411.198.727.585.727 1.041V20a1 1 0 0 0 1 1Z" /><path d="M6 17h12" /></>,
  wallet: <><path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14v12H5a2 2 0 0 1-2-2V5" /><path d="M16 13h2" /></>,
  box: <><path d="M21 8 12 3 3 8v8l9 5 9-5V8z" /><path d="m3 8 9 5 9-5M12 13v8" /></>,
  chart: <><path d="M3 3v18h18" /><path d="M7 15v3M12 10v8M17 6v12" /></>,
  star: <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="currentColor" />,
  fork: <path d="M7 3v8M4 3v5a3 3 0 0 0 6 0V3M7 11v10M17 3c-2 2-3 5-3 8h3v10" />,
};

function Glyph({ name, size = 18 }: { name: GlyphName; size?: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {GLYPHS[name]}
    </svg>
  );
}

type Dish = 'skewer' | 'momo' | 'bowl';
const DISH_TILE: Record<Dish, string> = { skewer: 'bg-[#ffe4d0]', momo: 'bg-[#fff1c9]', bowl: 'bg-[#dcefe0]' };
const ORDER_DISHES: Dish[] = ['skewer', 'momo', 'bowl'];

/** A drawn dish on a tinted tile — stands in for the photographs. */
function DishTile({ kind, size = 40 }: { kind: Dish; size?: number }) {
  return (
    <span className={cx('grid shrink-0 place-items-center rounded-lg', DISH_TILE[kind])} style={{ width: size, height: size }}>
      <svg aria-hidden="true" viewBox="0 0 40 40" width={size * 0.8} height={size * 0.8}>
        {kind === 'skewer' && (
          <>
            <path d="M5 35 35 5" stroke="#8a5a2b" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="14" cy="26" r="5.5" fill="#c2552b" />
            <circle cx="21" cy="19" r="6" fill="#d9732d" />
            <circle cx="28" cy="12" r="5.5" fill="#b0421f" />
          </>
        )}
        {kind === 'momo' && (
          <>
            <path d="M4 27a16 12 0 0 1 32 0c0 3-3 5-6 5H10c-3 0-6-2-6-5z" fill="#fff6e2" stroke="#d9a65a" strokeWidth="2" />
            <path d="M12 18l2 8M20 16v10M28 18l-2 8" stroke="#d9a65a" strokeWidth="1.8" strokeLinecap="round" />
          </>
        )}
        {kind === 'bowl' && (
          <>
            <path d="M4 21h32a16 14 0 0 1-32 0z" fill="#f4b36b" stroke="#c2701a" strokeWidth="2" />
            <path d="M13 15c-2-3 2-4 0-7M20 15c-2-3 2-4 0-7M27 15c-2-3 2-4 0-7" stroke="#b9a58d" strokeWidth="1.8" strokeLinecap="round" fill="none" />
          </>
        )}
      </svg>
    </span>
  );
}

/* ── Floating widgets ────────────────────────────────────────────── */

const WIDGET_CHIP = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#fffcf6] px-3 py-1.5 text-[12px] font-semibold text-[#241910] shadow-[0_10px_22px_-10px_rgb(40_20_8/0.5)]';

const orb = (name: GlyphName, bg: string) => (
  <span className="grid size-11 place-items-center rounded-full text-white shadow-[0_12px_22px_-10px_rgb(40_20_8/0.55)]" style={{ background: bg }}>
    <Glyph name={name} size={20} />
  </span>
);
const tag = (name: GlyphName, text: string, tone: string) => (
  <span className={WIDGET_CHIP}>
    <span className={tone}><Glyph name={name} size={14} /></span>
    {text}
  </span>
);

type Fx = 'pop' | 'rise' | 'drop' | 'spin';
const FX_HIDDEN: Record<Fx, string> = {
  pop: 'scale(0.3)',
  rise: 'translateY(28px) scale(0.9)',
  drop: 'translateY(-36px) scale(0.9)',
  spin: 'rotate(-140deg) scale(0.3)',
};

const FLOATERS: { at: number; x: number; y: number; r?: number; fx: Fx; node: ReactNode }[] = [
  { at: 0, x: 356, y: 40, r: -6, fx: 'pop', node: orb('scan', 'linear-gradient(135deg,#ff8a3d,#bc3b22)') },
  { at: 0, x: 352, y: 444, r: 2, fx: 'rise', node: tag('user', 'Guest or waiter', 'text-[#bc3b22]') },
  { at: 0, x: 500, y: 52, r: 8, fx: 'drop', node: orb('user', 'linear-gradient(135deg,#ffc24b,#c2701a)') },

  { at: 1, x: 14, y: 14, r: -8, fx: 'drop', node: orb('bell', 'linear-gradient(135deg,#ffc24b,#d97816)') },
  { at: 1, x: 40, y: 486, r: -2, fx: 'rise', node: tag('flame', 'Cooking · 6 min', 'text-[#c2410c]') },
  { at: 1, x: 214, y: 446, r: 3, fx: 'pop', node: tag('chef', 'Bar · 2 drinks', 'text-[#8a5a08]') },

  { at: 2, x: 50, y: 100, r: -10, fx: 'spin', node: orb('coin', 'linear-gradient(135deg,#ffd479,#b8862f)') },
  { at: 2, x: 396, y: 30, r: 3, fx: 'pop', node: tag('check', 'Fonepay received', 'text-[#187a4e]') },
  { at: 2, x: 500, y: 76, r: 8, fx: 'drop', node: orb('printer', 'linear-gradient(135deg,#8fb7a0,#2f7d4e)') },

  { at: 3, x: 24, y: 440, r: -6, fx: 'pop', node: orb('truck', 'linear-gradient(135deg,#7fc4a0,#2f7a52)') },
  { at: 3, x: 80, y: 446, r: 2, fx: 'rise', node: tag('box', '− 0.6 kg chicken', 'text-[#2f7a52]') },
  { at: 3, x: 24, y: 484, r: -2, fx: 'rise', node: tag('warn', 'Low · chicken', 'text-[#bc3b22]') },

  { at: 4, x: 24, y: 410, r: -6, fx: 'spin', node: orb('trend', 'linear-gradient(135deg,#ffd479,#b8862f)') },
  { at: 4, x: 80, y: 416, r: 2, fx: 'rise', node: tag('trend', '+12% vs last Sat', 'text-[#187a4e]') },
  { at: 4, x: 200, y: 450, r: 8, fx: 'drop', node: orb('coin', 'linear-gradient(135deg,#ffc24b,#d97816)') },

  { at: 5, x: 24, y: 472, r: -6, fx: 'pop', node: orb('thumb', 'linear-gradient(135deg,#f08aa0,#b3294a)') },
  { at: 5, x: 80, y: 478, r: 2, fx: 'rise', node: tag('check', 'Would order again', 'text-[#187a4e]') },
  { at: 5, x: 500, y: 8, r: 10, fx: 'spin', node: orb('star', 'linear-gradient(135deg,#ffd479,#d97816)') },
  { at: 5, x: 236, y: 472, r: 6, fx: 'drop', node: orb('heart', 'linear-gradient(135deg,#ff9aa8,#c12d4c)') },
];

function Floaters({ step }: { step: number }) {
  const seen: Record<number, number> = {};
  return (
    <>
      {FLOATERS.map((f, k) => {
        const idx = (seen[f.at] = (seen[f.at] ?? -1) + 1);
        const on = f.at === step;
        return (
          <div key={k} aria-hidden className="absolute left-0 top-0 z-30" style={{ transform: `translate(${f.x}px, ${f.y}px) rotate(${f.r ?? 0}deg)` }}>
            <div
              className="transition-[transform,opacity] motion-reduce:transition-none"
              style={{
                opacity: on ? 1 : 0,
                transform: on ? 'none' : FX_HIDDEN[f.fx],
                transitionDuration: on ? '750ms' : '220ms',
                transitionDelay: on ? `${420 + idx * 120}ms` : '0ms',
                transitionTimingFunction: on ? SPRING : 'ease-in',
              }}
            >
              <div className="animate-[morph-bob_4.6s_ease-in-out_infinite] motion-reduce:animate-none" style={{ animationDelay: `${-k * 0.85}s`, animationPlayState: on ? 'running' : 'paused' }}>
                {f.node}
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}

/** Stacks several versions of one slot; the old one blurs away, then the new one sharpens in. */
function Layers({ step, className, children }: { step: number; className?: string; children: ReactNode[] }) {
  return (
    <div className={cx('relative', className)}>
      {children.map((child, i) => (
        <div
          key={i}
          aria-hidden={i !== step}
          className={cx(
            'absolute inset-0 transition-[opacity,translate,filter] motion-reduce:transition-none',
            i === step ? 'translate-y-0 opacity-100 blur-none duration-500 delay-[350ms]' : 'pointer-events-none translate-y-1.5 opacity-0 blur-[3px] duration-200',
          )}
        >
          {child}
        </div>
      ))}
    </div>
  );
}

/** Eases a number toward a new target, so a total visibly ticks up when its chapter arrives. */
function useCount(target: number) {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  const reduced = prefersReducedMotion();
  useEffect(() => {
    if (reduced || from.current === target) return;
    const start = from.current;
    const t0 = performance.now() + 500;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - t0) / 1400));
      const v = Math.round(start + (target - start) * (1 - Math.pow(1 - k, 3)));
      from.current = v;
      setValue(v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, reduced]);
  return reduced ? target : value;
}

const KITCHEN_OTHERS: { table: string; state: string; chip: string; dish: Dish; line: string }[] = [
  { table: 'Table 4', state: 'Cooking', chip: 'bg-[#ffc53d]/40 text-[#8a5a08]', dish: 'bowl', line: 'Thakali Set' },
  { table: 'Delivery 31', state: 'Ready', chip: 'bg-[#187a4e]/15 text-[#187a4e]', dish: 'momo', line: 'Steam Momo' },
];

const STOCK_ROWS = [
  { name: 'Chicken thigh', left: '6.2 kg', width: '28%', low: true },
  { name: 'Momo wrappers', left: '320 pc', width: '70%', low: false },
  { name: 'Mustard oil', left: '14 L', width: '62%', low: false },
  { name: 'Rice', left: '40 kg', width: '84%', low: false },
];

const LEDGER_ROWS = [['Table 12 settled', '+ 1,290'], ['Supplier paid', '− 18,300'], ['Rent paid', '− 45,000']];

const HEAD: [string, string, string][] = [
  ['Sekuwa Ghar', 'Table 12', 'bg-[#241910]/8 text-[#564636]'],
  ['Table 12', 'New', 'bg-[#ff5e3a]/15 text-[#c2410c]'],
  ['Sekuwa Ghar', 'Table 12', 'bg-[#241910]/8 text-[#564636]'],
  ['Table 12', 'Settled', 'bg-[#187a4e]/15 text-[#187a4e]'],
  ['Table 12', 'Settled', 'bg-[#187a4e]/15 text-[#187a4e]'],
  ['Table 12', 'Ordered', 'bg-[#241910]/8 text-[#564636]'],
];

function MorphStage({ step, label, decorative }: { step: number; label: string; decorative?: boolean }) {
  const slip = SLIP[step];
  const sales = useCount(step >= 4 ? 84260 : 82970);
  const surfaceBase = 'absolute left-0 top-0 z-10 overflow-hidden rounded-2xl p-[18px]';
  const slipEase = `transform 1000ms ${SPRING}, width 900ms ${SETTLE}, height 900ms ${SETTLE}, border-radius 900ms ${SETTLE}, box-shadow 900ms ${SETTLE}`;
  return (
    <div role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : label} aria-hidden={decorative || undefined} className="relative h-[302px] w-[325px] sm:h-[416px] sm:w-[448px] lg:h-[520px] lg:w-[560px]">
      {/* A soft glow that drifts through each chapter's colour — the only backdrop. */}
      <span
        aria-hidden
        className="absolute left-1/2 top-1/2 size-[72%] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-70 blur-3xl transition-colors duration-1000 motion-reduce:transition-none"
        style={{ backgroundColor: CHAPTERS[step].tint }}
      />
      <div aria-hidden className="absolute left-0 top-0 h-[520px] w-[560px] origin-top-left scale-[.58] sm:scale-[.8] lg:scale-100">
        {/* The surface the order lands on: QR tent → kitchen board → payment tray → stock → ledger → review. */}
        <div className={cx(surfaceBase, PAPER, MORPH)} style={place(SURFACE[step])}>
          <Layers step={step} className="h-full">
            {[
              <div key="qr" className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <b className="text-[13px]">Scan to order</b>
                <div className="relative size-[124px]">
                  <QrImage value="https://feastox.com/" logoUrl="/feastox-icon.svg" className="rounded-md" />
                  <span className="absolute -inset-x-1.5 top-0 h-0.5 animate-[morph-scan_2s_ease-in-out_infinite_alternate] rounded-full bg-[#bc3b22] shadow-[0_0_10px_#bc3b22] motion-reduce:animate-none" />
                </div>
                <span className="text-[12px] text-[#756757]">Table 12</span>
              </div>,
              <div key="kitchen" className="flex h-full flex-col">
                <b className="text-[13px]">Kitchen</b>
                <ul className="mt-3 space-y-2.5">
                  {KITCHEN_OTHERS.map((t) => (
                    <li key={t.table} className="rounded-xl bg-[#f6f1e7] p-2.5">
                      <div className="flex items-center justify-between"><b className="text-[12px]">{t.table}</b><span className={cx(CHIP, t.chip)}>{t.state}</span></div>
                      <div className="mt-2 flex items-center gap-2.5"><DishTile kind={t.dish} size={44} /><p className="text-[12px] text-[#564636]">{t.line}</p></div>
                    </li>
                  ))}
                </ul>
              </div>,
              <div key="pay" className="flex h-full flex-col gap-2.5">
                <b className="text-[13px]">Take payment</b>
                <span className="rounded-full bg-[#bc3b22] py-2 text-center text-[12px] font-semibold text-white">Cash</span>
                <span className="rounded-full bg-[#ece4d5] py-2 text-center text-[12px] font-semibold text-[#564636]">Fonepay</span>
                <span className="rounded-full bg-[#ece4d5] py-2 text-center text-[12px] font-semibold text-[#564636]">Split</span>
              </div>,
              <div key="stock" className="flex h-full flex-col">
                <div className="flex items-center justify-between"><b className="text-[13px]">Stock</b><span className={cx(CHIP, 'bg-[#ff5e3a]/15 text-[#c2410c]')}>1 to buy</span></div>
                <ul className="mt-4 flex flex-col gap-3.5">
                  {STOCK_ROWS.map((r) => (
                    <li key={r.name}>
                      <div className="flex justify-between text-[12.5px]"><span className="text-[#564636]">{r.name}</span><span className={cx('font-mono tabular-nums', r.low ? 'font-bold text-[#bc3b22]' : '')}>{r.left}</span></div>
                      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[#241910]/10"><span className={cx('block h-full rounded-full', r.low ? 'bg-[#bc3b22]' : 'bg-[#2f7a52]')} style={{ width: r.width }} /></span>
                    </li>
                  ))}
                </ul>
              </div>,
              <div key="books" className="flex h-full flex-col">
                <span className="text-[12.5px] text-[#756757]">Sales today</span>
                <b className="mt-1 font-mono text-[30px] tabular-nums tracking-tight">Rs. {sales.toLocaleString('en-IN')}</b>
                <ul className="mt-4 divide-y divide-[#241910]/10 text-[13px]">
                  {LEDGER_ROWS.map(([n, v]) => <li key={n} className="flex justify-between py-2.5 text-[#564636]"><span>{n}</span><span className="font-mono tabular-nums text-[#241910]">{v}</span></li>)}
                </ul>
              </div>,
              <div key="review" className="flex h-full flex-col">
                <div className="grid h-[150px] place-items-center rounded-xl bg-gradient-to-br from-[#ffd9a8] to-[#fbcfc6]">
                  <DishTile kind="skewer" size={92} />
                </div>
                <span className="mt-3 flex gap-0.5 text-[#b8862f]">{[0, 1, 2, 3, 4].map((i) => <Glyph key={i} name="star" size={15} />)}</span>
                <p className="mt-2 text-[13.5px] leading-[1.45]">&ldquo;{VERIFIED_REVIEWS[0].text}&rdquo;</p>
                <p className="mt-2 text-[12px] text-[#756757]">{VERIFIED_REVIEWS[0].name} · ordered it</p>
              </div>,
            ]}
          </Layers>
        </div>

        {/* The order itself — same three dishes in every chapter, with a little overshoot when it lands. */}
        <div
          className="absolute left-0 top-0 z-20 flex flex-col justify-between overflow-hidden bg-[#fffcf6] p-4 text-[#241910] motion-reduce:!transition-none"
          style={{
            ...place(slip),
            borderRadius: slip.radius,
            boxShadow: step === 0 ? '0 0 0 7px #0a0807, 0 30px 50px -20px rgb(40 20 8 / 0.55)' : '0 0 0 0 #0a080700, 0 14px 30px -14px rgb(40 20 8 / 0.45)',
            transition: slipEase,
          }}
        >
          <Layers step={step} className="h-7 shrink-0">
            {HEAD.map(([l, r, chip], i) => (
              <div key={i} className="flex items-center justify-between"><b className="text-[13px]">{l}</b><span className={cx(CHIP, chip)}>{r}</span></div>
            ))}
          </Layers>
          <ul className="space-y-2.5 border-y border-dashed border-[#241910]/20 py-3">
            {ORDER.map((d, i) => (
              <li key={d.name} className="flex items-center gap-2.5">
                <DishTile kind={ORDER_DISHES[i]} />
                <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{d.name}</span>
                <span className="font-mono text-[12px] tabular-nums">{d.price.replace('Rs. ', '')}</span>
              </li>
            ))}
          </ul>
          <Layers step={step} className="h-10 shrink-0">
            {[
              <div key="0" className="rounded-full bg-[#bc3b22] py-2.5 text-center text-[12.5px] font-semibold text-white">Order · Rs. 1,290</div>,
              <div key="1" className="flex items-center justify-between pt-2 text-[12px] text-[#756757]"><span>3 dishes</span><b className="text-[#bc3b22]">Just now</b></div>,
              <div key="2" className="flex items-center justify-between rounded-xl bg-[#ece4d5] px-3 py-2.5"><span className="text-[12.5px] font-semibold">Total</span><b className="font-mono text-[15px] leading-none tabular-nums">Rs. 1,290</b></div>,
              <p key="3" className="pt-2 text-center text-[12px] font-semibold text-[#1f6340]">Taken off stock</p>,
              <div key="4" className="flex items-center justify-between pt-2 text-[12px] text-[#756757]"><span>Added to today</span><b className="font-mono text-[#1f6340]">+ 1,290</b></div>,
              <p key="5" className="pt-2 text-center text-[12px] text-[#756757]">Rs. 1,290 · ordered</p>,
            ]}
          </Layers>
        </div>

        {/* Who is touching the order right now: guest → cook → cashier → storekeeper → owner → guest. */}
        <div className={cx('absolute left-0 top-0 z-30 rounded-full text-white shadow-[0_14px_26px_-12px_rgb(40_20_8/0.6)] transition-[transform,width,height,background-color]', 'duration-[900ms] ease-[cubic-bezier(0.34,1.32,0.64,1)] motion-reduce:transition-none')} style={{ ...place(BADGE[step]), backgroundColor: BADGE_COLOR[step] }}>
          <span key={step} className="absolute inset-0 animate-[morph-ring_1100ms_ease-out_forwards] rounded-full border-2 motion-reduce:hidden" style={{ borderColor: BADGE_COLOR[step] }} />
          <Layers step={step} className="size-full">
            {BADGE_ICON.map((n) => <span key={n} className="grid size-full place-items-center"><Glyph name={n} size={24} /></span>)}
          </Layers>
        </div>

        {/* The clock keeps time with the left-hand timeline. */}
        <div className={cx('absolute left-0 top-0 z-30 rounded-full bg-[#241910] text-[#fff4e8] shadow-[0_10px_22px_-10px_rgb(40_20_8/0.6)]', MORPH)} style={place(CLOCK[step])}>
          <Layers step={step} className="size-full">
            {CLOCK_TEXT.map((t) => (
              <span key={t} className="flex size-full items-center justify-center gap-1.5 font-mono text-[12px] font-semibold tabular-nums"><Glyph name="clock" size={13} />{t}</span>
            ))}
          </Layers>
        </div>

        {/* A notification toast that follows the order around. */}
        <div className={cx('absolute left-0 top-0 z-30 rounded-2xl p-2.5', PAPER, MORPH)} style={place(TOAST[step])}>
          <Layers step={step} className="size-full">
            {TOAST_TEXT.map(([icon, title, sub]) => (
              <span key={title} className="flex size-full items-center gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#241910] text-[#fff4e8]"><Glyph name={icon} size={16} /></span>
                <span className="min-w-0 leading-tight"><b className="block truncate text-[12px]">{title}</b><span className="block truncate text-[11px] text-[#756757]">{sub}</span></span>
              </span>
            ))}
          </Layers>
        </div>

        {/* Counter: the bill gets stamped. */}
        <span
          className="absolute left-0 top-0 z-30 rounded-md border-[3px] border-[#2f7d4e] px-3 py-0.5 font-mono text-[18px] font-bold tracking-widest text-[#2f7d4e] motion-reduce:!transition-none"
          style={{
            opacity: step === 2 ? 1 : 0,
            transform: `translate(240px, 343px) rotate(-14deg) scale(${step === 2 ? 1 : 1.7})`,
            // Slams in after the slip has landed; on the way out it fades first and only then resets its size.
            transition: step === 2 ? `opacity 400ms 600ms, transform 600ms 600ms ${SPRING}` : 'opacity 200ms, transform 0ms 250ms',
          }}
        >
          PAID
        </span>

        <Floaters step={step} />
      </div>
    </div>
  );
}

const CHAPTERS: { id?: string; time: string; place: string; title: string; body: string; tint: string }[] = [
  {
    time: '7:42 pm',
    place: 'Table',
    title: 'The order starts at the table.',
    body: 'A guest scans the QR and orders from their own phone, no app or account. Or a waiter takes the order on their device. It lands in the same place.',
    tint: '#f8c7a4',
  },
  {
    time: '7:43 pm',
    place: 'Kitchen',
    title: 'The kitchen already has it.',
    body: 'The kitchen and the bar each see their own ticket, the moment the order is placed.',
    tint: '#ffe6a0',
  },
  {
    time: '8:36 pm',
    place: 'Counter',
    title: 'The bill is ready.',
    body: 'Take cash, Fonepay, or split it. The total is already worked out.',
    tint: '#ecd7b9',
  },
  {
    time: '10:50 pm',
    place: 'Store',
    title: 'Stock goes down as you sell.',
    body: 'Each dish takes its ingredients off the stock, so you can see what to buy next.',
    tint: '#cfe8cb',
  },
  {
    id: 'dashboard',
    time: '11:40 pm',
    place: 'Accounts',
    title: 'Today’s sales are already in.',
    body: 'Every bill you settle is added as you go. Nothing to type in at the end of the night.',
    tint: '#bfe3cd',
  },
  {
    time: 'Next morning',
    place: 'Ratings',
    title: 'Guests rate what they ate.',
    body: 'Only someone who ordered the dish can rate it, so the scores are real.',
    tint: '#f9cdcc',
  },
];

/**
 * The spine of the page. On wide screens the chapters scroll past on the left
 * while one large scene stays put on the right and swaps to match the chapter
 * nearest the middle of the screen; on a phone every chapter carries its own
 * scene.
 */
export function NightJourney() {
  const ref = useReveal<HTMLElement>();
  const [active, setActive] = useState(0);
  const items = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    // The chapter nearest the middle of the screen wins. A center-band observer
    // misfires here: the chapters are tall enough that two of them overlap it.
    let frame = 0;
    const pick = () => {
      frame = 0;
      const mid = window.innerHeight / 2;
      let best = 0;
      let bestDist = Infinity;
      items.current.forEach((el, i) => {
        if (!el) return;
        const box = el.getBoundingClientRect();
        const dist = Math.abs(box.top + box.height / 2 - mid);
        if (dist < bestDist) {
          bestDist = dist;
          best = i;
        }
      });
      setActive(best);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(pick);
    };
    pick();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <Band id="story" ref={ref} rule={false} className="overflow-x-clip bg-stock text-ink">
      <div className={cx(RAIL, 'max-w-[900px] text-center')}>
        <SplitHeading text="See one order, start to finish." className={cx(DISPLAY_LG, 'text-ink')} />
        <p data-reveal className={cx(LEAD, 'mx-auto mt-6 max-w-[42ch]')}>
          From the table to the bill, nothing is typed twice.
        </p>
      </div>

      <div className={cx(RAIL, 'mt-16 lg:grid lg:grid-cols-12 lg:gap-14')}>
        <ol className="flex flex-col gap-16 lg:col-span-5 lg:gap-0">
          {CHAPTERS.map((c, i) => (
            <li
              key={c.title}
              id={c.id}
              ref={(el) => {
                items.current[i] = el;
              }}
              className={cx('relative transition-opacity duration-500 lg:flex lg:min-h-[78vh] lg:flex-col lg:justify-center lg:pl-10', i !== active && 'lg:opacity-30')}
            >
              {/* Timeline spine: one rule through every chapter, a dot on each. */}
              <span className="absolute bottom-0 left-[5px] top-0 hidden w-px bg-hairline-strong lg:block" aria-hidden />
              <span
                className={cx(
                  'absolute left-0 top-1/2 hidden size-[11px] -translate-y-1/2 rounded-full ring-4 ring-bg transition-colors duration-500 lg:block',
                  i === active ? 'bg-flame-2' : 'bg-hairline-strong',
                )}
                aria-hidden
              />
              <p className="flex items-baseline gap-3 text-[13px] text-ink-3">
                <span className="font-mono font-semibold tabular-nums text-flame-1">{c.time}</span>
                {c.place}
              </p>
              <h3 className="mt-3 max-w-[18ch] font-display text-[clamp(26px,3.2vw,40px)] font-semibold leading-[1.08] tracking-[-0.024em] text-ink">
                {c.title}
              </h3>
              <p className={cx(BODY, 'mt-4 max-w-[44ch] text-[16.5px]')}>{c.body}</p>
              <div className="mt-8 flex justify-center lg:hidden">
                <MorphStage step={i} label={c.title} decorative />
              </div>
            </li>
          ))}
        </ol>

        <div className="hidden lg:col-span-7 lg:block">
          <div className="sticky top-0 flex h-dvh items-center justify-center">
            <MorphStage step={active} label={CHAPTERS[active].title} />
          </div>
        </div>
      </div>
    </Band>
  );
}

/* ── 4. The six things that matter ────────────────────────────────── */

export function KeyThings() {
  const ref = useReveal<HTMLElement>();

  return (
    <Band id="operations" ref={ref} className="bg-stock">
      <div className={cx(RAIL, 'max-w-[900px] text-center')}>
        <Mark className="justify-center">What’s included</Mark>
        <SplitHeading text="The six things you actually use." className={cx(DISPLAY_LG, 'mt-5 text-ink')} />
      </div>
      <ul className={cx(RAIL, 'mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3')}>
        {AREAS.map((a, i) => {
          const card = (
            <>
              <span className="label text-flame-1">0{i + 1}</span>
              <h3 className="mt-6 font-display text-[24px] font-semibold tracking-[-0.02em] text-ink">{a.title}</h3>
              <p className="mt-2 max-w-[34ch] text-[15px] leading-[1.6] text-ink-2">{a.body}</p>
            </>
          );
          const cls = 'block h-full rounded-[20px] bg-surface p-6 shadow-lift ring-1 ring-hairline ring-inset transition-move';
          return (
            <li key={a.title} data-reveal>
              {a.slug ? (
                <Link to={`/${a.slug}`} className={cx(cls, 'hover:-translate-y-0.5')}>
                  {card}
                </Link>
              ) : (
                <div className={cls}>{card}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Band>
  );
}

/* ── 5. How to start ──────────────────────────────────────────────── */

const STEPS = [
  { n: '01', title: 'Make an account', body: 'A few minutes, on any phone or computer. The trial is free.' },
  { n: '02', title: 'Add your menu', body: 'Add your dishes and prices, then print a QR code for each table.' },
  { n: '03', title: 'Take an order', body: 'A guest scans, the kitchen cooks, and you take the payment.' },
];

export function StartSteps() {
  const ref = useReveal<HTMLElement>();

  return (
    <Band ref={ref} rule={false} className="bg-stock">
      <div className={cx(RAIL, 'max-w-[900px] text-center')}>
        <Mark className="justify-center">Start here</Mark>
        <SplitHeading text="Ready before the lunch rush." className={cx(DISPLAY_LG, 'mt-5 text-ink')} />
      </div>
      <ol className={cx(RAIL, 'mt-14 grid gap-10 lg:grid-cols-3 lg:gap-12')}>
        {STEPS.map((s) => (
          <li key={s.n} data-reveal className="border-t border-hairline-strong pt-6">
            <span className="font-mono text-[44px] font-bold leading-none tracking-tight text-flame-1">{s.n}</span>
            <h3 className="mt-6 font-display text-[24px] font-semibold tracking-[-0.02em] text-ink">{s.title}</h3>
            <p className={cx(BODY, 'mt-2 max-w-[34ch]')}>{s.body}</p>
          </li>
        ))}
      </ol>
      <div data-reveal className="mt-12 flex justify-center">
        <PrimaryCta to="/get-started" size="lg">
          Start free trial
        </PrimaryCta>
      </div>
    </Band>
  );
}
