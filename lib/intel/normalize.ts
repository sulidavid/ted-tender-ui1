import { classifyLot } from '@/lib/intel/categories';
import { assessValue } from '@/lib/intel/values';

export type NoticeJson = Record<string, unknown>;

export type LotDraft = {
  publicationNumber: string;
  lotId: string | null;
  buyerName: string | null;
  buyerCountry: string | null;
  publicationDate: string | null;
  winnerName: string | null;
  winnerId: string | null;
  valueRaw: string | null;
  valueClean: number | null;
  valueValid: number;
  valueEur: number | null;
  currency: string | null;
  nTenders: number | null;
  cpv: string | null;
  alignmentOk: number;
  tedUrl: string | null;
  durationMonths: number | null;
  durationRaw: string | null;
  contractStart: string | null;
  contractEnd: string | null;
  awardDate: string | null;
  tenderValueRaw: string | null;
  tenderValueClean: number | null;
  tenderValueValid: number;
  tenderValueEur: number | null;
  tenderValueCurrency: string | null;
  tenderLowRaw: string | null;
  tenderLowClean: number | null;
  tenderLowValid: number;
  tenderLowEur: number | null;
  tenderLowCurrency: string | null;
  tenderHighRaw: string | null;
  tenderHighClean: number | null;
  tenderHighValid: number;
  tenderHighEur: number | null;
  tenderHighCurrency: string | null;
  estimatedRaw: string | null;
  estimatedClean: number | null;
  estimatedValid: number;
  estimatedEur: number | null;
  estimatedCurrency: string | null;
  isFramework: number | null;
  priceWeightPct: number | null;
  qualityWeightPct: number | null;
  procedureId: string | null;
  awardNoticeType: string | null;
  titleLot: string | null;
  titleProc: string | null;
  descriptionLot: string | null;
  descriptionProc: string | null;
  category: string;
  categoryMethod: string;
  categoryTerms: string;
};

function stringArray(value: unknown): string[] | null {
  if (value == null) return null;
  if (!Array.isArray(value)) return null;
  if (!value.every((item) => typeof item === 'string')) return null;
  return value.map((item) => item.trim());
}

/** One language list. Null when the field is absent. Throws the caller into "unaligned" when languages disagree. */
function localizedList(value: unknown): { items: string[] } | { conflict: true } | null {
  if (value == null) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? { items: [trimmed] } : null;
  }
  if (Array.isArray(value)) {
    if (!value.every((item) => typeof item === 'string')) return { conflict: true };
    const items = value.map((item) => item.trim()).filter((item) => item.length > 0);
    return items.length ? { items } : null;
  }
  if (typeof value !== 'object') return { conflict: true };
  const entries = Object.entries(value as Record<string, unknown>).filter(([, item]) => item != null);
  if (!entries.length) return null;
  const lists = entries.map(([, item]) => stringArray(Array.isArray(item) ? item : typeof item === 'string' ? [item] : null));
  if (lists.some((list) => list == null)) return { conflict: true };
  const lengths = new Set(lists.map((list) => list!.length));
  if (lengths.size !== 1) return { conflict: true };
  const preferred = ['deu', 'DEU', 'eng', 'ENG', 'en', 'EN', 'fra', 'FRA'];
  for (const lang of preferred) {
    const found = entries.findIndex(([key]) => key === lang);
    if (found >= 0) return { items: lists[found]! };
  }
  return { items: lists[0]! };
}

function scalarByLot(value: unknown, lotCount: number): { values: (string | null)[] | null; ok: boolean } {
  const list = localizedList(value);
  if (list && 'conflict' in list) return { values: null, ok: false };
  if (!list) {
    const plain = stringArray(value);
    if (value != null && plain == null && typeof value !== 'string') return { values: null, ok: false };
    if (!plain || plain.length === 0) return { values: null, ok: true };
    if (plain.length === 1) return { values: Array(lotCount).fill(plain[0]), ok: true };
    if (plain.length === lotCount) return { values: plain, ok: true };
    return { values: null, ok: false };
  }
  if (list.items.length === 1) return { values: Array(lotCount).fill(list.items[0]), ok: true };
  if (list.items.length === lotCount) return { values: list.items, ok: true };
  return { values: null, ok: false };
}

function lotIds(notice: NoticeJson): { ids: string[]; ok: boolean } {
  const identified = stringArray(notice['identifier-lot']);
  const resulted = stringArray(notice['result-lot-identifier']);
  const idBad = notice['identifier-lot'] != null && identified == null;
  const resultBad = notice['result-lot-identifier'] != null && resulted == null;
  if (idBad || resultBad) return { ids: identified ?? resulted ?? [], ok: false };
  if (identified && resulted) {
    const same =
      identified.length === resulted.length && identified.every((id, index) => id === resulted[index]);
    return { ids: identified, ok: same && identified.length > 0 };
  }
  const ids = identified ?? resulted ?? [];
  return { ids, ok: ids.length > 0 };
}

function winnerSeries(
  notice: NoticeJson,
  lotCount: number
): { names: (string | null)[] | null; ids: (string | null)[] | null; ok: boolean } {
  const names = localizedList(notice['winner-name']);
  const ids = stringArray(notice['winner-identifier']);
  const countries = stringArray(notice['winner-country']);
  if (notice['winner-identifier'] != null && ids == null) return { names: null, ids: null, ok: false };
  if (notice['winner-country'] != null && countries == null) return { names: null, ids: null, ok: false };
  if (names && 'conflict' in names) return { names: null, ids: null, ok: false };

  const nameList = names && !('conflict' in names) ? names.items : null;
  const present = [nameList, ids, countries].filter((list) => list && list.length > 0) as string[][];
  if (!present.length) return { names: null, ids: null, ok: true };
  if (present.some((list) => list.length !== lotCount)) return { names: null, ids: null, ok: false };
  return {
    names: nameList,
    ids,
    ok: true
  };
}

/** One currency code covers every value. Any other length must match the values one-for-one. */
function currenciesFor(currency: string[] | null, count: number): { values: string[] | null; ok: boolean } {
  if (!currency || currency.length === 0) return { values: null, ok: true };
  if (currency.length === 1) return { values: Array(count).fill(currency[0]), ok: true };
  if (currency.length === count) return { values: currency, ok: true };
  return { values: null, ok: false };
}

function valuesInLotOrder(lotIds: string[], tenderLots: string[], tenderValues: string[]): string[] | null {
  if (tenderLots.length !== tenderValues.length || tenderLots.length !== lotIds.length) return null;
  if (tenderLots.every((id, index) => id === lotIds[index])) return tenderValues;
  const positions = new Map<string, number>();
  for (let index = 0; index < tenderLots.length; index += 1) {
    if (positions.has(tenderLots[index])) return null;
    positions.set(tenderLots[index], index);
  }
  if (lotIds.some((id) => !positions.has(id))) return null;
  return lotIds.map((id) => tenderValues[positions.get(id)!]);
}

/**
 * Lot values come from result-value-lot when that array matches the lot ids.
 * Otherwise from tender-value when each lot id appears exactly once.
 * result-value-notice is never copied onto lots.
 */
function valueSeries(
  notice: NoticeJson,
  ids: string[]
): { raw: (string | null)[] | null; currency: (string | null)[] | null; ok: boolean } {
  const lotCount = ids.length;
  const lotRaw = stringArray(notice['result-value-lot']);
  const lotCurrency = stringArray(notice['result-value-cur-lot']);
  if (notice['result-value-lot'] != null && lotRaw == null) return { raw: null, currency: null, ok: false };
  if (notice['result-value-cur-lot'] != null && lotCurrency == null) return { raw: null, currency: null, ok: false };

  if (lotRaw && lotRaw.length === lotCount) {
    const tenderValues = stringArray(notice['tender-value']);
    const tenderCurrency = stringArray(notice['tender-value-cur']);
    const sameAmounts =
      tenderValues != null &&
      tenderValues.length === lotRaw.length &&
      tenderValues.every((amount, index) => amount === lotRaw[index]);
    const currency = currenciesFor(lotCurrency ?? (sameAmounts ? tenderCurrency : null), lotCount);
    return { raw: lotRaw, currency: currency.values, ok: currency.ok };
  }

  const tenderValues = stringArray(notice['tender-value']);
  const tenderLots = stringArray(notice['tender-lot-identifier']);
  const tenderCurrency = stringArray(notice['tender-value-cur']);
  if (notice['tender-value'] != null && tenderValues == null) return { raw: null, currency: null, ok: false };
  if (notice['tender-lot-identifier'] != null && tenderLots == null && tenderValues) {
    return { raw: null, currency: null, ok: false };
  }
  if (tenderValues && tenderLots) {
    const ordered = valuesInLotOrder(ids, tenderLots, tenderValues);
    if (ordered) {
      const currency = currenciesFor(tenderCurrency, lotCount);
      return { raw: ordered, currency: currency.values, ok: currency.ok };
    }
  }

  if (lotRaw && lotRaw.length !== lotCount) return { raw: null, currency: null, ok: false };
  return { raw: null, currency: null, ok: true };
}

function bidderSeries(notice: NoticeJson, lotCount: number): (number | null)[] | null {
  const codes = stringArray(notice['received-submissions-type-code']);
  const vals = stringArray(notice['received-submissions-type-val']);
  if (!codes || !vals || codes.length !== vals.length) return null;
  const tenders: number[] = [];
  for (let index = 0; index < codes.length; index += 1) {
    if (codes[index] !== 'tenders') continue;
    const parsed = Number(vals[index]);
    if (!Number.isInteger(parsed) || parsed < 0) return null;
    tenders.push(parsed);
  }
  if (tenders.length !== lotCount) return null;
  return tenders;
}

function preferredLanguage(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  for (const lang of ['deu', 'DEU', 'eng', 'ENG', 'fra', 'FRA']) {
    if (record[lang] != null) return record[lang];
  }
  return Object.values(record).find((item) => item != null) ?? null;
}

/** Lot text only when the language list has one entry per lot. One string is kept for a one-lot notice. */
function lotTexts(value: unknown, lotCount: number): (string | null)[] | null {
  const inner = preferredLanguage(value);
  if (typeof inner === 'string') {
    const text = inner.trim();
    return text && lotCount === 1 ? [text] : null;
  }
  if (!Array.isArray(inner) || !inner.every((item) => typeof item === 'string') || inner.length !== lotCount) return null;
  return inner.map((item) => item.trim() || null);
}

function noticeText(value: unknown): string | null {
  const inner = preferredLanguage(value);
  if (typeof inner === 'string' && inner.trim()) return inner.trim();
  if (Array.isArray(inner) && inner.length === 1 && typeof inner[0] === 'string' && inner[0].trim()) return inner[0].trim();
  return null;
}

function uniqueCodes(values: (string | null | undefined)[]): string[] {
  return [...new Set(values.map((code) => code?.trim() ?? '').filter((code) => code.length > 0))];
}

/** Main and additional CPV codes for one lot. A longer additional list is kept only for a one-lot notice. */
function cpvCodesFor(notice: NoticeJson, lotCount: number, index: number): string[] {
  const main = stringArray(notice['main-classification-lot']);
  const additional = stringArray(notice['additional-classification-lot']);
  const codes: string[] = [];
  if (main && main.length === lotCount) codes.push(main[index] ?? '');
  else if (lotCount === 1 && main) codes.push(...main);
  if (additional && lotCount === 1) codes.push(...additional);
  else if (additional && additional.length === lotCount) codes.push(additional[index] ?? '');
  if (lotCount === 1) {
    const procMain = stringArray(notice['main-classification-proc']);
    const procAdditional = stringArray(notice['additional-classification-proc']);
    if (procMain) codes.push(...procMain);
    if (procAdditional) codes.push(...procAdditional);
  }
  const found = uniqueCodes(codes);
  if (found.length) return found;
  const flat = stringArray(notice['classification-cpv']);
  if (!flat) return [];
  if (lotCount === 1) return uniqueCodes(flat);
  if (flat.length === lotCount) return uniqueCodes([flat[index]]);
  return [];
}

function publicationDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : value;
}

function tedHtml(notice: NoticeJson): string | null {
  const links = notice.links;
  if (!links || typeof links !== 'object') return null;
  const html = (links as { html?: unknown }).html;
  if (!html || typeof html !== 'object') return null;
  const record = html as Record<string, unknown>;
  for (const lang of ['ENG', 'DEU', 'FRA']) {
    if (typeof record[lang] === 'string' && record[lang]) return record[lang] as string;
  }
  const first = Object.values(record).find((item) => typeof item === 'string' && item.trim());
  return typeof first === 'string' ? first : null;
}

function emptyValue(): {
  valueRaw: string | null;
  valueClean: number | null;
  valueValid: number;
  valueEur: number | null;
  currency: string | null;
} {
  return { valueRaw: null, valueClean: null, valueValid: 0, valueEur: null, currency: null };
}

type Money = {
  raw: string | null;
  clean: number | null;
  valid: number;
  eur: number | null;
  currency: string | null;
};

function emptyMoney(): Money {
  return { raw: null, clean: null, valid: 0, eur: null, currency: null };
}

function moneyFrom(raw: string | null, currency: string | null): Money {
  if (raw == null || !raw.trim()) return emptyMoney();
  const assessed = assessValue(raw);
  const code = currency?.trim() ? currency.trim().toUpperCase() : null;
  return {
    raw: assessed.raw,
    clean: assessed.clean,
    valid: assessed.valid ? 1 : 0,
    eur: assessed.valid && code === 'EUR' ? assessed.clean : null,
    currency: code
  };
}

/** Per-lot strings only when the array length is the lot count. A single value is not copied onto every lot. */
function alignedStrings(value: unknown, lotCount: number): string[] | null {
  const list = stringArray(value);
  if (!list || list.length !== lotCount) return null;
  return list;
}

function dateOnly(value: string | null): string | null {
  if (!value) return null;
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function scalarText(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function durationFor(rawValue: string | null, unit: string | null): { months: number | null; raw: string | null } {
  if (!rawValue && !unit) return { months: null, raw: null };
  const raw = [rawValue, unit].filter((part) => part && part.trim()).join(' ') || null;
  if (!rawValue || !unit) return { months: null, raw };
  const amount = Number(rawValue);
  if (!Number.isFinite(amount) || amount <= 0) return { months: null, raw };
  if (unit === 'MONTH' && Number.isInteger(amount)) return { months: amount, raw };
  if (unit === 'YEAR') {
    const months = amount * 12;
    if (Number.isInteger(months)) return { months, raw };
  }
  return { months: null, raw };
}

const FRAMEWORK_CODES = new Set(['fa-wo-rc', 'fa-w-rc', 'fa-mix']);

function frameworkFlag(code: string | null): number | null {
  if (!code) return null;
  if (code === 'none') return 0;
  if (FRAMEWORK_CODES.has(code)) return 1;
  return null;
}

function percentNumber(raw: string): number | null {
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** One published percentage. Several values for the same type are left unpublished rather than added together. */
function singlePercent(types: string[], numbers: string[], codes: string[], kind: string): number | null {
  const hits: number[] = [];
  for (let index = 0; index < types.length; index += 1) {
    if (types[index] !== kind || codes[index] !== 'per-exa') continue;
    const value = percentNumber(numbers[index]);
    if (value == null) return null;
    hits.push(value);
  }
  return hits.length === 1 ? hits[0] : null;
}

function criterionWeights(
  notice: NoticeJson,
  lotCount: number
): { price: (number | null)[]; quality: (number | null)[] } {
  const blank = { price: Array<number | null>(lotCount).fill(null), quality: Array<number | null>(lotCount).fill(null) };
  const types = stringArray(notice['award-criterion-type-lot']);
  const numbers = stringArray(notice['award-criterion-number-lot']);
  const codes = stringArray(notice['award-criterion-number-weight-lot']);
  if (!types || !numbers || !codes) return blank;
  if (types.length !== numbers.length || types.length !== codes.length) return blank;
  if (lotCount === 1) {
    return {
      price: [singlePercent(types, numbers, codes, 'price')],
      quality: [singlePercent(types, numbers, codes, 'quality')]
    };
  }
  if (types.length !== lotCount) return blank;
  const price: (number | null)[] = [];
  const quality: (number | null)[] = [];
  for (let index = 0; index < lotCount; index += 1) {
    const value = codes[index] === 'per-exa' ? percentNumber(numbers[index]) : null;
    price.push(types[index] === 'price' ? value : null);
    quality.push(types[index] === 'quality' ? value : null);
  }
  return { price, quality };
}

function currenciesAt(currency: unknown, count: number): (string | null)[] | null {
  const list = stringArray(currency);
  if (!list || list.length === 0) return Array(count).fill(null);
  if (list.length === 1) return Array(count).fill(list[0]);
  if (list.length === count) return list;
  return null;
}

function awardEstimates(notice: NoticeJson, lotCount: number): Money[] {
  const lotValues = alignedStrings(notice['estimated-value-lot'], lotCount);
  if (lotValues) {
    const currencies = currenciesAt(notice['estimated-value-cur-lot'], lotCount);
    return lotValues.map((raw, index) => moneyFrom(raw, currencies?.[index] ?? null));
  }
  if (lotCount === 1) {
    const proc = scalarText(notice['estimated-value-proc']);
    if (proc) return [moneyFrom(proc, scalarText(notice['estimated-value-cur-proc']))];
  }
  return Array.from({ length: lotCount }, () => emptyMoney());
}

export function normalizeNotice(notice: NoticeJson): LotDraft[] {
  const publicationNumber = typeof notice['publication-number'] === 'string' ? notice['publication-number'] : '';
  const { ids, ok: lotsOk } = lotIds(notice);
  const lotCount = ids.length;
  const winners = lotCount ? winnerSeries(notice, lotCount) : { names: null, ids: null, ok: false };
  const values = lotCount ? valueSeries(notice, ids) : { raw: null, currency: null, ok: false };
  const alignmentOk = lotsOk && winners.ok && values.ok ? 1 : 0;
  const bidders = lotCount ? bidderSeries(notice, lotCount) : null;
  const titles = lotCount ? lotTexts(notice['title-lot'], lotCount) : null;
  const descriptions = lotCount ? lotTexts(notice['description-lot'], lotCount) : null;
  const titleProc = noticeText(notice['title-proc']);
  const descriptionProc = noticeText(notice['description-proc']);
  const date = publicationDate(notice['publication-date']);
  const url = tedHtml(notice);
  const buyers = lotCount ? scalarByLot(notice['buyer-name'], lotCount) : { values: null, ok: false };
  const buyerCountries = lotCount ? scalarByLot(notice['buyer-country'], lotCount) : { values: null, ok: false };
  const durationValues = lotCount ? alignedStrings(notice['duration-period-value-lot'], lotCount) : null;
  const durationUnits = lotCount ? alignedStrings(notice['duration-period-unit-lot'], lotCount) : null;
  const startDates = lotCount ? alignedStrings(notice['contract-duration-start-date-lot'], lotCount) : null;
  const endDates = lotCount ? alignedStrings(notice['contract-duration-end-date-lot'], lotCount) : null;
  const awardDates = lotCount ? alignedStrings(notice['winner-decision-date'], lotCount) : null;
  const frameworkCodes = lotCount ? alignedStrings(notice['framework-agreement-lot'], lotCount) : null;
  const weights = lotCount ? criterionWeights(notice, lotCount) : { price: [], quality: [] };
  const procedureId = scalarText(notice['procedure-identifier']);
  const awardNoticeType = scalarText(notice['notice-type']);

  const tenderOrdered = (() => {
    if (!lotCount) return null;
    const tenderValues = stringArray(notice['tender-value']);
    const tenderLots = stringArray(notice['tender-lot-identifier']);
    if (!tenderValues || !tenderLots) return null;
    return valuesInLotOrder(ids, tenderLots, tenderValues);
  })();
  const tenderCurrencies = tenderOrdered ? currenciesAt(notice['tender-value-cur'], lotCount) : null;
  const lowValues = lotCount ? alignedStrings(notice['tender-value-lowest'], lotCount) : null;
  const highValues = lotCount ? alignedStrings(notice['tender-value-highest'], lotCount) : null;
  const lowCurrencies = lowValues ? currenciesAt(notice['tender-value-cur-lowest'], lotCount) : null;
  const highCurrencies = highValues ? currenciesAt(notice['tender-value-cur-highest'], lotCount) : null;
  const estimates = lotCount ? awardEstimates(notice, lotCount) : [];

  const skeleton = lotCount ? ids : [null];
  return skeleton.map((lotId, index) => {
    const useStats = alignmentOk === 1;
    let value = emptyValue();
    if (useStats && values.raw) {
      const assessed = assessValue(values.raw[index] ?? null);
      const currency = values.currency?.[index]?.toUpperCase() ?? null;
      value = {
        valueRaw: assessed.raw,
        valueClean: assessed.clean,
        valueValid: assessed.valid ? 1 : 0,
        valueEur: assessed.valid && currency === 'EUR' ? assessed.clean : null,
        currency
      };
    }
    const tender = useStats && tenderOrdered ? moneyFrom(tenderOrdered[index] ?? null, tenderCurrencies?.[index] ?? null) : emptyMoney();
    const low = useStats && lowValues ? moneyFrom(lowValues[index] ?? null, lowCurrencies?.[index] ?? null) : emptyMoney();
    const high = useStats && highValues ? moneyFrom(highValues[index] ?? null, highCurrencies?.[index] ?? null) : emptyMoney();
    const estimate = useStats ? estimates[index] ?? emptyMoney() : emptyMoney();
    const duration = durationFor(durationValues?.[index] ?? null, durationUnits?.[index] ?? null);
    const titleLot = titles?.[index] ?? null;
    const descriptionLot = descriptions?.[index] ?? null;
    const cpvCodes = lotCount ? cpvCodesFor(notice, lotCount, index) : [];
    const classified = classifyLot({
      title: [titleLot, titleProc].filter((part): part is string => !!part).join('\n'),
      description: [descriptionLot, descriptionProc].filter((part): part is string => !!part).join('\n'),
      cpvCodes
    });
    return {
      publicationNumber,
      lotId,
      buyerName: buyers.ok ? buyers.values?.[index] ?? null : null,
      buyerCountry: buyerCountries.ok ? buyerCountries.values?.[index] ?? null : null,
      publicationDate: date,
      winnerName: useStats ? winners.names?.[index] ?? null : null,
      winnerId: useStats ? winners.ids?.[index] ?? null : null,
      ...value,
      nTenders: bidders ? bidders[index] ?? null : null,
      cpv: cpvCodes.length ? cpvCodes.join(', ') : null,
      alignmentOk,
      tedUrl: url,
      durationMonths: duration.months,
      durationRaw: duration.raw,
      contractStart: dateOnly(startDates?.[index] ?? null),
      contractEnd: dateOnly(endDates?.[index] ?? null),
      awardDate: dateOnly(awardDates?.[index] ?? null),
      tenderValueRaw: tender.raw,
      tenderValueClean: tender.clean,
      tenderValueValid: tender.valid,
      tenderValueEur: tender.eur,
      tenderValueCurrency: tender.currency,
      tenderLowRaw: low.raw,
      tenderLowClean: low.clean,
      tenderLowValid: low.valid,
      tenderLowEur: low.eur,
      tenderLowCurrency: low.currency,
      tenderHighRaw: high.raw,
      tenderHighClean: high.clean,
      tenderHighValid: high.valid,
      tenderHighEur: high.eur,
      tenderHighCurrency: high.currency,
      estimatedRaw: estimate.raw,
      estimatedClean: estimate.clean,
      estimatedValid: estimate.valid,
      estimatedEur: estimate.eur,
      estimatedCurrency: estimate.currency,
      isFramework: frameworkFlag(frameworkCodes?.[index] ?? null),
      priceWeightPct: weights.price[index] ?? null,
      qualityWeightPct: weights.quality[index] ?? null,
      procedureId,
      awardNoticeType,
      titleLot,
      titleProc,
      descriptionLot,
      descriptionProc,
      category: classified.category,
      categoryMethod: classified.method,
      categoryTerms: JSON.stringify(classified.terms)
    };
  });
}
