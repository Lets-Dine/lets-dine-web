interface IconProps {
  size?: number;
  className?: string;
}

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.9,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
});

export const Star = ({ size = 14, className, filled = true }: IconProps & { filled?: boolean }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    className={className}
    fill={filled ? 'currentColor' : 'none'}
    stroke="currentColor"
    strokeWidth={filled ? 0 : 1.8}
    strokeLinejoin="round"
    aria-hidden
  >
    <path d="M12 2.6l2.86 5.8 6.4.93-4.63 4.51 1.09 6.37L12 17.2l-5.72 3.01 1.09-6.37L2.74 9.33l6.4-.93z" />
  </svg>
);

export const StarHalf = ({ size = 14, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden>
    <defs>
      <linearGradient id="halfStar">
        <stop offset="50%" stopColor="currentColor" />
        <stop offset="50%" stopColor="transparent" />
      </linearGradient>
    </defs>
    <path
      fill="url(#halfStar)"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinejoin="round"
      d="M12 2.6l2.86 5.8 6.4.93-4.63 4.51 1.09 6.37L12 17.2l-5.72 3.01 1.09-6.37L2.74 9.33l6.4-.93z"
    />
  </svg>
);

export const ChevronLeft = ({ size = 20, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M15 5l-7 7 7 7" />
  </svg>
);

export const ChevronRight = ({ size = 20, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M9 5l7 7-7 7" />
  </svg>
);

export const ChevronDown = ({ size = 20, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M5 9l7 7 7-7" />
  </svg>
);

export const Search = ({ size = 18, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.2-3.2" />
  </svg>
);

export const Plus = ({ size = 18, className }: IconProps) => (
  <svg {...base(size)} className={className} strokeWidth={2.4}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const Minus = ({ size = 18, className }: IconProps) => (
  <svg {...base(size)} className={className} strokeWidth={2.4}>
    <path d="M5 12h14" />
  </svg>
);

export const Bag = ({ size = 20, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M6 8h12l-1 12H7z" />
    <path d="M9 8V6.5a3 3 0 016 0V8" />
  </svg>
);

export const Check = ({ size = 18, className }: IconProps) => (
  <svg {...base(size)} className={className} strokeWidth={2.6}>
    <path d="M4.5 12.5l5 5 10-11" />
  </svg>
);

export const X = ({ size = 18, className }: IconProps) => (
  <svg {...base(size)} className={className} strokeWidth={2.2}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

export const Leaf = ({ size = 14, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
    <path d="M20 4c0 9-5.6 14-12 14a8.7 8.7 0 01-2.4-.33C7 12.4 12 8.4 18 7.6 12.6 7.7 7.3 10.6 4.7 15.5A9 9 0 0120 4z" />
  </svg>
);

export const Chilli = ({ size = 14, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
    <path d="M13.6 3.2c.5-.9 1.9-.6 2 .4.1 1-.5 2-1.5 2.6 2.9 1 4.9 3.8 4.9 7.1 0 4-3.2 7.3-7.2 7.3-4.6 0-7.8-3.6-9.6-8-.3-.8.5-1.6 1.3-1.2 2 .9 3.6.6 5-.6 1.6-1.5 3.2-2.4 5.1-2.5-.6-1.1-.6-2.3 0-3.1z" />
  </svg>
);

export const Clock = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 1.8" />
  </svg>
);

export const Sparkle = ({ size = 16, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
    <path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z" />
    <path d="M19 15l.9 2.6L22.5 18l-2.6.9L19 21.5l-.9-2.6L15.5 18l2.6-.9z" opacity=".7" />
  </svg>
);

export const Qr = ({ size = 22, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M4 9V5a1 1 0 011-1h4M20 9V5a1 1 0 00-1-1h-4M4 15v4a1 1 0 001 1h4M20 15v4a1 1 0 01-1 1h-4" />
    <path d="M8 8h3v3H8zM13 13h3v3h-3z" strokeWidth={1.5} />
  </svg>
);

export const Info = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5M12 8h.01" />
  </svg>
);

export const Help = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M9.6 9.4a2.5 2.5 0 0 1 4.85.85c0 1.65-2.45 2.2-2.45 3.6M12 16.6h.01" />
  </svg>
);

export const Printer = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M7 9V3.5h10V9" />
    <path d="M7 17H4.5a1.5 1.5 0 01-1.5-1.5v-5A1.5 1.5 0 014.5 9h15a1.5 1.5 0 011.5 1.5v5a1.5 1.5 0 01-1.5 1.5H17" />
    <path d="M7 14h10v6.5H7z" strokeLinejoin="round" />
  </svg>
);

export const Receipt = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M6 3h12v18l-2.5-1.5L13 21l-2.5-1.5L8 21l-2-1.5V3z" strokeLinejoin="round" />
    <path d="M9 8h6M9 12h6M9 16h3" />
  </svg>
);

export const Grid = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="4" y="4" width="7" height="7" rx="1.5" />
    <rect x="13" y="4" width="7" height="7" rx="1.5" />
    <rect x="4" y="13" width="7" height="7" rx="1.5" />
    <rect x="13" y="13" width="7" height="7" rx="1.5" />
  </svg>
);

export const Plate = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="12" cy="12" r="7.5" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

/** A wall screen: the kitchen display, as opposed to a paper ticket. */
export const Screen = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M8 20h8M12 16v4" />
  </svg>
);

export const Box = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M12 3l8 4v10l-8 4-8-4V7l8-4z" strokeLinejoin="round" />
    <path d="M4 7l8 4 8-4M12 11v10" />
  </svg>
);

export const Folder = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M4 7a1 1 0 011-1h4l2 2h8a1 1 0 011 1v9a1 1 0 01-1 1H5a1 1 0 01-1-1V7z" strokeLinejoin="round" />
  </svg>
);

export const Table = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="3" y="5" width="18" height="3" rx="1" />
    <path d="M6 8v11M18 8v11" />
  </svg>
);

export const Layers = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M12 3l8 4.5-8 4.5-8-4.5z" />
    <path d="M4 12l8 4.5 8-4.5" />
    <path d="M4 16.5l8 4.5 8-4.5" />
  </svg>
);

export const TrendUp = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M4 16l5-5 4 3 7-9" />
    <path d="M14 5h6v6" />
  </svg>
);

export const Sliders = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M4 7h10M20 7h-1M4 17h6M16 17h4" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="12" cy="17" r="2" />
  </svg>
);

export const Sun = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v1.6M12 19.4V21M4.9 4.9l1.1 1.1M18 18l1.1 1.1M3 12h1.6M19.4 12H21M4.9 19.1L6 18M18 6l1.1-1.1" />
  </svg>
);

export const Moon = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M16.5 13.2A7 7 0 119.2 4.4 5.6 5.6 0 0016.5 13.2z" />
  </svg>
);

export const Users = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="9" cy="8" r="3" />
    <path d="M3.5 19a5.5 5.5 0 0111 0" />
    <path d="M15.5 6.2a3 3 0 010 5.6M18.5 19a5 5 0 00-3.3-6.8" />
  </svg>
);

export const History = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M3.6 12a8.4 8.4 0 102.4-5.9" />
    <path d="M3.2 4v4.4h4.4" />
    <path d="M12 8v4.4l3 1.8" />
  </svg>
);

/** A bone-in steak: raw stock, the meat and produce the kitchen buys in. Path from Lucide's `beef` (ISC). */
export const Steak = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="12.5" cy="8.5" r="2.5" />
    <path d="M12.5 2a6.5 6.5 0 0 0-6.22 4.6c-1.1 3.13-.78 3.9-3.18 6.08A3 3 0 0 0 5 18c4 0 8.4-1.8 11.4-4.3A6.5 6.5 0 0 0 12.5 2Z" />
    <path d="m18.5 6 2.19 4.5a6.48 6.48 0 0 1 .31 2 6.49 6.49 0 0 1-2.6 5.2C15.4 20.2 11 22 7 22a3 3 0 0 1-2.68-1.66L2.4 16.5" />
  </svg>
);

export const Cash = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="2" y="6" width="20" height="12" rx="2.5" />
    <circle cx="12" cy="12" r="2.6" />
    <path d="M6 9.5a2 2 0 0 1-2 2M18 9.5a2 2 0 0 0 2 2M6 14.5a2 2 0 0 0-2-2M18 14.5a2 2 0 0 1 2-2" />
  </svg>
);

/** A small stack of notes: cash as a way to pay, the same glyph the mobile app uses. */
export const Notes = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M6 9V6.5A2 2 0 0 1 8 4.5h12a2 2 0 0 1 2 2V13a2 2 0 0 1-2 2h-2" />
    <rect x="2" y="9" width="16" height="10.5" rx="2" />
    <circle cx="10" cy="14.25" r="2.3" />
  </svg>
);

/** A payment card: what a card machine takes. */
export const Card = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="2" y="5" width="20" height="14" rx="2.5" />
    <path d="M2 10h20M6 15h4" />
  </svg>
);

/** How a payment method takes money, as one glyph: notes for cash, a card for a card machine, a QR for either QR. */
export const MethodKindIcon = ({ kind, size = 16, className }: IconProps & { kind: 'CASH' | 'MANUAL' | 'STATIC_QR' | 'DYNAMIC_QR' }) =>
  kind === 'CASH' ? <Notes size={size} className={className} /> : kind === 'MANUAL' ? <Card size={size} className={className} /> : <Qr size={size} className={className} />;

export const Bank = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M3 10h18L12 4 3 10z" />
    <path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 18h18M2 21h20" />
  </svg>
);

export const OpenBook = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M12 7c-1.6-1.4-4-2-8-2v13c4 0 6.4.6 8 2 1.6-1.4 4-2 8-2V5c-4 0-6.4.6-8 2z" />
    <path d="M12 7v13" />
  </svg>
);

export const Wallet = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2" />
    <rect x="3" y="7" width="18" height="13" rx="2" />
    <path d="M16 12h5v3h-5a1.5 1.5 0 0 1 0-3z" />
  </svg>
);

export const RupeeCoin = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="12" cy="12" r="9.5" />
    <path d="M9 8h6M9 11h6M9 8c2.2 0 3.5 1 3.5 2.5S11.2 13 9 13l4.5 4" />
  </svg>
);

export const Move = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <polyline points="5 9 2 12 5 15" />
    <polyline points="9 5 12 2 15 5" />
    <polyline points="15 19 12 22 9 19" />
    <polyline points="19 9 22 12 19 15" />
    <line x1="2" y1="12" x2="22" y2="12" />
    <line x1="12" y1="2" x2="12" y2="22" />
  </svg>
);

export const MapPin = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
    <circle cx="12" cy="10" r="2.4" />
  </svg>
);

export const Contact = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <circle cx="9" cy="11" r="2.2" />
    <path d="M5.8 16.2a3.4 3.4 0 016.4 0M14.5 10h3.5M14.5 13.5H18" />
  </svg>
);

/** A ticket with a perforated stub — a plan is a pass you hold. */
export const Ticket = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M3 9.5a2.5 2.5 0 0 0 0 5V17a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-2.5a2.5 2.5 0 0 0 0-5V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2z" />
    <path d="M14 5.5v13" strokeDasharray="1.6 2.6" />
  </svg>
);

export const Lock = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="5" y="11" width="14" height="9" rx="2.2" />
    <path d="M8.5 11V8.2a3.5 3.5 0 0 1 7 0V11" />
  </svg>
);

export const Alert = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M12 4.2 2.9 19.4a.9.9 0 0 0 .8 1.35h16.6a.9.9 0 0 0 .8-1.35z" />
    <path d="M12 10v4.2M12 17.2h.01" />
  </svg>
);

/* ── Platform console ────────────────────────────────────────────── */

export const Building = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M4.5 20.5V6.2a1 1 0 0 1 .7-.95l7-2.3a1 1 0 0 1 1.3.95V20.5" />
    <path d="M13.5 9.5h5a1 1 0 0 1 1 1v10M2.5 20.5h19M8 9.5h2M8 13h2M8 16.5h2" />
  </svg>
);

export const Bell = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M6 9.5a6 6 0 0 1 12 0c0 5.2 2 6.5 2 6.5H4s2-1.3 2-6.5z" />
    <path d="M10 19.5a2.2 2.2 0 0 0 4 0" />
  </svg>
);

export const Maximize = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />
  </svg>
);

export const Minimize = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M9 4v4a1 1 0 0 1-1 1H4M20 9h-4a1 1 0 0 1-1-1V4M15 20v-4a1 1 0 0 1 1-1h4M4 15h4a1 1 0 0 1 1 1v4" />
  </svg>
);

export const Volume = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M4 9.5v5h3.5l5 4v-13l-5 4z" />
    <path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" />
  </svg>
);

export const VolumeOff = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M4 9.5v5h3.5l5 4v-13l-5 4z" />
    <path d="m16 9.5 5 5M21 9.5l-5 5" />
  </svg>
);

export const Shield = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M12 3.2 4.8 6v5.6c0 4.3 2.9 7.6 7.2 9.2 4.3-1.6 7.2-4.9 7.2-9.2V6z" />
    <path d="m9 12 2.2 2.2L15.2 10" />
  </svg>
);

export const Key = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="8" cy="15" r="3.8" />
    <path d="m10.8 12.2 8.4-8.4M16 6.6l2.4 2.4M13.6 9l1.8 1.8" />
  </svg>
);

export const ArrowUpRight = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M7 17 17 7M8.5 7H17v8.5" />
  </svg>
);

export const Download = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M12 4v11M7.5 10.8 12 15.3l4.5-4.5M5 19.5h14" />
  </svg>
);

export const Copy = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="8.5" y="8.5" width="11" height="11" rx="2.2" />
    <path d="M15.5 8.5V6.7a2.2 2.2 0 0 0-2.2-2.2H6.7a2.2 2.2 0 0 0-2.2 2.2v6.6a2.2 2.2 0 0 0 2.2 2.2h1.8" />
  </svg>
);

export const Send = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M20.5 3.8 3.8 10.6l6.4 2.4 2.4 6.4z" />
    <path d="m10.2 13 4.4-4.4" />
  </svg>
);

export const Eye = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.8" />
  </svg>
);

export const Megaphone = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M4 10v4a1 1 0 0 0 1 1h2.5l8 4.2V4.8l-8 4.2H5a1 1 0 0 0-1 1z" />
    <path d="M19 9.5a3.5 3.5 0 0 1 0 5" />
  </svg>
);

export const Photo = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m4 17 5-4.5 3.5 3L16 12l4 4.5" />
  </svg>
);

export const Bike = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="5.5" cy="16.5" r="3.5" />
    <circle cx="18.5" cy="16.5" r="3.5" />
    <path d="M5.5 16.5 9 8.5h6.5l3 8M9 8.5 12 16.5h6.5M8 6h3" />
  </svg>
);

export const Handshake = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M3 11.5 8 7l4 2.5L16 7l5 4.5" />
    <path d="m3 11.5 5 4.5 2 1.8a1.6 1.6 0 0 0 2.2-2.2M13.5 15l1.8 1.6a1.6 1.6 0 0 0 2.2-2.2L13 10.5M21 11.5l-3 2.8" />
  </svg>
);

/** The WhatsApp brand mark — filled, so it takes `currentColor` rather than the stroke style of the rest. */
export const WhatsApp = ({ size = 16, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
  </svg>
);

/** The Android robot mark — filled, like the other brand marks. */
export const Android = ({ size = 16, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
    <path d="M6 18c0 .55.45 1 1 1h1v3.5c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5V19h2v3.5c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5V19h1c.55 0 1-.45 1-1V8H6v10zM3.5 8C2.67 8 2 8.67 2 9.5v7c0 .83.67 1.5 1.5 1.5S5 17.33 5 16.5v-7C5 8.67 4.33 8 3.5 8zm17 0c-.83 0-1.5.67-1.5 1.5v7c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5v-7c0-.83-.67-1.5-1.5-1.5zm-4.97-5.84l1.3-1.3c.2-.2.2-.51 0-.71-.2-.2-.51-.2-.71 0l-1.48 1.48C13.85 1.23 12.95 1 12 1c-.96 0-1.86.23-2.66.63L7.85.15c-.2-.2-.51-.2-.71 0-.2.2-.2.51 0 .71l1.31 1.31C6.97 3.26 6 5.01 6 7h12c0-1.99-.97-3.75-2.47-4.84zM10 5H9V4h1v1zm5 0h-1V4h1v1z" />
  </svg>
);

/** Google Play triangle, in the four Play colours. */
export const PlayStore = ({ size = 16, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden>
    <path fill="#00d2ff" d="M3.6 1.6c-.3.3-.5.8-.5 1.4v18c0 .6.2 1.1.5 1.4l.1.1L13.8 12.4v-.2L3.7 1.5z" />
    <path fill="#ffce00" d="M17.2 15.8 13.8 12.4v-.2l3.4-3.4.1.1 4 2.3c1.1.6 1.1 1.7 0 2.3l-4 2.3z" />
    <path fill="#f43b56" d="m17.3 15.7-3.5-3.5L3.6 22.4c.4.4 1 .4 1.7.1l12-6.8" />
    <path fill="#00f076" d="M17.3 8.7 5.3 1.9c-.7-.4-1.3-.3-1.7.1l10.2 10.2z" />
  </svg>
);

/** Stroke icons for the public restaurant page's quick actions and social row. */
export const Phone = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M5 4h3.2l1.6 4.2-2.1 1.4a11 11 0 0 0 5.7 5.7l1.4-2.1L19 14.8V18a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z" />
  </svg>
);

export const Navigate = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M12 2.8 19.6 20 12 16.2 4.4 20z" />
  </svg>
);

export const Share = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="18" cy="5.5" r="2.5" />
    <circle cx="6" cy="12" r="2.5" />
    <circle cx="18" cy="18.5" r="2.5" />
    <path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1" />
  </svg>
);

export const Globe = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c2.6 2.8 2.6 15.2 0 18M12 3c-2.6 2.8-2.6 15.2 0 18" />
  </svg>
);

export const Instagram = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="3" y="3" width="18" height="18" rx="5" />
    <circle cx="12" cy="12" r="4" />
    <circle cx="17.3" cy="6.7" r="0.6" fill="currentColor" />
  </svg>
);

export const Facebook = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="3" y="3" width="18" height="18" rx="5" />
    <path d="M13.2 21v-7.2h2.4l.4-2.8h-2.8V9.3c0-.8.3-1.4 1.4-1.4h1.4V5.4c-.3 0-1.1-.1-2.1-.1-2.1 0-3.5 1.3-3.5 3.6V11H8.2v2.8h2.4V21" />
  </svg>
);

export const TikTok = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="3" y="3" width="18" height="18" rx="5" />
    <path d="M12.5 7.5v6.6a2.6 2.6 0 1 1-2.6-2.6M12.5 7.5c.4 1.9 1.7 2.9 3.5 3" />
  </svg>
);

export const CalendarDays = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </svg>
);
