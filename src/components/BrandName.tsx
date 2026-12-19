import { Fragment, type ReactNode } from 'react';

const MARK = 'FeastoX';

/** The product name. The X takes the brand colour; the rest inherits. */
export function BrandName() {
  return (
    <>
      Feasto<span className="text-flame-3">X</span>
    </>
  );
}

/** The flame mark, sized in em so it scales with the wordmark beside it. The artwork has wide transparent margins, which the negative margins take back. */
export function BrandLogo() {
  return <img src="/feastox-transparent-icon-2048.png" alt="" aria-hidden className="-my-[0.5em] -ml-[0.35em] mr-[0.05em] inline-block size-[2em] -translate-y-[0.12em] align-middle" />;
}

/** Same mark inside a sentence. Text with no mark is returned unchanged. */
export function paintBrand(text: string): ReactNode {
  if (!text.includes(MARK)) return text;
  return text.split(MARK).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <BrandName />}
      {part}
    </Fragment>
  ));
}
