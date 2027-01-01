import { Link, useLocation } from 'react-router-dom';
import { BrandName, BrandLogo } from '../../components/BrandName';
import { cx } from '../../components/ui';
import { QrImage } from '../../components/admin/QrCard';
import { PlayStore } from '../../components/icons';
import { APP_LINK, PLAY_STORE_URL } from '../../platform/appLinks';
import { RAIL } from './kit';
import { scrollToSection } from './motion';
import features from '../../content/features.json';
import { legal } from '../../content/legal';

const COLUMNS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: 'Product',
    links: [
      { label: 'Features', href: '#operations' },
      { label: 'Reports', href: '#dashboard' },
      { label: 'Pricing', href: '/pricing' },
    ],
  },
  { title: 'Capabilities', links: features.map((f) => ({ label: f.name, href: `/${f.slug}` })) },
  {
    title: 'Company',
    links: [
      { label: 'About us', href: '/about' },
      { label: 'Contact us', href: '/contact' },
      { label: 'Get started', href: '/get-started' },
    ],
  },
  {
    title: 'Resources',
    links: [
      { label: 'Guides', href: '/blog' },
      ...(legal.ready ? legal.pages.map((p) => ({ label: p.name, href: `/${p.slug}` })) : []),
    ],
  },
];

/**
 * Set like the back of a menu card: the statement at broadsheet size across
 * the top, the index underneath it, the small print along the bottom.
 */
export function LandingFooter() {
  const onHome = useLocation().pathname === '/';

  return (
    <footer className="rule-t bg-stock">
      <div className={cx(RAIL, 'py-16 lg:py-20')}>
        <p className="max-w-[22ch] font-display text-[clamp(28px,4.6vw,52px)] font-semibold leading-[1.05] tracking-[-0.03em] text-ink [font-optical-sizing:auto]">
          One system. <span className="italic text-flame-2">Every part of the restaurant.</span>
        </p>

        <div className="mt-14 grid gap-10 border-t border-hairline pt-10 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1.2fr_1fr_1fr]">
          <div>
            <span className="font-display text-[19px] font-semibold tracking-[-0.03em] text-ink">
              <BrandLogo />
              <BrandName />
              <span className="text-flame-1">.</span>
            </span>
            <p className="mt-3 max-w-[32ch] text-[13.5px] leading-relaxed text-ink-3">
              Restaurant software for Nepal: QR table ordering, POS, kitchen display, inventory, accounts and
              delivery, with verified dish ratings.
            </p>
            <div className="mt-8">
              <h2 className="label text-ink-4">Get the app</h2>
              <div className="mt-4 hidden size-40 overflow-hidden rounded-xl ring-1 ring-hairline ring-inset sm:block">
                <QrImage value={APP_LINK} logoUrl="/feastox-transparent-icon-2048.png" label="QR code to download the FeastoX app" />
              </div>
              <a
                href={PLAY_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Get the FeastoX app on Google Play"
                className="mt-4 inline-flex items-center gap-3 rounded-xl bg-[#171310] py-2.5 pl-3.5 pr-5 text-[#fdf6ee] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame-1"
              >
                <PlayStore size={24} />
                <span className="flex flex-col leading-none">
                  <span className="text-[9.5px] font-medium uppercase tracking-[0.08em] opacity-80">Get it on</span>
                  <span className="mt-1 text-[16px] font-semibold">Google Play</span>
                </span>
              </a>
            </div>
          </div>

          {COLUMNS.map((column) => (
            <nav key={column.title} aria-label={column.title}>
              <h2 className="label text-ink-4">{column.title}</h2>
              <ul className="mt-4 flex flex-col gap-2.5">
                {column.links.map((link) => (
                  <li key={link.label}>
                    {link.href.startsWith('#') && onHome ? (
                      <a
                        href={link.href}
                        onClick={(e) => {
                          e.preventDefault();
                          scrollToSection(link.href);
                        }}
                        className="-my-1 inline-block py-1 text-[14px] text-ink-2 transition-colors hover:text-flame-1"
                      >
                        {link.label}
                      </a>
                    ) : (
                      <Link
                        to={link.href.startsWith('#') ? `/${link.href}` : link.href}
                        className="-my-1 inline-block py-1 text-[14px] text-ink-2 transition-colors hover:text-flame-1"
                      >
                        {link.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-14 flex flex-col gap-3 border-t border-hairline pt-6 text-[12.5px] text-ink-4 sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} <BrandName />. Built for dining rooms.</span>
          {/* <span>
            Dishes, ratings and figures throughout this page come from Sekuwa Ghar, the demo restaurant you can open
            at <Link to="/demo" className="font-medium text-ink-3 underline underline-offset-2 hover:text-flame-1">/demo</Link>.
          </span> */}
        </div>
      </div>
    </footer>
  );
}
