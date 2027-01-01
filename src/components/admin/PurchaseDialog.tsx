import { useState } from 'react';
import type { ReactNode } from 'react';
import { formatQty, receiveDelivery } from '../../api/inventory';
import { MONEY_ACCOUNT_TYPE_LABEL } from '../../api/moneyAccounts';
import { fetchAllSupplierPrices, priceLabel } from '../../api/suppliers';
import { formatMoney } from '../../domain/money';
import type { Minor, PaymentMethod } from '../../domain/types';
import { useIngredients, useMoneyAccounts } from '../../state/queries';
import { useAsync } from '../../state/useAsync';
import { Bank, Box, Cash, Ticket, Wallet } from '../icons';
import { cx } from '../ui';
import { DatePicker } from './DatePicker';
import { ADMIN_GHOST, ADMIN_PRIMARY, Field, MoneyInput, Segmented, Select, useCommand } from './kit';
import { DialogCancel, DialogShell, Effect } from './MoneyDialog';
import { QtyField } from './QtyField';

const localDay = () => new Date().toLocaleDateString('en-CA');

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3">
      <h3 className="flex items-center gap-2.5 text-[14.5px] font-semibold">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-flame-1/12 text-[12px] font-bold text-flame-1 tnum" aria-hidden>
          {n}
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * Buy from one supplier, as a centred dialog that reads top to bottom: what arrived, how much, then the money
 * (price, discount, paid now or on credit). The panel at the end shows what the purchase does before it is saved.
 * "Add another" keeps it open for the next item on the same bill. Same delivery as the Stock page.
 */
export function PurchaseDialog({ supplier, currency, ingredientId: preselected, cost: startCost = 0, arrivedOn: startDay, onClose, onSaved }: { supplier: string; currency: string; /** Start with this list price already typed (kept until it is changed). */ cost?: Minor; /** Start on this arrival day (YYYY-MM-DD). */ arrivedOn?: string; /** Start on this ingredient instead of the first. */ ingredientId?: string; onClose: () => void; onSaved: () => void }) {
  const { busy, run } = useCommand();
  const ingredients = useIngredients();
  const prices = useAsync(() => fetchAllSupplierPrices(supplier).catch(() => []), [supplier]);
  const accounts = useMoneyAccounts();
  const [ingredientId, setIngredientId] = useState(preselected ?? '');
  const [qty, setQty] = useState<number | ''>('');
  // The list price, before any discount.
  const [typedPrice, setTypedPrice] = useState<Minor>(startCost);
  // Once the price is typed by hand it is left alone; until then it is the last price times the quantity.
  const [priceTyped, setPriceTyped] = useState(startCost > 0);
  const [discount, setDiscount] = useState<Minor | ''>('');
  const [onCredit, setOnCredit] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [accountId, setAccountId] = useState('');
  const today = localDay();
  const [arrivedOn, setArrivedOn] = useState(startDay || today);
  const [expiresOn, setExpiresOn] = useState('');
  // Remounting clears the boxes that keep their own text. The price box has its own key, so filling it in never
  // remounts the quantity box while it is being typed in.
  const [round, setRound] = useState(0);
  const [priceKey, setPriceKey] = useState(0);
  const [bought, setBought] = useState(0);

  const list = ingredients.data ?? [];
  const liveAccounts = (accounts.data ?? []).filter((a) => !a.archivedAt);
  const pickedAccount = liveAccounts.find((a) => a.id === accountId) ?? liveAccounts[0] ?? null;
  const ing = list.find((i) => i.id === (ingredientId || list[0]?.id));
  const unitCost = prices.data?.find((p) => p.ingredientId === ing?.id)?.latestUnitCost;
  const suggested = unitCost && qty ? Math.round(unitCost * qty) : 0;
  const price = priceTyped ? typedPrice : suggested;
  // A new suggestion while untyped remounts the price box to show it; typing keeps the key, so focus stays.
  const [shownSuggestion, setShownSuggestion] = useState(suggested);
  if (!priceTyped && suggested !== shownSuggestion) {
    setShownSuggestion(suggested);
    setPriceKey((k) => k + 1);
  }
  const off = discount || 0;
  // A discount needs something left to pay: a fully discounted bill would book no cost and no debt.
  const tooMuchOff = off > 0 && off >= price;
  const pay = Math.max(0, price - off);
  const credit = onCredit && pay > 0;
  const ready = !!ing && !!qty && !tooMuchOff;
  const cash = pickedAccount ? pickedAccount.type === 'CASH' : method === 'CASH';
  const from = pickedAccount ? pickedAccount.name : cash ? 'the cash drawer' : 'the bank';

  const save = (another: boolean) => {
    if (!ing || !qty || tooMuchOff) return;
    void run(
      'buy',
      () =>
        receiveDelivery(ing.id, {
          quantity: qty,
          supplier,
          cost: pay,
          discount: off,
          method: pickedAccount ? (cash ? 'CASH' : 'CARD') : method,
          ...(pickedAccount ? { accountId: pickedAccount.id } : {}),
          onCredit: credit,
          expiresOn: expiresOn || undefined,
          // Today means now; an earlier day is filed at midday, so it lands inside that day.
          receivedAt: arrivedOn && arrivedOn < today ? new Date(`${arrivedOn}T12:00:00`).toISOString() : undefined,
        }),
      `${ing.name} bought${credit ? ' on credit' : ''}`,
    ).then((ok) => {
      if (!ok) return;
      setBought((n) => n + 1);
      onSaved();
      if (!another) return onClose();
      setQty('');
      setTypedPrice(0);
      setPriceTyped(false);
      setDiscount('');
      setExpiresOn('');
      setRound((r) => r + 1);
      setPriceKey((k) => k + 1);
    });
  };

  return (
    <DialogShell
      wide
      id="buy-title"
      title={`Buy from ${supplier}`}
      sub={bought > 0 ? `${bought} added so far. Carry on with the next item on the same bill.` : 'It goes into stock, and the price is kept so you can see how it moves.'}
      onClose={onClose}
      onSubmit={() => save(false)}
      actions={
        <>
          <DialogCancel className="mr-auto">{bought > 0 ? 'Done' : 'Cancel'}</DialogCancel>
          <button type="button" disabled={busy || !ready} className={ADMIN_GHOST} onClick={() => save(true)}>
            Add another
          </button>
          <button type="submit" disabled={busy || !ready} className={ADMIN_PRIMARY}>
            {credit ? 'Buy on credit' : 'Add to stock'}
          </button>
        </>
      }
    >
      {ingredients.loading && !ingredients.data ? (
        <p className="text-[13.5px] text-ink-3">Loading ingredients…</p>
      ) : list.length === 0 ? (
        <p className="text-[13.5px] leading-relaxed text-ink-3">There is nothing to buy yet. Add ingredients on the Stock page first.</p>
      ) : (
        <>
          <Step n={1} title="What did you buy?">
            <Select
              aria-label="Ingredient"
              value={ing?.id ?? ''}
              onChange={(id) => {
                setIngredientId(id);
                setQty('');
                setPriceTyped(false);
                setDiscount('');
                setRound((r) => r + 1);
              }}
              options={list.map((i) => ({ value: i.id, label: i.name }))}
            />
            <div className="grid gap-x-3 gap-y-4 sm:grid-cols-2">
              <Field label="Date received">
                <DatePicker value={arrivedOn} max={today} onChange={(v) => setArrivedOn(v || today)} clearable={false} aria-label="Date received" />
              </Field>
              <Field label="Best before (optional)">
                <DatePicker key={`e${round}`} value={expiresOn} min={arrivedOn} onChange={setExpiresOn} aria-label="Best before" />
              </Field>
            </div>
          </Step>

          <Step n={2} title="How much?">
            <Field label="Quantity" hint={ing ? `In stock now: ${formatQty(ing.quantity, ing.unit)}.` : undefined}>
              <QtyField key={`q${round}${ing?.id}`} unit={ing?.unit ?? 'pcs'} onChange={setQty} big={!!ing && ing.unit !== 'pcs' && Math.max(ing.quantity, ing.parLevel) >= 1000} />
            </Field>
          </Step>

          <Step n={3} title="Money">
            <div className="grid gap-x-3 gap-y-4 sm:grid-cols-2">
              <Field label="Price" hint={unitCost ? `Last time ${priceLabel(unitCost, ing?.unit ?? 'pcs', currency)}${!priceTyped && suggested > 0 ? ', filled in' : ''}.` : 'The whole bill for this item.'}>
                <MoneyInput
                  key={`c${priceKey}`}
                  value={price}
                  onChange={(v) => {
                    setPriceTyped(true);
                    setTypedPrice(v);
                  }}
                  currency={currency}
                />
              </Field>
              <Field label="Discount (optional)" error={tooMuchOff ? (price > 0 ? 'Must be less than the price.' : 'Enter the price first.') : undefined}>
                <MoneyInput key={`d${round}`} value={discount} onChange={setDiscount} currency={currency} />
              </Field>
            </div>
            <Segmented
              label="Paid"
              fill
              value={onCredit ? 'credit' : 'now'}
              onChange={(v) => setOnCredit(v === 'credit')}
              options={[
                { value: 'now', label: 'Paid now' },
                { value: 'credit', label: 'On credit' },
              ]}
            />
            {onCredit && pay === 0 && <p className="-mt-1 text-[12.5px] text-ink-3">Enter the price so we know how much you owe.</p>}
            {pay > 0 &&
              !credit &&
              (liveAccounts.length > 0 ? (
                <Field label="Paid from">
                  <Select value={pickedAccount?.id ?? ''} onChange={setAccountId} options={liveAccounts.map((a) => ({ value: a.id, label: `${a.name} · ${MONEY_ACCOUNT_TYPE_LABEL[a.type]}` }))} />
                </Field>
              ) : (
                <Segmented
                  label="Paid with"
                  fill
                  value={method}
                  onChange={setMethod}
                  options={[
                    { value: 'CASH', label: 'Cash' },
                    { value: 'CARD', label: 'Bank' },
                  ]}
                />
              ))}
          </Step>

          {/* What will happen, before it happens. */}
          <div className="grid gap-3 rounded-2xl bg-surface-2/60 px-4 py-4 ring-1 ring-hairline ring-inset" aria-live="polite">
            <Effect icon={<Box size={15} />} tint="bg-surface-3 text-ink-2" label={<>{ing?.name ?? 'Stock'} in stock</>}>
              {ing && qty ? (
                <span className="flex items-baseline gap-2">
                  <span className="text-[12.5px] text-ink-3 line-through decoration-ink-4">{formatQty(ing.quantity, ing.unit)}</span>
                  <span className="font-semibold">{formatQty(ing.quantity + qty, ing.unit)}</span>
                </span>
              ) : (
                <span className="font-semibold text-ink-4">—</span>
              )}
            </Effect>
            {off > 0 && !tooMuchOff && (
              <Effect icon={<Ticket size={15} />} tint="bg-mint/14 text-mint-ink" label="Discount saved">
                <span className="font-semibold text-mint-ink">{formatMoney(off, currency)}</span>
              </Effect>
            )}
            {credit ? (
              <Effect icon={<Wallet size={15} />} tint="bg-berry/14 text-berry-ink" label={<>Added to what you owe {supplier}</>}>
                <span className="font-semibold text-berry-ink">+{formatMoney(pay, currency)}</span>
              </Effect>
            ) : (
              <Effect icon={cash ? <Cash size={15} /> : <Bank size={15} />} tint="bg-flame-1/12 text-flame-1" label={pay > 0 ? <>Leaves {from}</> : 'No price, so nothing goes in the daybook'}>
                <span className={cx('font-semibold', pay > 0 ? 'text-ink' : 'text-ink-4')}>{pay > 0 ? `−${formatMoney(pay, currency)}` : '—'}</span>
              </Effect>
            )}
          </div>
        </>
      )}
    </DialogShell>
  );
}
