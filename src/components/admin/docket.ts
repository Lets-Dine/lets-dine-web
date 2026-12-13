import type { CSSProperties } from 'react';

const FOOT = 'conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg)';
const HEAD = 'conic-gradient(from 135deg at top, #0000, #000 1deg 89deg, #0000 90deg)';

/** A docket's foot is torn from the pad — 14px teeth along the bottom edge. */
export const TORN_FOOT: CSSProperties = {
  WebkitMask: `${FOOT} 50% / 14px 100%`,
  mask: `${FOOT} 50% / 14px 100%`,
};

/** A length of till roll: torn at both ends. */
export const TORN_ENDS: CSSProperties = {
  WebkitMask: `${HEAD} top / 14px 51% repeat-x, ${FOOT} bottom / 14px 51% repeat-x`,
  mask: `${HEAD} top / 14px 51% repeat-x, ${FOOT} bottom / 14px 51% repeat-x`,
};
