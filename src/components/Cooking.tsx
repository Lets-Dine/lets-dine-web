import type { CSSProperties } from 'react';
import { cx } from './ui';

/** Ingredients that leave the pan on the flick: where they land sideways (dx), how high they go (hop), how far they spin (rot). */
const BITS = [
  { x: 40, y: 54, r: 4.2, fill: 'fill-gold', dx: -5, hop: -30, rot: -160, delay: 0 },
  { x: 52, y: 53, r: 3.6, fill: 'fill-leaf', dx: 3, hop: -38, rot: 200, delay: 0.05 },
  { x: 63, y: 54, r: 4.4, fill: 'fill-flame-3', dx: 6, hop: -27, rot: 140, delay: 0.1 },
  { x: 72, y: 55, r: 3.2, fill: 'fill-mint', dx: -3, hop: -34, rot: -220, delay: 0.03 },
];

const FLAMES = [
  { x: 31, lo: 0.6, hi: 0.9 },
  { x: 41, lo: 0.75, hi: 1.05 },
  { x: 51, lo: 0.85, hi: 1.2 },
  { x: 61, lo: 0.75, hi: 1.05 },
  { x: 71, lo: 0.6, hi: 0.9 },
];

const SIZE = { sm: 'w-20', md: 'w-32', lg: 'w-48' } as const;

/**
 * A pan on the burner: it tosses, the ingredients leave and land in time with the flick, steam rises off them.
 * Everything is user-space units in one SVG, so `size` only scales it. Under reduced motion it holds still,
 * ingredients resting in the pan.
 */
export function Cooking({ size = 'md', className }: { size?: keyof typeof SIZE; className?: string }) {
  const box = '[transform-box:fill-box]';
  return (
    <svg viewBox="0 0 120 100" className={cx(SIZE[size], 'h-auto text-ink-3', className)} aria-hidden>
      {FLAMES.map(({ x, lo, hi }, i) => (
        <g key={x} className={cx(box, 'origin-bottom animate-flicker')} style={{ '--lo': lo, '--hi': hi, animationDelay: `${i * 0.16}s` } as CSSProperties}>
          <path d={`M${x - 4.5} 88C${x - 5} 83 ${x - 1} 81 ${x} 75C${x + 1} 81 ${x + 5} 83 ${x + 4.5} 88Z`} className="fill-flame-3" />
          <path d={`M${x - 2.4} 88C${x - 2.6} 85 ${x - 0.6} 84 ${x} 80.5C${x + 0.6} 84 ${x + 2.6} 85 ${x + 2.4} 88Z`} className="fill-flame-1" />
        </g>
      ))}
      <rect x="22" y="88" width="58" height="5" rx="2.5" className="fill-ink-4" />

      {[44, 60, 76].map((x, i) => (
        <path
          key={x}
          d={`M${x} 40c-4-4 4-8 0-12s4-8 0-12`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          className="animate-steam opacity-50"
          style={{ animationDelay: `${i * 0.6}s` }}
        />
      ))}

      <g className={cx(box, 'origin-[100%_50%] animate-toss')}>
        {BITS.map((b) => (
          <circle
            key={b.x}
            cx={b.x}
            cy={b.y}
            r={b.r}
            className={cx(b.fill, box, 'origin-center animate-hop')}
            style={{ '--dx': `${b.dx}px`, '--hop': `${b.hop}px`, '--rot': `${b.rot}deg`, animationDelay: `${b.delay}s` } as CSSProperties}
          />
        ))}
        <path d="M18 56h68l-4 14a10 10 0 0 1-9.6 7.5H31.6A10 10 0 0 1 22 70z" className="fill-ink-2" />
        <rect x="18" y="56" width="68" height="3" rx="1.5" className="fill-ink" opacity="0.5" />
        <rect x="84" y="58" width="32" height="6" rx="3" className="fill-ink-3" />
      </g>
    </svg>
  );
}
