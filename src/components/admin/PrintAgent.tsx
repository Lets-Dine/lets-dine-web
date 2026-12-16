import { useEffect } from 'react';
import { Sheet } from './Sheet';
import { SheetHeader } from './delivery';
import { BTN_GHOST, cx } from '../ui';
import { IS_LIVE_API } from '../../api/http';
import { subscribeToPrintQueue } from '../../api/kitchen';
import { claimJob, listPendingJobs, markJobFailed, markJobPrinted } from '../../api/printers';
import type { PrintJob } from '../../api/printers';
import { buildJobSlip } from '../../printing/escpos';
import type { Paper } from '../../printing/escpos';
import { connect, listLocalDevices, printRaw, targetOf } from '../../printing/qz';
import { answerReceiptPrinter, clearFailure, setPickerReady, getState, pruneFailures, recordFailure, retryAll, useStore } from '../../printing/store';
import { useAuth } from '../../state/AuthContext';
import { Alert } from '../icons';
import { ADMIN_GHOST } from './kit';
import { usePrinters } from '../../state/queries';

/** After a failed slip, wait this long before trying the same job again on its own; doubles each failure in a row. */
const RETRY_AFTER_MS = 30_000;
const RETRY_CAP_MS = 10 * 60_000;
// ponytail: no max attempts; a slip that never prints still tries every 10 minutes. Cap it + require manual Retry if that's too chatty.
const retryDelayMs = (attempts: number) => Math.min(RETRY_AFTER_MS * 2 ** (attempts - 1), RETRY_CAP_MS);
/** Mirrors the server's claim TTL: a slip another PC or phone holds becomes ours to take this long after its claim. */
const CLAIM_TTL_MS = 5 * 60_000;
// ponytail: a slow safety net under the events and the timers below, for whatever they could still miss. Drop it if it never fires usefully.
const SAFETY_LOOK_MS = 5 * 60_000;

const SLIP_LABEL = { KITCHEN: 'KOT', BAR: 'BOT' } as const;
const PAPER: Record<PrintJob['printer']['paperWidth'], Paper> = { MM80: '80mm', MM58: '58mm' };

const labelOf = (job: PrintJob) => `${job.tickets.map((t) => `${SLIP_LABEL[t.station]} #${t.number}`).join(' + ')} → ${job.printer.name}`;

const CLAIMANT = crypto.randomUUID();
const LOAD_TIMEOUT_MS = 15_000;
const PRINT_TIMEOUT_MS = 30_000;

/** A request or a printer that never answers must fail, not freeze every slip behind it. */
function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what} timed out`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** Slips that came out on this PC but couldn't be reported — never printed again, only re-reported. */
const printedLocally = new Set<string>();

async function report(id: string): Promise<void> {
  const ok = await markJobPrinted(id).then(() => true, () => markJobPrinted(id).then(() => true, () => false));
  if (ok) printedLocally.delete(id);
}

/** One printer's queue, oldest first. It stops at the first problem so a later slip never comes out ahead of an earlier one. */
async function runPrinter(jobs: PrintJob[], here: Set<string>): Promise<void> {
  // A Bluetooth printer only exists on the PC it is paired to. Leave the job for that PC.
  const printer = jobs[0]?.printer;
  if (printer?.link === 'BLUETOOTH' && !here.has(printer.deviceName)) return;
  for (const job of jobs) {
    if (!getState().agentOn) return;
    if (printedLocally.has(job.id)) {
      await report(job.id);
      continue;
    }
    const held = getState().failed.find((p) => p.id === job.id);
    if (held && held.retryAt > Date.now()) return;
    if (!job.tickets.length) continue;
    const claimed = await withTimeout(claimJob(job.id, CLAIMANT), LOAD_TIMEOUT_MS, 'Claiming the slip')
      .then((r) => r.claimed)
      .catch(() => false);
    if (!claimed) continue;
    try {
      await withTimeout(
        printRaw(targetOf(job.printer), buildJobSlip(job.tickets, PAPER[job.printer.paperWidth])),
        PRINT_TIMEOUT_MS,
        'The printer',
      );
    } catch (e) {
      const error = (e instanceof Error && e.message) || 'Print failed';
      const attempts = (getState().failed.find((p) => p.id === job.id)?.attempts ?? 0) + 1;
      recordFailure({ id: job.id, label: labelOf(job), error, attempts, retryAt: Date.now() + retryDelayMs(attempts) });
      await markJobFailed(job.id, CLAIMANT, error).catch(() => {});
      return;
    }
    clearFailure(job.id);
    printedLocally.add(job.id);
    await report(job.id);
  }
}

/**
 * The server holds the queue (a job per printer per change) and lets only one session claim each, so a second PC
 * left on never double-prints. Printers run side by side — a dead bar printer must not hold up the kitchen's —
 * but each printer's slips go out one at a time, in order.
 */
async function pump(): Promise<void> {
  if (!getState().agentOn) return;
  if (working) {
    again = true; // something arrived mid-run: look once more when this pass ends
    return;
  }
  working = true;
  // When to look next with no event: the earliest moment something waiting here could print.
  let next = Date.now() + SAFETY_LOOK_MS;
  try {
    do {
      again = false;
      if (!getState().agentOn) break;
      const jobs = await withTimeout(listPendingJobs(), LOAD_TIMEOUT_MS, 'Loading print jobs').catch(() => null);
      if (!jobs) {
        next = Math.min(next, Date.now() + RETRY_AFTER_MS);
        break;
      }
      // Held (by another PC, the phone that placed the order, or this PC after a claim whose answer was lost): free to
      // take once that claim goes stale. A slip already out here only needs reporting, covered below.
      // Only a claim still fresh: a stale one was ours to take this pass, and if this PC couldn't print it, a failure or
      // retry above decides when it tries again (else a slip only another device can print would be looked at in a loop).
      for (const job of jobs) {
        const staleAt = job.claimedAt ? Date.parse(job.claimedAt) + CLAIM_TTL_MS + 1000 : 0;
        if (staleAt > Date.now() && !printedLocally.has(job.id)) next = Math.min(next, staleAt);
      }
      pruneFailures(new Set(jobs.map((j) => j.id)));
      const here = jobs.some((job) => job.printer.link === 'BLUETOOTH')
        ? await listLocalDevices()
            .then((devices) => new Set(devices.map((device) => device.name)))
            .catch(() => new Set<string>())
        : new Set<string>();
      const byPrinter = new Map<string, PrintJob[]>();
      for (const job of jobs) byPrinter.set(job.printer.id, [...(byPrinter.get(job.printer.id) ?? []), job]);
      await Promise.all([...byPrinter.values()].map((queued) => runPrinter(queued, here)));
    } while (again);
  } finally {
    working = false;
    // Scheduled even if the pass threw, so the next look is never lost.
    const now = Date.now();
    // A failed slip retries at its time; one already due that still didn't print (held elsewhere meanwhile) waits a
    // full retry rather than being looked at again at once.
    for (const problem of getState().failed) next = Math.min(next, problem.retryAt > now ? problem.retryAt : now + RETRY_AFTER_MS);
    // Printed here but not yet reported: report again soon.
    if (printedLocally.size) next = Math.min(next, now + RETRY_AFTER_MS);
    if (active && getState().agentOn) lookAt(next);
  }
}

let working = false;
let again = false;
let lookTimer: ReturnType<typeof setTimeout> | undefined;
/** The agent is mounted and running: a pass that ends after it stops (sign-out, switched off) schedules nothing. */
let active = false;

/** The one pending look-again, replaced by every pass. */
function lookAt(at: number): void {
  clearTimeout(lookTimer);
  lookTimer = setTimeout(() => void pump(), Math.max(0, at - Date.now()));
}

/**
 * Prints the branch's kitchen and bar slips from whichever admin page is open on a PC that has "Use this PC to
 * print" switched on (Settings → Printing). Renders nothing unless a slip failed — a silent printer is how orders
 * get missed, so a failure stays on screen until it prints.
 *
 * Slips still waiting when this connects print too, so a dropped connection or a restart loses nothing.
 */
export function PrintAgent() {
  const { staff, allows } = useAuth();
  const { agentOn, failed, choosing, receiptPrinter } = useStore();
  const allowed = Boolean(staff) && allows('orders:advance') && IS_LIVE_API;
  const running = allowed && agentOn;

  useEffect(() => {
    setPickerReady(running);
    return () => setPickerReady(false);
  }, [running]);

  useEffect(() => {
    if (!running) return;
    // Connect up front so QZ's "allow this site" prompt appears now, not in the middle of the first order.
    connect().catch(() => {});
    active = true;
    void pump();
    // Reads the queue only when slips were queued (the server says so), after a fresh rejoin, or when a pass above
    // scheduled a look (a failed slip's retry, another device's claim going stale) — not on every ticket move.
    const leave = subscribeToPrintQueue(() => void pump());
    return () => {
      active = false;
      leave();
      clearTimeout(lookTimer);
    };
  }, [running]);

  const picker = running && choosing ? <ReceiptPrinterPicker current={receiptPrinter?.id ?? 'browser'} /> : null;
  if (!running || failed.length === 0) return picker;

  return (
    <>
    {picker}
    <div role="alert" className="mb-5 flex items-start gap-3 rounded-2xl bg-berry/10 px-4 py-3 ring-1 ring-berry/30 ring-inset">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-berry text-white" aria-hidden>
        <Alert size={16} />
      </span>
      <div className="min-w-0 flex-1 text-[14px] leading-snug">
        <p className="font-semibold text-ink">{failed.length === 1 ? "A slip didn't print" : `${failed.length} slips didn't print`}</p>
        <p className="text-ink-3">
          {failed.map((p) => p.label).join(' · ')} — check the printer is on and reachable, and that QZ Tray is running.
        </p>
        <p className="text-[12.5px] text-ink-4">{failed[0].error}</p>
      </div>
      <button
        type="button"
        className={ADMIN_GHOST}
        onClick={() => {
          retryAll();
          void pump();
        }}
      >
        Retry
      </button>
    </div>
    </>
  );
}

/** Asked every time a receipt prints from a PC that prints: the last pick is ticked, so a repeat is one tap. */
function ReceiptPrinterPicker({ current }: { current: string }) {
  const printers = usePrinters();
  const options = (printers.data ?? []).filter((p) => p.isActive);
  const pick = (close: () => void, id: string) => {
    const p = options.find((x) => x.id === id);
    answerReceiptPrinter(
      p
        ? {
            id: p.id,
            name: p.name,
            host: p.ipAddress,
            port: p.port,
            paper: p.paperWidth === 'MM58' ? '58mm' : '80mm',
            ...(p.link === 'BLUETOOTH' ? { device: p.deviceName, serial: p.serial } : {}),
          }
        : 'browser',
    );
    close();
  };
  return (
    <Sheet label="Print receipt" onClose={() => answerReceiptPrinter(null)}>
      {(close) => (
        <div className="grid gap-2 px-5 pb-5">
          <SheetHeader title="Print receipt on" onClose={close} />
          {printers.loading && !printers.data && <p className="text-[13.5px] text-ink-3">Loading printers…</p>}
          {[...options.map((p) => ({ id: p.id, name: p.name })), { id: 'browser', name: 'Browser print dialog' }].map((o) => (
            <button key={o.id} type="button" className={cx(BTN_GHOST, 'h-12 justify-between px-4 text-[14.5px]')} onClick={() => pick(close, o.id)}>
              {o.name}
              {o.id === current && <span className="text-[12px] text-ink-3">last used</span>}
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}
