import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { FONEPAY_ENABLED, getFonepay, saveFonepay, setFonepayEnabled } from '../../api/fonepay';
import type { FonepaySummary } from '../../api/fonepay';
import {
  MONEY_ACCOUNTS_ENABLED,
  MONEY_ACCOUNT_TYPE_LABEL,
  PAYMENT_KIND_LABEL,
  createMoneyAccount,
  createPaymentMethod,
  deleteMoneyAccount,
  deletePaymentMethod,
  listMoneyAccounts,
  listPaymentMethods,
  updateMoneyAccount,
  updatePaymentMethod,
} from '../../api/moneyAccounts';
import type { MoneyAccount, MoneyAccountType, PaymentMethodConfig, PaymentMethodKind } from '../../api/moneyAccounts';
import { fetchCashBook } from '../../api/finance';
import type { CashBook } from '../../api/finance';
import { listBranches } from '../../api/live-admin';
import { uploadToCloudinary } from '../../api/cloudinary';
import { imageForUpload, readQr } from '../../domain/readQr';
import { formatMoney } from '../../domain/money';
import type { Branch, Minor } from '../../domain/types';
import { ADMIN_DANGER, ADMIN_GHOST, ADMIN_PRIMARY, ADMIN_TINY, Confirm, Field, MoneyInput, PageTitle, Panel, Select, TextInput, Toggle, useCommand } from '../../components/admin/kit';
import { Bank, Cash, Qr, Wallet, X } from '../../components/icons';
import { cx } from '../../components/ui';
import { useAuth } from '../../state/AuthContext';
import { useAsync } from '../../state/useAsync';
import { DragHandle } from '../../components/admin/DragHandle';
import { useDragReorder } from '../../components/admin/useDragReorder';
import { useDashboard } from './AdminLayout';

/**
 * How this restaurant takes money. Money is kept in accounts (a cash drawer, a bank, a wallet, each optionally for one
 * branch), and each way a guest can pay is a payment method that pays into one of them. A new restaurant starts with a
 * drawer, a bank and the four methods the app always had. Fonepay and the static QR picture are the credentials behind the
 * two QR methods; they are kept encrypted server-side and are never sent back here.
 */
export function PaymentModes() {
  const { allows } = useAuth();
  const canEdit = allows('settings:edit') && MONEY_ACCOUNTS_ENABLED;
  const canView = allows('settings:view');
  const accounts = useAsync(() => (canView ? listMoneyAccounts() : Promise.resolve([] as MoneyAccount[])), [canView]);
  const methods = useAsync(() => listPaymentMethods(), []);
  const branches = useAsync(() => (MONEY_ACCOUNTS_ENABLED && canView ? listBranches() : Promise.resolve([] as Branch[])), [canView]);
  // Each account's balance right now, for the branch signed in to. A day's window is all the book needs: its closing is the balance at `to`.
  const canSeeBalances = allows('ledger:view') && MONEY_ACCOUNTS_ENABLED;
  const book = useAsync(
    () => (canSeeBalances ? fetchCashBook({ from: new Date(Date.now() - 864e5).toISOString(), to: new Date().toISOString() }).catch(() => null as CashBook | null) : Promise.resolve(null as CashBook | null)),
    [canSeeBalances],
  );
  const { menu } = useDashboard();
  const currency = menu?.restaurant.currency ?? '';
  const balanceOf = (id: string) => book.data?.accounts.find((x) => x.accountId === id);
  const fonepay = useAsync(async () => (FONEPAY_ENABLED ? getFonepay() : null), []);
  const [accountDialog, setAccountDialog] = useState<{ account: MoneyAccount | null } | null>(null);
  const [methodDialog, setMethodDialog] = useState<{ method: PaymentMethodConfig | null } | null>(null);
  const [fonepayOpen, setFonepayOpen] = useState(false);
  const { busy, run } = useCommand();

  const summary = fonepay.data;
  const accountList = accounts.data ?? [];
  const methodList = methods.data ?? [];
  const activeAccounts = accountList.filter((a) => !a.archivedAt);
  // Memoised: the drag hook resets whenever this array's identity changes, so a fresh one every render would cancel the preview.
  const activeMethods = useMemo(() => (methods.data ?? []).filter((m) => !m.archivedAt), [methods.data]);
  const archivedMethods = methodList.filter((m) => !!m.archivedAt);
  const branchName = (id: string | null) => (id === null ? 'Whole restaurant' : (branches.data?.find((b) => b.id === id)?.name ?? 'One branch'));
  const accountLabel = (a: MoneyAccount) => `${a.name} · ${MONEY_ACCOUNT_TYPE_LABEL[a.type]} · ${branchName(a.branchId)}`;

  const reloadAccounts = () => {
    accounts.reload();
    methods.reload();
  };
  const setMethodEnabled = (m: PaymentMethodConfig, enabled: boolean) =>
    void run(`method-${m.id}`, () => updatePaymentMethod(m.id, { enabled }), enabled ? `${m.name} switched on` : `${m.name} switched off`).then(
      (ok) => ok && methods.reload(),
    );
  const restoreMethod = (m: PaymentMethodConfig) =>
    void run(`method-restore-${m.id}`, () => updatePaymentMethod(m.id, { archived: false }), `${m.name} restored`).then((ok) => ok && methods.reload());
  // Dropping renumbers the whole list 0..n-1 and saves only the methods whose number changed.
  const { list: shownMethods, dragId, rowProps, handleProps } = useDragReorder(activeMethods, (id, overId) => {
    const next = activeMethods.filter((m) => m.id !== id);
    next.splice(activeMethods.findIndex((m) => m.id === overId), 0, activeMethods.find((m) => m.id === id)!);
    const changed = next.flatMap((m, i) => (m.sortOrder === i ? [] : [{ id: m.id, sortOrder: i }]));
    void run('method-reorder', () => Promise.all(changed.map((c) => updatePaymentMethod(c.id, { sortOrder: c.sortOrder }))), 'Order saved').then(() => methods.reload());
  });
  const makeDefault = (a: MoneyAccount) =>
    void run(`account-${a.id}`, () => updateMoneyAccount(a.id, { isDefault: true }), `${a.name} is now the default`).then((ok) => ok && reloadAccounts());

  const on = !!summary?.configured && summary.enabled;
  const toggle = () =>
    void run('fonepay-toggle', () => setFonepayEnabled(!on), on ? 'Fonepay switched off' : 'Fonepay switched on').then((ok) => ok && fonepay.reload());

  return (
    <>
      <div className="animate-rise">
        <PageTitle title="Payment modes" subtitle="Where the money goes, and how your guests can pay it" />
      </div>

      <div className="animate-rise [animation-delay:80ms]">
        <Panel
          title="Accounts"
          hint="Where money is kept. A cash drawer takes cash; a bank or wallet takes everything else. Balances are for the branch you are signed in to."
          action={canEdit ? <button type="button" className={ADMIN_GHOST} onClick={() => setAccountDialog({ account: null })}>Add account</button> : undefined}
        >
          {!MONEY_ACCOUNTS_ENABLED ? (
            <p className="px-1 py-3 text-[13px] text-ink-3">Accounts are set up on the live system. The demo keeps one drawer and one bank.</p>
          ) : accounts.loading && !accounts.data ? (
            <p className="px-1 py-3 text-[13px] text-ink-3">Loading accounts…</p>
          ) : accounts.error ? (
            <p className="px-1 py-3 text-[13px] text-berry-ink">Couldn't load accounts.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {accountList.map((a) => (
                <li key={a.id} className={cx('flex flex-wrap items-center gap-3 py-3', a.archivedAt && 'opacity-55')}>
                  <span className={cx('grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 ring-1 ring-inset', a.archivedAt ? 'text-ink-4 ring-hairline' : cx(ACCOUNT_TONE[a.type], 'ring-current'))}>
                    {a.type === 'CASH' ? <Cash size={18} /> : a.type === 'BANK' ? <Bank size={18} /> : <Wallet size={18} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-[14.5px] font-semibold">
                      {a.name}
                      {a.isDefault && !a.archivedAt && <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] text-ink-2">Default</span>}
                      {a.archivedAt && <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] text-ink-3">Archived</span>}
                    </p>
                    <p className="mt-0.5 text-[12.5px] text-ink-3">
                      {MONEY_ACCOUNT_TYPE_LABEL[a.type]} · {branchName(a.branchId)}
                    </p>
                  </div>
                  {book.data && !a.archivedAt && balanceOf(a.id) && (
                    <p className="shrink-0 text-right">
                      {balanceOf(a.id)?.closing != null ? (
                        <span className="block text-[13px] font-semibold tnum">{formatMoney(balanceOf(a.id)?.closing ?? 0, currency)}</span>
                      ) : (
                        <span className="block text-[12px] text-ink-3">Not counted yet</span>
                      )}
                      <span className="block text-[10.5px] text-ink-4">Balance now</span>
                    </p>
                  )}
                  {canEdit && (
                    <div className="flex shrink-0 items-center gap-2">
                      {!a.isDefault && !a.archivedAt && (
                        <button type="button" className={ADMIN_GHOST} disabled={busy} onClick={() => makeDefault(a)}>
                          Make default
                        </button>
                      )}
                      <button type="button" className={ADMIN_GHOST} onClick={() => setAccountDialog({ account: a })}>
                        Edit
                      </button>
                    </div>
                  )}
                </li>
              ))}
              {accountList.length === 0 && <li className="py-3 text-[13px] text-ink-3">No accounts yet.</li>}
            </ul>
          )}
        </Panel>
      </div>

      <div className="mt-5 animate-rise [animation-delay:140ms]">
        <Panel
          title="Payment methods"
          hint="Each way a guest can pay. The till shows the enabled ones, and the money goes into the account each one pays into."
          action={canEdit ? <button type="button" className={ADMIN_GHOST} onClick={() => setMethodDialog({ method: null })}>Add method</button> : undefined}
        >
          {activeMethods.length === 0 && archivedMethods.length === 0 ? (
            <p className="py-3 text-[13px] text-ink-3">No payment methods yet.</p>
          ) : (
            <>
            {activeMethods.length > 0 && (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {shownMethods.map((m, index) => {
                const credentials = m.kind === 'STATIC_QR' || m.kind === 'DYNAMIC_QR';
                const isFonepay = m.kind === 'DYNAMIC_QR';
                const dest = accountList.find((a) => a.id === m.accountId);
                const credReady = isFonepay ? Boolean(summary?.configured && summary.enabled) : Boolean(m.qrImageUrl && m.enabled);
                const credConfigured = isFonepay ? Boolean(summary?.configured) : Boolean(m.qrImageUrl);
                const credentialStatus = isFonepay
                  ? !FONEPAY_ENABLED
                    ? 'Demo mode'
                    : fonepay.loading && !summary
                      ? 'Checking…'
                      : fonepay.error
                        ? "Couldn't load"
                        : summary?.configured
                          ? summary.enabled
                            ? 'Merchant active'
                            : 'Merchant paused'
                          : 'Not connected'
                  : m.qrImageUrl
                    ? m.enabled
                      ? 'QR picture live'
                      : 'QR picture paused'
                    : 'No QR picture';
                const badgeTone =
                  m.kind === 'CASH'
                    ? 'bg-mint/12 text-mint-ink ring-mint/25'
                    : m.kind === 'DYNAMIC_QR' || m.kind === 'STATIC_QR'
                      ? 'bg-[oklch(0.62_0.13_250)]/12 text-[oklch(0.62_0.13_250)] ring-[oklch(0.62_0.13_250)]/25'
                      : 'bg-surface text-ink-2 ring-hairline';
                return (
                  <li
                    key={m.id}
                    style={{ animationDelay: `${160 + index * 35}ms` }}
                    {...rowProps(m.id)}
                    className={cx(
                      'group animate-rise flex flex-col gap-3 rounded-2xl p-3.5 ring-1 ring-inset transition-colors duration-150',
                      m.enabled
                        ? 'bg-surface-2/75 ring-hairline hover:bg-surface-2 hover:ring-hairline-strong'
                        : 'bg-surface-2/35 opacity-65 ring-hairline/70 hover:opacity-85',
                      dragId === m.id && 'bg-flame-2/10! ring-flame-2/40! [&>*]:invisible',
                    )}
                  >
                    <div className="flex items-start gap-3">
                      {canEdit && <DragHandle {...handleProps(!busy)} className="mt-1.5 [@media(hover:hover)]:-mr-3 [@media(hover:hover)]:group-hover:mr-0" />}
                      <span className={cx('grid size-9 shrink-0 place-items-center rounded-xl ring-1 ring-inset', badgeTone)}>
                        {m.kind === 'CASH' || m.kind === 'MANUAL' ? <Cash size={17} /> : <Qr size={17} />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-1.5">
                          <p className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-ink">{m.name}</p>
                          <span className="shrink-0 font-mono text-[11px] text-ink-4 tnum">#{index + 1}</span>
                        </div>
                        <p className="mt-0.5 truncate text-[12px] text-ink-3">{PAYMENT_KIND_LABEL[m.kind]}</p>
                      </div>
                      {canEdit ? (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={m.enabled}
                          aria-label={`${m.enabled ? 'Turn off' : 'Turn on'} ${m.name} on the till`}
                          disabled={busy}
                          onClick={() => setMethodEnabled(m, !m.enabled)}
                          className={cx(
                            'relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame-2 disabled:opacity-40',
                            m.enabled ? 'bg-mint' : 'bg-surface-3',
                          )}
                        >
                          <span className={cx('block size-4 rounded-full bg-surface shadow-sm transition-transform', m.enabled ? 'translate-x-4' : 'translate-x-0.5')} />
                        </button>
                      ) : (
                        <span className={cx('mt-0.5 shrink-0 text-[12px] font-semibold', m.enabled ? 'text-ink' : 'text-ink-4')}>{m.enabled ? 'On' : 'Off'}</span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-surface/90 px-2.5 py-1 text-[12px] text-ink-2 ring-1 ring-hairline ring-inset">
                        <span className="text-ink-4" aria-hidden>→</span>
                        <span className={cx('shrink-0', dest ? ACCOUNT_TONE[dest.type] : 'text-ink-3')}>
                          {dest?.type === 'BANK' ? <Bank size={13} /> : dest?.type === 'WALLET' ? <Wallet size={13} /> : <Cash size={13} />}
                        </span>
                        <span className="truncate font-medium">{m.accountName}</span>
                        {dest?.branchId && <span className="truncate text-ink-4">· {branchName(dest.branchId)}</span>}
                      </span>
                      {m.allowAccountOverride && (
                        <span className="rounded-lg bg-surface/70 px-2 py-1 text-[11.5px] text-ink-3 ring-1 ring-hairline ring-inset">
                          Any account
                        </span>
                      )}
                    </div>

                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2.5">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] text-ink-3">
                        <span
                          className={cx(
                            'size-1.5 shrink-0 rounded-full',
                            credentials
                              ? credReady
                                ? 'bg-mint'
                                : credConfigured
                                  ? 'bg-gold'
                                  : 'bg-ink-4/50'
                              : m.enabled
                                ? 'bg-mint'
                                : 'bg-ink-4/50',
                          )}
                          aria-hidden
                        />
                        <span className="truncate">{credentials ? credentialStatus : m.enabled ? 'Live on till' : 'Hidden on till'}</span>
                      </span>
                      {canEdit && (
                        <div className="flex shrink-0 items-center gap-1">
                          {credentials &&
                            (isFonepay
                              ? FONEPAY_ENABLED && (
                                  <>
                                    {summary?.configured && (
                                      <button type="button" className={cx(ADMIN_GHOST, '!px-2 !py-1 text-[12px]')} disabled={busy} onClick={toggle}>
                                        {on ? 'Pause' : 'Resume'}
                                      </button>
                                    )}
                                    <button type="button" className={cx(ADMIN_GHOST, '!px-2 !py-1 text-[12px]')} onClick={() => setFonepayOpen(true)}>
                                      {summary?.configured ? 'Details' : 'Set up'}
                                    </button>
                                  </>
                                )
                              : (
                                  <button type="button" className={cx(ADMIN_GHOST, '!px-2 !py-1 text-[12px]')} onClick={() => setMethodDialog({ method: m })}>
                                    {m.qrImageUrl ? 'Picture' : 'Set up'}
                                  </button>
                                ))}
                          <button type="button" className={cx(ADMIN_GHOST, '!px-2 !py-1 text-[12px]')} onClick={() => setMethodDialog({ method: m })}>
                            Edit
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            )}
            {archivedMethods.length > 0 && (
              <div className={cx(activeMethods.length > 0 && 'mt-5 border-t border-hairline pt-4')}>
                <p className="mb-2.5 text-[12px] font-semibold tracking-wide text-ink-4 uppercase">Archived ({archivedMethods.length})</p>
                <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {archivedMethods.map((m) => {
                    const dest = accountList.find((a) => a.id === m.accountId);
                    return (
                      <li
                        key={m.id}
                        className="flex flex-col gap-2.5 rounded-2xl border border-dashed border-hairline-strong bg-surface-2/20 p-3.5 opacity-70 transition-opacity hover:opacity-95"
                      >
                        <div className="flex items-start gap-3">
                          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface text-ink-4 ring-1 ring-hairline ring-inset">
                            {m.kind === 'CASH' || m.kind === 'MANUAL' ? <Cash size={17} /> : <Qr size={17} />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-semibold text-ink-2 line-through decoration-ink-4/60">{m.name}</p>
                            <p className="mt-0.5 truncate text-[12px] text-ink-4">{PAYMENT_KIND_LABEL[m.kind]}</p>
                          </div>
                          <span className="shrink-0 rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-medium text-ink-3">Archived</span>
                        </div>
                        <div className="mt-auto flex items-center justify-between gap-2 border-t border-hairline pt-2.5">
                          <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] text-ink-4">
                            <span aria-hidden>→</span>
                            <span className="shrink-0">
                              {dest?.type === 'BANK' ? <Bank size={12} /> : dest?.type === 'WALLET' ? <Wallet size={12} /> : <Cash size={12} />}
                            </span>
                            <span className="truncate">{m.accountName}</span>
                          </span>
                          {canEdit && (
                            <div className="flex shrink-0 items-center gap-1">
                              <button type="button" className={cx(ADMIN_GHOST, '!px-2 !py-1 text-[12px]')} disabled={busy} onClick={() => restoreMethod(m)}>
                                Restore
                              </button>
                              <button type="button" className={cx(ADMIN_GHOST, '!px-2 !py-1 text-[12px]')} onClick={() => setMethodDialog({ method: m })}>
                                Edit
                              </button>
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            </>
          )}
        </Panel>
      </div>

      {accountDialog && (
        <AccountDialog
          account={accountDialog.account}
          branches={branches.data ?? []}
          busy={busy}
          run={run}
          onClose={() => setAccountDialog(null)}
          onSaved={() => {
            setAccountDialog(null);
            reloadAccounts();
          }}
        />
      )}

      {methodDialog && (
        <MethodDialog
          method={methodDialog.method}
          accounts={activeAccounts}
          accountLabel={accountLabel}
          onClose={() => setMethodDialog(null)}
          onSaved={() => {
            setMethodDialog(null);
            methods.reload();
          }}
        />
      )}

      {fonepayOpen && (
        <FonepayDialog
          summary={summary ?? null}
          onClose={() => setFonepayOpen(false)}
          onSaved={() => {
            setFonepayOpen(false);
            fonepay.reload();
          }}
        />
      )}
    </>
  );
}

const ACCOUNT_TYPES: MoneyAccountType[] = ['CASH', 'BANK', 'WALLET'];
const KINDS: PaymentMethodKind[] = ['CASH', 'MANUAL', 'STATIC_QR', 'DYNAMIC_QR'];

/** A drawer takes cash; a bank or wallet takes everything else. Used to offer only the accounts a method can really pay into. */
const fitsKind = (kind: PaymentMethodKind, type: MoneyAccountType) => (kind === 'CASH' ? type === 'CASH' : type !== 'CASH');

/** Each kind of money has one colour everywhere it appears: drawer green, bank yellow, wallet blue. */
const ACCOUNT_TONE: Record<MoneyAccountType, string> = {
  CASH: 'text-mint',
  BANK: 'text-gold',
  WALLET: 'text-[oklch(0.62_0.13_250)]',
};

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" role="presentation" onClick={onClose}>
      <div
        className="animate-pop max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-surface p-5 text-ink shadow-deep ring-1 ring-hairline ring-inset sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-[22px] leading-tight font-black">{title}</h2>
          <button type="button" aria-label="Close" className={`${ADMIN_TINY} text-ink-3 hover:text-ink`} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function AccountDialog({
  account,
  branches,
  busy,
  run: runCommand,
  onClose,
  onSaved,
}: {
  account: MoneyAccount | null;
  branches: Branch[];
  busy: boolean;
  run: ReturnType<typeof useCommand>['run'];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const run = (key: string, action: () => Promise<unknown>, success: string) => {
    setError(null);
    return runCommand(key, action, success, setError);
  };
  const { menu } = useDashboard();
  const currency = menu?.restaurant.currency ?? '';
  const [name, setName] = useState(account?.name ?? '');
  const [type, setType] = useState<MoneyAccountType>(account?.type ?? 'BANK');
  const [scope, setScope] = useState<string>(account?.branchId ?? 'all');
  const [isDefault, setIsDefault] = useState(account?.isDefault ?? false);
  const [openingBalance, setOpeningBalance] = useState<Minor | undefined>(account?.openingBalance);
  const archived = !!account?.archivedAt;
  const ready = name.trim().length > 0;

  const save = async () => {
    const ok = account
      ? await run(
          'account-save',
          () =>
            updateMoneyAccount(account.id, {
              name: name.trim(),
              ...(isDefault && !account.isDefault && { isDefault: true }),
              ...(openingBalance !== undefined && openingBalance !== account.openingBalance && { openingBalance }),
            }),
          'Account saved',
        )
      : await run(
          'account-save',
          () =>
            createMoneyAccount({
              name: name.trim(),
              type,
              branchId: scope === 'all' ? null : scope,
              isDefault,
              ...(openingBalance !== undefined && { openingBalance }),
            }),
          'Account added',
        );
    if (ok) onSaved();
  };

  const remove = async () => {
    if (!account) return;
    const ok = await run('account-delete', () => deleteMoneyAccount(account.id), 'Account deleted');
    if (ok) onSaved();
  };

  const setArchived = async (next: boolean) => {
    if (!account) return;
    const ok = await run('account-archive', () => updateMoneyAccount(account.id, { archived: next }), next ? 'Account archived' : 'Account restored');
    if (ok) onSaved();
  };

  return (
    <Dialog title={account ? 'Edit account' : 'Add account'} onClose={onClose}>
      <form
        className="mt-4 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !busy) void save();
        }}
      >
        <Field label="Name" hint="For example, Drawer, Bank, or eSewa.">
          <TextInput value={name} onChange={setName} maxLength={60} autoFocus />
        </Field>
        {account ? (
          <p className="text-[13px] text-ink-3">
            {MONEY_ACCOUNT_TYPE_LABEL[account.type]} · {account.branchId ? 'One branch' : 'Whole restaurant'}. The type and branch are fixed once an account exists.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Kind of money">
              <Select<MoneyAccountType>
                value={type}
                onChange={setType}
                options={ACCOUNT_TYPES.map((t) => ({ value: t, label: MONEY_ACCOUNT_TYPE_LABEL[t] }))}
                aria-label="Kind of money"
              />
            </Field>
            <Field label="Used by">
              <Select<string>
                value={scope}
                onChange={setScope}
                options={[{ value: 'all', label: 'Whole restaurant' }, ...branches.map((b) => ({ value: b.id, label: b.name }))]}
                aria-label="Used by"
              />
            </Field>
          </div>
        )}
        {!archived && (
          <Field label="Opening balance" hint="Starting balance used when the cash book opens for the first time.">
            <MoneyInput value={openingBalance ?? ''} onChange={setOpeningBalance} currency={currency} />
          </Field>
        )}
        {!archived && (
          <Toggle
            checked={isDefault || !!account?.isDefault}
            onChange={setIsDefault}
            disabled={!!account?.isDefault}
            label="Default for this kind of money"
            hint="New payments go here unless a method says otherwise. Setting another as default moves this."
          />
        )}
        {account && archived && <p className="text-[13px] text-ink-3">This account is archived. Restore it to take money into it again.</p>}
      </form>
      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-berry/10 px-3.5 py-2.5 text-[13px] leading-snug text-berry ring-1 ring-berry/25 ring-inset">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        {account ? (
          <div className="flex items-center gap-2 whitespace-nowrap">
            <button type="button" className={archived ? ADMIN_GHOST : ADMIN_DANGER} disabled={busy} onClick={() => void setArchived(!archived)}>
              {archived ? 'Restore' : 'Archive'}
            </button>
            <Confirm label="Delete" question="Delete for good?" confirmLabel="Delete" disabled={busy} onConfirm={() => void remove()} />
          </div>
        ) : (
          <span />
        )}
        <div className="flex items-center justify-end gap-2">
          <button type="button" className={ADMIN_GHOST} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={ADMIN_PRIMARY} disabled={busy || !ready} onClick={() => void save()}>
            {busy ? 'Saving…' : account ? 'Save' : 'Add account'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function MethodDialog({
  method,
  accounts,
  accountLabel,
  onClose,
  onSaved,
}: {
  method: PaymentMethodConfig | null;
  accounts: MoneyAccount[];
  accountLabel: (a: MoneyAccount) => string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { busy, run: runCommand } = useCommand();
  const [error, setError] = useState<string | null>(null);
  const run = (key: string, action: () => Promise<unknown>, success: string) => {
    setError(null);
    return runCommand(key, action, success, setError);
  };
  const [name, setName] = useState(method?.name ?? '');
  const [kind, setKind] = useState<PaymentMethodKind>(method?.kind ?? 'CASH');
  const [accountId, setAccountId] = useState(method?.accountId ?? '');
  const [allowOverride, setAllowOverride] = useState(method?.allowAccountOverride ?? false);
  const [enabled, setEnabled] = useState(method?.enabled ?? true);
  const [qrImageUrl, setQrImageUrl] = useState<string | null>(method?.qrImageUrl ?? null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [uploadingQr, setUploadingQr] = useState(false);
  const qrInputRef = useRef<HTMLInputElement>(null);
  const archived = !!method?.archivedAt;
  // Only accounts the kind of money can go into, and not archived ones. An existing method keeps its account even if that is archived,
  // so it can still be re-pointed.
  const choices = accounts.filter((a) => fitsKind(kind, a.type));
  const effectiveAccount = choices.some((a) => a.id === accountId) ? accountId : (choices[0]?.id ?? '');
  const ready = name.trim().length > 0 && !!effectiveAccount && !uploadingQr;

  const pickQrFile = async (file: File | undefined) => {
    if (!file) return;
    setQrError(null);
    const text = await readQr(file).catch(() => null);
    if (!text) {
      setQrError('Could not read a QR code in that image.');
      return;
    }
    setUploadingQr(true);
    try {
      const url = await uploadToCloudinary(await imageForUpload(file), 'payment-qr');
      setQrImageUrl(url);
    } catch (e) {
      setQrError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setUploadingQr(false);
    }
  };

  const save = async () => {
    const ok = method
      ? await run(
          'method-save',
          () =>
            updatePaymentMethod(method.id, {
              name: name.trim(),
              accountId: effectiveAccount,
              allowAccountOverride: allowOverride,
              enabled,
              ...(kind === 'STATIC_QR' && { qrImageUrl }),
            }),
          'Payment method saved',
        )
      : await run(
          'method-save',
          () =>
            createPaymentMethod({
              name: name.trim(),
              kind,
              accountId: effectiveAccount,
              allowAccountOverride: allowOverride,
              enabled,
              sortOrder: 999, // new methods go last; drag to reorder
              ...(kind === 'STATIC_QR' && { qrImageUrl }),
            }),
          'Payment method added',
        );
    if (ok) onSaved();
  };

  const remove = async () => {
    if (!method) return;
    const ok = await run('method-delete', () => deletePaymentMethod(method.id), 'Payment method deleted');
    if (ok) onSaved();
  };

  const setArchived = async (next: boolean) => {
    if (!method) return;
    const ok = await run('method-archive', () => updatePaymentMethod(method.id, { archived: next }), next ? 'Payment method archived' : 'Payment method restored');
    if (ok) onSaved();
  };

  return (
    <Dialog title={method ? 'Edit payment method' : 'Add payment method'} onClose={onClose}>
      <form
        className="mt-4 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !busy) void save();
        }}
      >
        <Field label="Name" hint="What the till shows, for example Fonepay or Cash.">
          <TextInput value={name} onChange={setName} maxLength={60} autoFocus />
        </Field>
        {method ? (
          <p className="text-[13px] text-ink-3">{PAYMENT_KIND_LABEL[method.kind]}. The kind is fixed once a method exists.</p>
        ) : (
          <Field label="How it's taken">
            <Select<PaymentMethodKind>
              value={kind}
              onChange={(next) => {
                setKind(next);
                setAccountId('');
              }}
              options={KINDS.map((k) => ({ value: k, label: PAYMENT_KIND_LABEL[k] }))}
              aria-label="How it's taken"
            />
          </Field>
        )}
        <Field label="Pays into" hint={choices.length === 0 ? `Add a ${kind === 'CASH' ? 'cash drawer' : 'bank or wallet'} account first.` : undefined}>
          <Select<string>
            value={effectiveAccount}
            onChange={setAccountId}
            options={choices.map((a) => ({ value: a.id, label: accountLabel(a) }))}
            placeholder={choices.length === 0 ? 'No account' : undefined}
            disabled={choices.length === 0}
            aria-label="Pays into"
          />
        </Field>
        {kind === 'STATIC_QR' && (
          <Field label="QR image" hint="Shown to the guest when they pay with this method.">
            <div className="flex items-center gap-3">
              {qrImageUrl && (
                <img src={qrImageUrl} alt={`${name || 'Method'} QR`} className="size-16 shrink-0 rounded-xl bg-white object-contain p-1 ring-1 ring-hairline" />
              )}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={qrInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void pickQrFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button type="button" className={ADMIN_GHOST} disabled={busy || uploadingQr} onClick={() => qrInputRef.current?.click()}>
                  {uploadingQr ? 'Uploading…' : qrImageUrl ? 'Replace QR' : 'Upload QR'}
                </button>
                {qrImageUrl && (
                  <button type="button" className={ADMIN_TINY} disabled={busy || uploadingQr} onClick={() => setQrImageUrl(null)}>
                    Remove
                  </button>
                )}
              </div>
            </div>
            {qrError && <p className="mt-1 text-[12.5px] text-berry">{qrError}</p>}
          </Field>
        )}
        <Toggle
          checked={allowOverride}
          onChange={setAllowOverride}
          label="Can go to another account"
          hint="Lets the till send one payment to a different account of the same kind, for example one branch's bank."
        />
        <Toggle checked={enabled} onChange={setEnabled} label="Shown on the till" />
      </form>
      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-berry/10 px-3.5 py-2.5 text-[13px] leading-snug text-berry ring-1 ring-berry/25 ring-inset">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        {method ? (
          <div className="flex items-center gap-2 whitespace-nowrap">
            <button type="button" className={archived ? ADMIN_GHOST : ADMIN_DANGER} disabled={busy} onClick={() => void setArchived(!archived)}>
              {archived ? 'Restore' : 'Archive'}
            </button>
            <Confirm label="Delete" question="Delete for good?" confirmLabel="Delete" disabled={busy} onConfirm={() => void remove()} />
          </div>
        ) : (
          <span />
        )}
        <div className="flex items-center justify-end gap-2">
          <button type="button" className={ADMIN_GHOST} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={ADMIN_PRIMARY} disabled={busy || !ready} onClick={() => void save()}>
            {busy ? 'Saving…' : method ? 'Save' : 'Add method'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function FonepayDialog({ summary, onClose, onSaved }: { summary: FonepaySummary | null; onClose: () => void; onSaved: () => void }) {
  const { busy, run } = useCommand();
  const [merchantCode, setMerchantCode] = useState(summary?.merchantCode ?? '');
  const [username, setUsername] = useState(summary?.username ?? '');
  const [secretKey, setSecretKey] = useState('');
  const [password, setPassword] = useState('');
  const bodyRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    bodyRef.current?.querySelector('input')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const configured = !!summary?.configured;
  const ready = merchantCode.trim() && username.trim() && secretKey && password;

  const submit = async () => {
    const ok = await run(
      'fonepay',
      () => saveFonepay({ merchantCode: merchantCode.trim(), username: username.trim(), secretKey, password }),
      'Fonepay saved',
    );
    if (ok) onSaved();
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" role="presentation" onClick={onClose}>
      <form
        className="animate-pop max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-surface p-5 text-ink shadow-deep ring-1 ring-hairline ring-inset sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fonepay-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !busy) void submit();
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="fonepay-title" className="font-display text-[22px] leading-tight font-black">
              Fonepay merchant account
            </h2>
            <p className="mt-1 text-[13px] text-ink-3">Use the details Fonepay gave your business. QR payments settle into this account.</p>
          </div>
          <button type="button" aria-label="Close" className={`${ADMIN_TINY} text-ink-3 hover:text-ink`} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div ref={bodyRef} className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Merchant code">
            <TextInput value={merchantCode} onChange={setMerchantCode} maxLength={60} />
          </Field>
          <Field label="Username">
            <TextInput value={username} onChange={setUsername} maxLength={60} />
          </Field>
          <Field label="Secret key" hint={configured ? 'Saved, and hidden. Enter it again to save changes.' : undefined}>
            <TextInput type="password" value={secretKey} onChange={setSecretKey} maxLength={200} placeholder={configured ? '••••••••' : undefined} />
          </Field>
          <Field label="Password" hint={configured ? 'Saved, and hidden. Enter it again to save changes.' : undefined}>
            <TextInput type="password" value={password} onChange={setPassword} maxLength={200} placeholder={configured ? '••••••••' : undefined} />
          </Field>
        </div>

        <p className="mt-4 text-[12.5px] text-ink-4">Stored encrypted. Not shown again after saving.</p>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button type="button" className={ADMIN_GHOST} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={ADMIN_PRIMARY} disabled={busy || !ready}>
            {busy ? 'Saving…' : configured ? 'Update Fonepay' : 'Connect Fonepay'}
          </button>
        </div>
      </form>
    </div>
  );
}
