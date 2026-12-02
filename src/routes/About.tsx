import { useLayoutEffect } from 'react';
import { usePageTitle } from '../state/usePageTitle';
import { cx } from '../components/ui';
import { LandingNav } from './landing/Nav';
import { LandingFooter } from './landing/LandingFooter';
import {
  Band,
  BODY,
  DISPLAY_LG,
  DISPLAY_MD,
  DISPLAY_XL,
  LEAD,
  PrimaryCta,
  RAIL,
  SecondaryCta,
  SplitHeading,
} from './landing/kit';

const PRINCIPLES = [
  {
    h: 'Quick enough mid-service.',
    p: 'If a waiter needs more than a few taps during a rush, the software has failed. Every screen is built for hands that are already full.',
  },
  {
    h: 'Honest about the numbers.',
    p: 'Sales, costs and stock should match what happened in the room, not what someone remembered to write down at closing time.',
  },
  {
    h: 'Priced for one outlet.',
    p: 'A single restaurant should be able to start without a finance team or a long contract. Grow into more branches when you are ready.',
  },
] as const;

/** The copy is a draft until the founders confirm the story, principles and mission. */
export function About() {
  usePageTitle(
    'About us · FeastoX',
    'FeastoX is restaurant software built for Nepal: QR ordering, POS, kitchen display, inventory and accounts.',
  );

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

  return (
    <div className="min-h-dvh bg-stock text-ink">
      <LandingNav />
      <main id="main">
        {/* Hero: the sentence carries the page, no imagery needed. */}
        <section className={cx(RAIL, 'pb-20 pt-[calc(120px+var(--safe-t))] sm:pb-24 lg:pb-28 lg:pt-[calc(150px+var(--safe-t))]')}>
          <SplitHeading
            as="h1"
            text="Software for the dining room, not the back office."
            className={cx(DISPLAY_XL, 'max-w-[18ch] text-ink')}
          />
          <p className={cx(LEAD, 'mt-8 max-w-[52ch]')}>
            FeastoX brings QR ordering, POS, kitchen display, inventory, accounts and delivery into one system, so the
            people running a restaurant spend their night on service instead of stitching tools together.
          </p>
        </section>

        {/* Story: a narrow heading column against a readable text column. */}
        <Band>
          <div className={cx(RAIL, 'grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20')}>
            <h2 className={cx(DISPLAY_LG, 'text-ink lg:sticky lg:top-32 lg:self-start')}>Why FeastoX exists</h2>
            <div className="flex max-w-[60ch] flex-col gap-6">
              <p className={cx(LEAD, 'text-ink')}>
                Most restaurants run on a billing app, a notebook and a group chat. Orders get retyped, the kitchen works
                from a paper slip, and the numbers arrive a week late.
              </p>
              <p className={BODY}>
                We built FeastoX so every part of the restaurant reads from the same order. When a table orders from
                their phone, the kitchen, the bill and the stock count all know about it at the same moment. Nobody has
                to carry the information from one place to another.
              </p>
            </div>
          </div>
        </Band>

        {/* Principles: three printed rows, not cards. */}
        <Band>
          <div className={RAIL}>
            <h2 className={cx(DISPLAY_MD, 'max-w-[20ch] text-ink')}>What we hold ourselves to</h2>
            <ol className="mt-14 border-t border-hairline-strong">
              {PRINCIPLES.map((item) => (
                <li
                  key={item.h}
                  className="grid gap-4 border-b border-hairline py-10 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:gap-12 lg:py-14"
                >
                  <h3 className="font-display text-[clamp(24px,3vw,36px)] font-semibold leading-[1.1] tracking-[-0.025em] text-ink">
                    {item.h}
                  </h3>
                  <p className={cx(BODY, 'max-w-[44ch] sm:pt-2')}>{item.p}</p>
                </li>
              ))}
            </ol>
          </div>
        </Band>

        {/* Mission: the one inverted spread on the page. */}
        <Band night>
          <div className={cx(RAIL, 'flex flex-col gap-10')}>
            <p className={cx(DISPLAY_LG, 'max-w-[24ch] text-ink')}>
              Every restaurant should run on one honest record of what happened in the room.
            </p>
            <p className={cx(LEAD, 'max-w-[56ch]')}>
              Dish ratings are part of that record. They come only from diners who ordered the dish, so the next guest
              gets a true picture of what is worth ordering.
            </p>
          </div>
        </Band>

        {/* Closing call to action. */}
        <Band>
          <div className={cx(RAIL, 'flex flex-col items-start gap-8 lg:flex-row lg:items-end lg:justify-between')}>
            <h2 className={cx(DISPLAY_MD, 'max-w-[20ch] text-ink')}>Bring your restaurant onto one system.</h2>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <PrimaryCta to="/get-started" size="lg">
                Get started
              </PrimaryCta>
              <SecondaryCta to="/contact" size="lg">
                Contact us
              </SecondaryCta>
            </div>
          </div>
        </Band>
      </main>
      <LandingFooter />
    </div>
  );
}
