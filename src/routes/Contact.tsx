import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../api/store';
import { sendContact } from '../api/feedback';
import { INPUT_BOX } from '../components/admin/kit';
import { ArrowUpRight, Check, Copy, Send } from '../components/icons';
import { cx } from '../components/ui';
import { usePageTitle } from '../state/usePageTitle';
import { LandingFooter } from './landing/LandingFooter';
import { PrimaryButton, GhostButton, BODY, DISPLAY_LG, LEAD, RAIL, SplitHeading } from './landing/kit';
import { LandingNav } from './landing/Nav';

const DESKS = [
  {
    id: 'sales',
    name: 'Sales',
    email: 'sales@feastox.com',
    note: 'Pricing, plans, a walkthrough for your team, and getting your restaurant onboarded.',
  },
  {
    id: 'support',
    name: 'Support',
    email: 'support@feastox.com',
    note: 'Something not working, a question about a feature, or help with your account. Mention your restaurant name so we can find you faster.',
  },
  {
    id: 'info',
    name: 'General',
    email: 'info@feastox.com',
    note: 'Partnerships, press, feedback and anything that does not fit the other two.',
  },
] as const;

type DeskId = (typeof DESKS)[number]['id'];

function CopyEmail({ email }: { email: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(email);
    } catch {
      return; // clipboard blocked: the mailto link beside it still works
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`Copy ${email}`}
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ink-3 ring-1 ring-hairline-strong ring-inset transition-move hover:bg-surface-2 hover:text-ink active:scale-95"
    >
      {copied ? <Check size={14} className="text-mint-ink" /> : <Copy size={14} />}
      <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  );
}

function Desks() {
  return (
    <ul className="border-t border-hairline-strong">
      {DESKS.map((d) => {
        const [user, domain] = d.email.split('@');
        return (
          <li key={d.id} className="border-b border-hairline py-8 sm:py-10">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-[22px] font-semibold leading-none tracking-[-0.02em] text-ink-3">{d.name}</h2>
              <CopyEmail email={d.email} />
            </div>
            <a
              href={`mailto:${d.email}`}
              aria-label={d.email}
              className="group mt-4 inline-flex max-w-full items-center gap-3 font-display text-[clamp(26px,3.3vw,40px)] font-semibold leading-none tracking-[-0.03em] text-ink transition-colors hover:text-flame-1"
            >
              <span className="min-w-0 break-words">
                {user}
                <span className="text-ink-3 transition-colors group-hover:text-flame-1/70">@{domain}</span>
              </span>
              <ArrowUpRight
                size={24}
                className="shrink-0 text-flame-1 transition-move group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
              />
            </a>
            <p className={cx(BODY, 'mt-4 max-w-[46ch]')}>{d.note}</p>
          </li>
        );
      })}
    </ul>
  );
}

function ContactForm() {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [topic, setTopic] = useState<DeskId>('sales');
  const [error, setError] = useState('');

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const desk = DESKS.find((d) => d.id === topic)!;
    setState('sending');
    setError('');
    try {
      // The API takes name, email and message only, so the desk rides at the top of the message.
      await sendContact({
        name: String(f.get('name')),
        email: String(f.get('email')),
        message: `[${desk.name}] ${String(f.get('message'))}`,
      });
      setState('sent');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send your message. Please try again.');
      setState('idle');
    }
  };

  if (state === 'sent') {
    return (
      <div role="status" className="py-10 sm:py-14">
        <span className="grid size-12 place-items-center rounded-full bg-mint/15 text-mint-ink ring-1 ring-mint/30 ring-inset">
          <Check size={22} />
        </span>
        <h2 className="mt-6 font-display text-[28px] font-semibold tracking-[-0.02em] text-ink">Message sent.</h2>
        <p className={cx(BODY, 'mt-3 max-w-[38ch]')}>Thanks. A person on our team will reply to you by email.</p>
        <div className="mt-8">
          <GhostButton onClick={() => setState('idle')}>Write another</GhostButton>
        </div>
      </div>
    );
  }

  const field = 'flex flex-col gap-2 text-[13.5px] font-medium text-ink-2';

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <h2 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-ink sm:text-[28px]">Write to us</h2>
      <fieldset>
        <legend className="mb-2.5 text-[13.5px] font-medium text-ink-2">Who should read this?</legend>
        <div className="flex flex-wrap gap-2">
          {DESKS.map((d) => (
            <label key={d.id} className="cursor-pointer">
              <input
                type="radio"
                name="topic"
                value={d.id}
                checked={topic === d.id}
                onChange={() => setTopic(d.id)}
                className="peer sr-only"
              />
              <span className="inline-flex h-10 items-center rounded-full px-4 text-[14px] font-semibold text-ink-2 ring-1 ring-hairline-strong ring-inset transition-move hover:bg-surface-2 peer-checked:bg-flame peer-checked:text-white peer-checked:ring-0 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-flame-1">
                {d.name}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className={field}>
          Name
          <input name="name" required minLength={2} maxLength={100} autoComplete="name" className={cx(INPUT_BOX, 'h-12')} />
        </label>
        <label className={field}>
          Email
          <input name="email" type="email" required maxLength={200} autoComplete="email" className={cx(INPUT_BOX, 'h-12')} />
        </label>
      </div>

      <label className={field}>
        Message
        <textarea name="message" required minLength={3} maxLength={1900} rows={6} className={cx(INPUT_BOX, 'resize-y leading-relaxed')} />
      </label>

      {error && (
        <p role="alert" className="text-[13.5px] text-berry-ink">
          {error}
        </p>
      )}

      <div>
        <PrimaryButton type="submit" size="lg" disabled={state === 'sending'}>
          {state === 'sending' ? 'Sending...' : 'Send message'}
          <Send size={17} />
        </PrimaryButton>
      </div>
    </form>
  );
}

export function Contact() {
  usePageTitle('Contact us · FeastoX', 'Reach FeastoX sales, support or the general desk by email, or send us a message.');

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
      <main id="main" className={cx(RAIL, 'pb-24 pt-[calc(120px+var(--safe-t))] lg:pb-32 lg:pt-[calc(150px+var(--safe-t))]')}>
        <SplitHeading as="h1" text="Talk to the FeastoX team." className={cx(DISPLAY_LG, 'max-w-[26ch] text-ink')} />
        <p className={cx(LEAD, 'mt-6 max-w-[50ch]')}>
          Email the desk that fits your question, or send a message here and a person will reply.
        </p>

        <div className="mt-14 grid gap-14 lg:mt-20 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:items-start lg:gap-20">
          <Desks />

          <section
            aria-label="Send a message"
            className="night rounded-[24px] bg-[radial-gradient(520px_320px_at_100%_0%,rgb(242_112_63/0.14),transparent_70%)] p-6 shadow-deep ring-1 ring-hairline ring-inset sm:p-9 lg:sticky lg:top-28"
          >
            <ContactForm />
          </section>
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
