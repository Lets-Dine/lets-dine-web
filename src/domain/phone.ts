import { PhoneNumberUtil } from 'google-libphonenumber';

const util = PhoneNumberUtil.getInstance();
const REGION = 'NP';

/** Numbers are kept as national digits, ten at most (the sign-up rule). */
export const PHONE_LENGTH = 10;

/** Keeps typing honest: digits only, capped at ten. */
export const cleanPhone = (value: string) => value.replace(/\D/g, '').slice(0, PHONE_LENGTH);

/** True when libphonenumber accepts it as a real number in Nepal. */
export const isValidPhone = (value: string): boolean => {
  try {
    return util.isValidNumberForRegion(util.parse(value, REGION), REGION);
  } catch {
    return false;
  }
};

const MESSAGE = 'Enter a valid phone number.';

/** `undefined` when fine; an empty number is fine (it is optional everywhere it is used). */
export const phoneError = (value: string): string | undefined => (value === '' || isValidPhone(value) ? undefined : MESSAGE);
