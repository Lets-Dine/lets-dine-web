import { useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import { fetchPaymentQr, submitPaymentProof } from "../../api/staff";
import { uploadToCloudinary } from "../../api/cloudinary";
import { imageForUpload } from "../../domain/readQr";
import { formatMoney } from "../../domain/money";
import type { Invoice } from "../../domain/subscription";
import { Check, Clock, X } from "../icons";
import { cx } from "../ui";
import { ADMIN_GHOST, ADMIN_PRIMARY, useCommand } from "./kit";

/** The QR is shown at one fixed size, so the tile, the loading state and the fallback are all exactly that big and nothing jumps when it loads. */
const QR_BOX = "block size-[min(16rem,calc(100vw-6.5rem))]";
const MAX_BYTES = 10 * 1024 * 1024;

type Stage = "pay" | "proof" | "sent";

/**
 * Stand-in for eSewa checkout until it is live: the owner scans our eSewa QR, pays, then attaches a screenshot of the
 * statement. The invoice stays open until the team confirms the money arrived, so the last screen says so plainly.
 */
export function QrPayDialog({
  invoice,
  onClose,
  onDone,
}: {
  invoice: Invoice;
  onClose: () => void;
  onDone: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const { busy, run } = useCommand();
  const [stage, setStage] = useState<Stage>("pay");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** undefined while loading; null when the platform has not set one. */
  const [qr, setQr] = useState<string | null | undefined>(undefined);
  const qrMissing = qr === null;

  useEffect(() => {
    const d = box.current;
    if (d && !d.open) d.showModal();
  }, []);

  useEffect(() => {
    fetchPaymentQr().then(setQr, () => setQr(null));
  }, []);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const take = (picked: File | undefined) => {
    if (!picked) return;
    if (!picked.type.startsWith("image/"))
      return setError("That is not an image. Use a screenshot (PNG or JPG).");
    if (picked.size > MAX_BYTES)
      return setError(
        "That image is over 10 MB. Take a fresh screenshot and try again.",
      );
    setError(null);
    setFile(picked);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    take(e.dataTransfer.files[0]);
  };

  const submit = () => {
    if (!file) return;
    setError(null);
    void run(
      "proof",
      async () => {
        const url = await uploadToCloudinary(
          await imageForUpload(file),
          "payment-proof",
        );
        await submitPaymentProof(invoice.id, url);
      },
      undefined,
      setError,
    ).then((ok) => ok && setStage("sent"));
  };

  const amount = formatMoney(invoice.amount, invoice.currency);
  const heading =
    stage === "pay"
      ? "Pay with eSewa"
      : stage === "proof"
        ? "Show us the payment"
        : "Payment sent for checking";

  return (
    <dialog
      ref={box}
      aria-labelledby="qr-title"
      onClose={stage === "sent" ? onDone : onClose}
      onCancel={(e) => busy && e.preventDefault()}
      className="m-auto max-h-[calc(100dvh-1.5rem)] w-[min(27rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-3xl bg-docket-surface p-5 text-docket-ink shadow-[0_28px_60px_-18px_rgb(0_0_0/0.7)] ring-1 ring-hairline-strong ring-inset backdrop:bg-black/65 sm:p-6"
    >
      {stage !== "sent" && (
        <div
          className="mb-4 flex items-center gap-3"
          aria-label={`Step ${stage === "pay" ? 1 : 2} of 2`}
          role="group"
        >
          <div className="flex flex-1 gap-1.5" aria-hidden>
            <span className="h-1 flex-1 rounded-full bg-flame-1" />
            <span
              className={cx(
                "h-1 flex-1 rounded-full transition-colors duration-300",
                stage === "proof" ? "bg-flame-1" : "bg-docket-line",
              )}
            />
          </div>
          <span className="text-[12.5px] font-semibold text-docket-inksoft tnum">
            Step {stage === "pay" ? 1 : 2} of 2
          </span>
        </div>
      )}

      <h2
        id="qr-title"
        className="text-balance text-[22px] font-semibold leading-tight"
      >
        {heading}
      </h2>

      {stage === "pay" && (
        <>
          <p className="mt-3 font-mono text-[34px] font-bold leading-none tnum">
            {amount}
          </p>
          <p className="mt-2 text-[13.5px] leading-snug text-docket-inksoft">
            Open eSewa, scan this code and pay exactly this amount. Add{" "}
            <span className="font-mono text-docket-ink">{invoice.number}</span>{" "}
            in the remarks if eSewa asks.
          </p>

          <div className="mx-auto mt-4 w-fit">
            {qrMissing ? (
              <p
                className={`${QR_BOX} grid place-items-center px-4 text-center text-[13.5px] text-docket-inksoft`}
              >
                The QR is not available yet. Contact us and we will take your
                payment another way.
              </p>
            ) : qr ? (
              <img
                src={qr}
                alt="FeastoX eSewa payment QR code"
                className={`${QR_BOX} object-contain`}
                onError={() => setQr(null)}
              />
            ) : (
              <div
                className={`${QR_BOX} animate-pulse rounded-xl bg-surface-3 motion-reduce:animate-none`}
                role="img"
                aria-label="Loading the QR code"
              />
            )}
          </div>

          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              className={ADMIN_GHOST}
              onClick={() => box.current?.close()}
            >
              Not now
            </button>
            <button
              type="button"
              className={ADMIN_PRIMARY}
              onClick={() => setStage("proof")}
              disabled={!qr}
            >
              I have paid
            </button>
          </div>
        </>
      )}

      {stage === "proof" && (
        <>
          <p className="mt-2 text-[13.5px] leading-snug text-docket-inksoft">
            Add a screenshot of your eSewa statement showing the {amount}{" "}
            payment. We match it to your invoice before your plan continues.
          </p>

          <input
            ref={picker}
            type="file"
            accept="image/*"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => (take(e.target.files?.[0]), (e.target.value = ""))}
          />

          {file && preview ? (
            <div className="mt-4 flex items-center gap-3 rounded-2xl bg-surface-2 p-2.5 ring-1 ring-hairline ring-inset">
              <img
                src={preview}
                alt="Your payment statement"
                className="size-20 shrink-0 rounded-xl object-cover object-top"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-semibold">
                  {file.name}
                </p>
                <p className="text-[12.5px] text-docket-inksoft tnum">
                  {(file.size / 1024 / 1024).toFixed(1)} MB
                </p>
                <button
                  type="button"
                  onClick={() => picker.current?.click()}
                  disabled={busy}
                  className="mt-1 text-[13px] font-semibold text-flame-1 underline underline-offset-4 disabled:opacity-50"
                >
                  Choose a different image
                </button>
              </div>
              <button
                type="button"
                aria-label="Remove statement"
                onClick={() => setFile(null)}
                disabled={busy}
                className="grid size-9 shrink-0 place-items-center rounded-full text-docket-inksoft transition-colors hover:bg-surface-3 hover:text-docket-ink disabled:opacity-50"
              >
                <X size={16} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => picker.current?.click()}
              onDragOver={(e) => (e.preventDefault(), setDragging(true))}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cx(
                "mt-4 grid w-full place-items-center gap-1 rounded-2xl border border-dashed px-4 py-9 text-center transition-colors duration-200",
                dragging
                  ? "border-flame-1 bg-flame-2/12"
                  : "border-docket-line bg-surface-2/50 hover:bg-surface-2",
              )}
            >
              <span className="text-[14.5px] font-semibold">
                Upload payment statement
              </span>
              <span className="text-[12.5px] text-docket-inksoft">
                or drop it here · PNG or JPG, up to 10 MB
              </span>
            </button>
          )}

          {error && (
            <p
              role="alert"
              className="mt-3 text-[13px] font-semibold text-docket-berry"
            >
              {error}
            </p>
          )}

          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              className={ADMIN_GHOST}
              onClick={() => setStage("pay")}
              disabled={busy}
            >
              Back to QR
            </button>
            <button
              type="button"
              className={ADMIN_PRIMARY}
              onClick={submit}
              disabled={!file || busy}
            >
              {busy
                ? "Sending…"
                : error && file
                  ? "Try again"
                  : "Send for confirmation"}
            </button>
          </div>
        </>
      )}

      {stage === "sent" && (
        <div role="status">
          <span className="mt-4 grid size-12 place-items-center rounded-full bg-mint-ink/15 text-mint-ink">
            <Check size={22} />
          </span>
          <p className="mt-4 text-[14px] leading-relaxed text-docket-ink">
            We have your screenshot for{" "}
            <span className="font-mono">{invoice.number}</span> ({amount}).
          </p>
          <p className="mt-2 flex items-start gap-2 text-[13.5px] leading-snug text-docket-inksoft">
            <Clock size={16} className="mt-0.5 shrink-0" />
            <span>
              We check it against our eSewa statement, then your plan continues.
              Nothing else to do.
            </span>
          </p>
          <div className="mt-5 flex justify-end">
            <button
              type="button"
              className={ADMIN_PRIMARY}
              onClick={onDone}
              autoFocus
            >
              Back to my plan
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
