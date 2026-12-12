/**
 * The pass's own alert — a new ticket landing while nobody is looking at the
 * screen still needs to be heard. One sound, one meaning: an order just came in.
 */

let newOrderAudio: HTMLAudioElement | null = null;

const KEY = 'sound-muted';

/** Staff can silence the alert on this device; it stays silent across reloads. */
export function isSoundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== '1';
  } catch {
    return true;
  }
}

export function setSoundOn(on: boolean): void {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, '1');
  } catch {
    /* storage blocked: it just won't be remembered */
  }
}

/** An order landed while the chime was still playing: it gets its own chime right after, not a cut-off of the first. */
let chimeQueued = false;

function chime(): HTMLAudioElement {
  if (!newOrderAudio) {
    const audio = new Audio('/sounds/new-order-2.mp3');
    audio.addEventListener('ended', () => {
      if (!chimeQueued) return;
      chimeQueued = false;
      void audio.play().catch(() => {});
    });
    newOrderAudio = audio;
  }
  return newOrderAudio;
}

export function playNewOrderSound(): void {
  if (typeof Audio === 'undefined' || !isSoundOn()) return;
  try {
    const audio = chime();
    if (!audio.paused && !audio.ended) {
      chimeQueued = true;
      return;
    }
    audio.currentTime = 0;
    void audio.play().catch(() => {
      /* no touch on this page yet: the next alert (they repeat) plays once primeSoundOnFirstTouch has run */
    });
  } catch {
    /* unsupported or blocked */
  }
}

/**
 * Browsers refuse sound until someone has touched the page, and Safari wants the chime element itself played inside that
 * touch. So the first tap or key press anywhere plays it once, muted, which unlocks every later alert — in a background
 * tab too. Nobody is asked to do anything: signing in or pressing any button is already that touch. Returns its cleanup.
 */
export function primeSoundOnFirstTouch(): () => void {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return () => {};
  const events = ['pointerdown', 'keydown'] as const;
  const stop = () => events.forEach((e) => window.removeEventListener(e, prime, true));
  function prime() {
    stop();
    try {
      const audio = chime();
      if (!audio.paused) return;
      audio.muted = true;
      void audio
        .play()
        .then(() => {
          audio.pause();
          audio.currentTime = 0;
        })
        .catch(() => {})
        .finally(() => {
          audio.muted = false;
        });
    } catch {
      /* unsupported: alerts simply stay silent */
    }
  }
  events.forEach((e) => window.addEventListener(e, prime, true));
  return stop;
}

let ctx: AudioContext | null = null;

/** A barely-there tick for adding (higher) or removing (lower) a dish, so a tap is felt without looking. Off when sound is muted. */
export function playTick(kind: 'add' | 'remove'): void {
  if (typeof AudioContext === 'undefined' || !isSoundOn()) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(kind === 'add' ? 1040 : 620, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.22, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.08);
  } catch {
    /* unsupported or blocked */
  }
}
