import { useLayoutEffect } from 'react';
import { useState, type FormEvent } from 'react';
import { sendContact } from '../api/feedback';
import { INPUT_BOX } from '../components/admin/kit';
import { usePageTitle } from '../state/usePageTitle';
import { cx } from '../components/ui';
import { LandingNav } from './landing/Nav';
import { LandingFooter } from './landing/LandingFooter';
import { DISPLAY_MD, LEAD, RAIL } from './landing/kit';
import { ApiError } from '../api/store';

const PAGES = {
  about: {
    title: 'About us · FeastoX',
    description: 'FeastoX is restaurant software built for Nepal: QR ordering, POS, kitchen display, inventory and accounts.',
    h1: 'Software built for dining rooms in Nepal.',
    intro:
      'FeastoX puts QR table ordering, POS, kitchen display, inventory, accounts and delivery in one system, with dish ratings that only real diners can leave.',
    sections: [
      { h: 'Why we exist', p: 'Most restaurants stitch together a billing app, a notebook and a group chat. We replace that with one system that every part of the restaurant reads from.' },
      { h: 'What we believe', p: 'Software should be quick enough to use mid-service, honest about the numbers, and priced so a single-outlet restaurant can afford it.' },
    ],
  },
  contact: {
    title: 'Contact us · FeastoX',
    description: 'Get in touch with the FeastoX team for support, sales or partnerships.',
    h1: 'Talk to the FeastoX team.',
    intro: 'Questions about setup, pricing or a feature? Write to us and a person will reply.',
    sections: [],
  },
} as const;

function ContactForm() {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setState('sending');
    setError('');
    try {
      await sendContact({ name: String(f.get('name')), email: String(f.get('email')), message: String(f.get('message')) });
      setState('sent');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send your message. Please try again.');
      setState('idle');
    }
  };

  if (state === 'sent') return <p role="status" className="text-[15.5px] leading-[1.65] text-ink-2">Thanks, we got your message and will reply by email.</p>;

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-[13.5px] font-medium text-ink-2">
        Name
        <input name="name" required minLength={2} maxLength={100} autoComplete="name" className={INPUT_BOX} />
      </label>
      <label className="flex flex-col gap-1.5 text-[13.5px] font-medium text-ink-2">
        Email
        <input name="email" type="email" required maxLength={200} autoComplete="email" className={INPUT_BOX} />
      </label>
      <label className="flex flex-col gap-1.5 text-[13.5px] font-medium text-ink-2">
        Message
        <textarea name="message" required minLength={3} maxLength={2000} rows={6} className={INPUT_BOX} />
      </label>
      {error && <p role="alert" className="text-[13px] text-berry">{error}</p>}
      <button
        type="submit"
        disabled={state === 'sending'}
        className="h-11 self-start rounded-xl bg-flame-1 px-6 text-[14px] font-semibold text-white disabled:opacity-60"
      >
        {state === 'sending' ? 'Sending…' : 'Send message'}
      </button>
    </form>
  );
}

/** About and Contact share the Legal page's layout; copy is inline because it is two short pages. */
export function Company({ page }: { page: keyof typeof PAGES }) {
  const c = PAGES[page];
  usePageTitle(c.title, c.description);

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
      <main id="main" className={cx(RAIL, 'pb-20 pt-[calc(120px+var(--safe-t))] lg:pt-[calc(150px+var(--safe-t))]')}>
        <h1 className={cx(DISPLAY_MD, 'max-w-[22ch] text-ink')}>{c.h1}</h1>
        <p className={cx(LEAD, 'mt-6 max-w-[60ch]')}>{c.intro}</p>
        <div className="mt-12 max-w-[68ch]">
          {c.sections.map((s) => (
            <section key={s.h} className="mt-10">
              <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">{s.h}</h2>
              <p className="mt-2 text-[15.5px] leading-[1.65] text-ink-2">{s.p}</p>
            </section>
          ))}
          {page === 'contact' && <ContactForm />}
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
