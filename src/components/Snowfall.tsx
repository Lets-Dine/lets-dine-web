import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';

// Seasonal: shown only when VITE_CHRISTMAS=on (see App.tsx). Off by default.
const FLAKES = 80;
const GLYPHS = ['❄', '❅', '❆', '•'];

/** Decorative falling snow. Pure CSS animation, non-interactive, off for reduced-motion. */
export function Snowfall() {
  // Quieter in the working areas (admin, platform) so it never competes with the data.
  const calm = /^\/(admin|platform)/.test(useLocation().pathname);
  const flakes = useMemo(
    () =>
      Array.from({ length: FLAKES }, () => {
        const depth = Math.random(); // 0 = far (small, slow, blurred), 1 = near (bigger, faster, crisp)
        return {
          glyph: GLYPHS[Math.floor(Math.random() * GLYPHS.length)],
          left: Math.random() * 100,
          size: 6 + depth * 10,
          fall: 16 - depth * 8 + Math.random() * 4,
          delay: -Math.random() * 20,
          drift: (Math.random() - 0.5) * 100,
          sway: 2 + Math.random() * 3,
          swayPx: 8 + Math.random() * 22,
          spin: (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 8),
          opacity: 0.6 + depth * 0.4,
          blur: depth < 0.3 ? 1 : 0,
          twinkle: Math.random() < 0.25,
        };
      }),
    [],
  );
  return (
    <div aria-hidden className={calm ? 'snowfall calm' : 'snowfall'}>
      <style>{`
        .snowfall{position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:2147483000}
        .snowfall>span{position:absolute;top:-30px;animation:snow-fall linear infinite}
        .snowfall i{display:block;font-style:normal;color:#fff;text-shadow:0 0 1px #5b8fd6,0 0 3px #5b8fd6,0 0 6px rgba(91,143,214,.6);animation:snow-sway ease-in-out infinite alternate}
        .snowfall i.tw{animation:snow-sway ease-in-out infinite alternate,snow-twinkle 1.6s ease-in-out infinite}
        @keyframes snow-fall{to{transform:translate(var(--drift),calc(100vh + 40px))}}
        @keyframes snow-sway{from{transform:translateX(calc(var(--sway)*-1)) rotate(calc(var(--spin)*-5deg))}to{transform:translateX(var(--sway)) rotate(calc(var(--spin)*5deg))}}
        @keyframes snow-twinkle{50%{filter:brightness(1.8) drop-shadow(0 0 5px #fff)}}
        .snowfall.calm>span{opacity:.3!important}
        .snowfall.calm i{text-shadow:0 0 3px rgba(150,190,255,.9)}
        .snowfall.calm .snow-ground,.snowfall.calm .snowman{opacity:.5}
        html[data-admin-theme='light'] .snowfall.calm>span{opacity:.45!important}
        html[data-admin-theme='light'] .snowfall.calm i{text-shadow:0 0 1px #5b8fd6,0 0 2px rgba(91,143,214,.7)}
        html[data-admin-theme='light'] .snowfall.calm .snow-ground,html[data-admin-theme='light'] .snowfall.calm .snowman{opacity:.7}
        .snow-ground{position:absolute;left:0;bottom:0;width:100%;height:18px;filter:drop-shadow(0 -1px 3px rgba(120,150,200,.5))}
        .snowman{position:absolute;right:20px;bottom:8px;width:84px;height:auto;animation:snowman-bob 5s ease-in-out infinite;transform-origin:50% 100%}
        @keyframes snowman-bob{50%{transform:rotate(-2deg)}}
        @media (max-width:767px){.snowfall{display:none}}
        @media (prefers-reduced-motion:reduce){.snowfall{display:none}}
      `}</style>
      <svg className="snow-ground" viewBox="0 0 400 18" preserveAspectRatio="none">
        <path fill="#fff" fillOpacity=".92" d="M0 18V9c25-8 50-8 75 0s50 6 75-1 50-7 75 0 50 7 75 0 50-8 75-1 25 4 25 4v7z" />
      </svg>
      <svg className="snowman" viewBox="0 -14 100 144">
        <g stroke="#8a5a30" strokeWidth="2.1" strokeLinecap="round" fill="none">
          <path d="M29 58L5 40M17 49L12 34M10 44L1 43M71 57L96 42M86 48L92 34M92 45L99 44" />
        </g>
        <path d="M6 104C6 86 24 73 50 73C76 73 94 86 94 104C94 120 88 128 76 128H24C12 128 6 120 6 104Z" fill="#c9cbe9" />
        <path d="M9 101C9 84 26 72 52 72C77 72 92 85 92 101C92 115 87 124 76 124H26C15 124 9 115 9 101Z" fill="#f7f7fd" />
        <ellipse cx="50" cy="62" rx="26" ry="21" fill="#c9cbe9" />
        <ellipse cx="51.5" cy="60" rx="24" ry="19.5" fill="#f7f7fd" />
        <g transform="translate(50 25.5) scale(1.28) translate(-50 -30)">
        <circle cx="50" cy="30" r="19" fill="#c9cbe9" />
        <circle cx="51" cy="29" r="17.5" fill="#f7f7fd" />
        <path d="M67 14C75 16 77 26 75 34C72 31 70 27 68 22z" fill="#d8392f" />
        <path d="M32 20C33 5 56 1 66 13C68 15 69 17 70 20C60 14 42 14 31 22z" fill="#d8392f" />
        <path d="M30 21C42 12 61 12 71 19L72 27C61 20 43 20 31 29z" fill="#eceefa" stroke="#d6d9ee" strokeWidth=".5" />
        <circle cx="75" cy="36" r="3.6" fill="#eceefa" stroke="#d6d9ee" strokeWidth=".5" />
        <g transform="translate(0 -1.5)">
        <circle cx="43" cy="32" r="2.1" fill="#25222a" />
        <circle cx="58" cy="32" r="2.1" fill="#25222a" />
        <path d="M51 35.5Q44 36 37 39Q45 41.5 51 40.5Q53 38 51 35.5z" fill="#f08a24" />
        </g>
        <g fill="#25222a" transform="translate(0 -3.5)"><circle cx="44" cy="44" r=".95" /><circle cx="47.5" cy="45.7" r=".95" /><circle cx="51.5" cy="46.2" r=".95" /><circle cx="55.5" cy="45.5" r=".95" /><circle cx="59" cy="43.8" r=".95" /></g>
        </g>
        <g transform="translate(0 -5)">
        <path d="M28 50C42 58 58 58 72 48L75 56C58 66 42 66 26 57z" fill="#d8392f" />
        <path d="M26 57C42 66 58 66 75 56L74.5 58C58 68 42 68 26.5 59z" fill="#b52a24" />
        <path d="M58 61L71 55L75 80L63 82z" fill="#d8392f" />
        <path d="M63 82L75 80L74.5 77L62.5 79z" fill="#b52a24" />
        </g>
      </svg>
      {flakes.map((f, i) => (
        <span
          key={i}
          style={{
            left: `${f.left}%`,
            fontSize: f.size,
            opacity: f.opacity,
            filter: f.blur ? 'blur(1px)' : undefined,
            animationDuration: `${f.fall}s`,
            animationDelay: `${f.delay}s`,
            ['--drift' as string]: `${f.drift}px`,
          }}
        >
          <i
            className={f.twinkle ? 'tw' : undefined}
            style={{
              animationDuration: `${f.sway}s${f.twinkle ? ',1.6s' : ''}`,
              ['--sway' as string]: `${f.swayPx}px`,
              ['--spin' as string]: f.spin,
            }}
          >
            {f.glyph}
          </i>
        </span>
      ))}
    </div>
  );
}
