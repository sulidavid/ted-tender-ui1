const TWENTY_BILLION = 20_000_000_000;

export type AssessedValue = {
  raw: string | null;
  clean: number | null;
  valid: boolean;
};

/** Repeated-digit placeholders such as 99999999. Short numbers are left to the size rule. */
function isRepeatedDigitPlaceholder(raw: string): boolean {
  const intPart = raw.split('.')[0]?.replace(/\D/g, '') ?? '';
  return intPart.length >= 5 && /^(\d)\1+$/.test(intPart);
}

export function assessValue(raw: string | null): AssessedValue {
  if (raw == null) return { raw: null, clean: null, valid: false };
  const trimmed = raw.trim();
  if (!trimmed) return { raw: null, clean: null, valid: false };
  const clean = Number(trimmed.replace(/\s/g, ''));
  if (!Number.isFinite(clean)) return { raw: trimmed, clean: null, valid: false };
  const valid = clean > 2 && clean < TWENTY_BILLION && !isRepeatedDigitPlaceholder(trimmed);
  return { raw: trimmed, clean, valid };
}
