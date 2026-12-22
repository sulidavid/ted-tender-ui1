import { lotKey, matchProfileCategory, type MarketProfile } from '@/lib/intel/profile-types';

export type MarketLot = {
  publicationNumber: string;
  lotId: string | null;
  buyerName: string | null;
  winnerName: string | null;
  publicationDate: string | null;
  awardDate: string | null;
  contractEnd: string | null;
  durationMonths: number | null;
  valueEur: number | null;
  valueRaw: string | null;
  valueValid: boolean;
  isFramework: number | null;
  alignmentOk: boolean;
  nTenders: number | null;
  cpv: string | null;
  titleLot: string | null;
  titleProc: string | null;
  descriptionLot?: string | null;
  descriptionProc?: string | null;
  tedUrl: string | null;
};

export type OpenTender = {
  publicationNumber: string;
  title: string | null;
  buyerName: string | null;
  deadline: string | null;
  publicationDate: string | null;
  tedUrl: string | null;
};

export function addMonths(iso: string, months: number): string | null {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match || !Number.isInteger(months)) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1 + months, Number(match[3])));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function knownEnd(lot: MarketLot): string | null {
  if (lot.contractEnd) return lot.contractEnd;
  if (lot.awardDate != null && lot.durationMonths != null && Number.isInteger(lot.durationMonths)) {
    return addMonths(lot.awardDate, lot.durationMonths);
  }
  return null;
}

export function displayTitle(lot: { titleLot: string | null; titleProc: string | null }): string | null {
  return lot.titleLot || lot.titleProc || null;
}

export function lotText(lot: MarketLot): string {
  return [lot.titleLot, lot.titleProc, lot.descriptionLot, lot.descriptionProc].filter(Boolean).join('\n');
}

export function assignedCategory(lot: MarketLot, profile: MarketProfile): string {
  const override = profile.overrides[lotKey(lot.publicationNumber, lot.lotId)]?.category;
  if (override) return override;
  return matchProfileCategory(lotText(lot), (lot.cpv ?? '').split(',').map((code) => code.trim()), profile.categories).label;
}

export function isRelevant(lot: MarketLot, profile: MarketProfile): boolean {
  return profile.overrides[lotKey(lot.publicationNumber, lot.lotId)]?.relevant !== false;
}

export function valueStatus(lot: MarketLot): 'valid' | 'placeholder' | 'framework' | 'missing' | 'not published' {
  if (!lot.alignmentOk) return 'not published';
  if (lot.isFramework === 1) return 'framework';
  if (lot.valueValid && lot.valueEur != null) return 'valid';
  if (lot.valueRaw) return 'placeholder';
  return 'missing';
}

function notices(rows: { publicationNumber: string }[]): number {
  return new Set(rows.map((row) => row.publicationNumber)).size;
}

function percentile(sorted: number[], p: number): number | null {
  if (!sorted.length) return null;
  const rank = Math.ceil(p * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] ?? null;
}

function monthsUntil(end: string, today: string): number | null {
  const endMatch = end.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const todayMatch = today.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!endMatch || !todayMatch) return null;
  let months = (Number(endMatch[1]) - Number(todayMatch[1])) * 12 + (Number(endMatch[2]) - Number(todayMatch[2]));
  if (Number(endMatch[3]) < Number(todayMatch[3])) months -= 1;
  return months;
}

export function todayIso(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function figure(value: string, lots: number): string {
  return lots < 10 ? 'not enough data' : value;
}

export function marketView(lots: MarketLot[], profile: MarketProfile, today = todayIso()) {
  const relevant = lots.filter((lot) => isRelevant(lot, profile));
  const tagged = relevant.map((lot) => ({ ...lot, category: assignedCategory(lot, profile), end: knownEnd(lot) }));

  const ending = tagged
    .filter((lot) => lot.end && monthsUntil(lot.end, today) != null && monthsUntil(lot.end, today)! >= 0 && monthsUntil(lot.end, today)! <= 12)
    .sort((a, b) => (a.end ?? '').localeCompare(b.end ?? ''));

  const winnerMap = new Map<string, typeof tagged>();
  for (const lot of tagged) {
    if (!lot.alignmentOk || !lot.winnerName) continue;
    const group = winnerMap.get(lot.winnerName) ?? [];
    group.push(lot);
    winnerMap.set(lot.winnerName, group);
  }
  const contractTotal = new Set(tagged.filter((lot) => lot.alignmentOk && lot.winnerName).map((lot) => lot.publicationNumber)).size;
  const winners = [...winnerMap.entries()]
    .map(([name, group]) => {
      const contracts = notices(group);
      const categories = new Map<string, number>();
      for (const lot of group) categories.set(lot.category, (categories.get(lot.category) ?? 0) + 1);
      const ranked = [...categories.entries()].sort((a, b) => b[1] - a[1]);
      const main = ranked.length && (ranked.length === 1 || ranked[0][1] > ranked[1][1]) ? ranked[0][0] : null;
      return {
        name,
        contracts,
        lots: group.length,
        notices: contracts,
        share: group.length >= 10 && contractTotal ? Math.round((contracts / contractTotal) * 1000) / 10 : null,
        mainCategory: main,
        publicationNumbers: [...new Set(group.map((lot) => lot.publicationNumber))]
      };
    })
    .sort((a, b) => b.contracts - a.contracts || b.lots - a.lots);

  const buyerMap = new Map<string, typeof tagged>();
  for (const lot of tagged) {
    if (!lot.buyerName) continue;
    const group = buyerMap.get(lot.buyerName) ?? [];
    group.push(lot);
    buyerMap.set(lot.buyerName, group);
  }
  const buyers = [...buyerMap.entries()]
    .map(([name, group]) => {
      const awardDates = group.map((lot) => lot.awardDate).filter((date): date is string => !!date).sort();
      const futureEnds = group.map((lot) => lot.end).filter((date): date is string => !!date && date >= today).sort();
      return {
        name,
        contracts: notices(group),
        lots: group.length,
        notices: notices(group),
        lastAwardDate: awardDates.at(-1) ?? null,
        nextRenewal: futureEnds[0] ?? null,
        publicationNumbers: [...new Set(group.map((lot) => lot.publicationNumber))]
      };
    })
    .sort((a, b) => b.contracts - a.contracts || b.lots - a.lots);

  const sized = tagged.filter((lot) => {
    if (!lot.alignmentOk || lot.valueEur == null || lot.isFramework !== 0) return false;
    if (profile.minValue != null && lot.valueEur < profile.minValue) return false;
    if (profile.maxValue != null && lot.valueEur > profile.maxValue) return false;
    return true;
  });
  const values = sized.map((lot) => lot.valueEur!).sort((a, b) => a - b);
  const bidderLots = tagged.filter((lot) => lot.nTenders != null);
  const bidderValues = bidderLots.map((lot) => lot.nTenders!).sort((a, b) => a - b);

  const quarters = new Map<string, Map<string, { lots: number; notices: Set<string> }>>();
  for (const lot of tagged) {
    if (!lot.publicationDate) continue;
    const month = Number(lot.publicationDate.slice(5, 7));
    if (!month) continue;
    const quarter = `${lot.publicationDate.slice(0, 4)}-Q${Math.floor((month + 2) / 3)}`;
    const categories = quarters.get(quarter) ?? new Map();
    const cell = categories.get(lot.category) ?? { lots: 0, notices: new Set<string>() };
    cell.lots += 1;
    cell.notices.add(lot.publicationNumber);
    categories.set(lot.category, cell);
    quarters.set(quarter, categories);
  }

  return {
    lots: tagged.length,
    notices: notices(tagged),
    ending,
    winners,
    buyers,
    size: {
      lots: sized.length,
      notices: notices(sized),
      p25: values.length >= 10 ? percentile(values, 0.25) : null,
      p50: values.length >= 10 ? percentile(values, 0.5) : null,
      p75: values.length >= 10 ? percentile(values, 0.75) : null,
      enough: values.length >= 10
    },
    bidders: {
      lots: bidderLots.length,
      notices: notices(bidderLots),
      median: bidderValues.length >= 10 ? percentile(bidderValues, 0.5) : null,
      enough: bidderValues.length >= 10
    },
    quarters: [...quarters.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([quarter, categories]) => ({
        quarter,
        categories: [...categories.entries()].map(([category, cell]) => ({
          category,
          lots: cell.lots,
          notices: cell.notices.size
        }))
      }))
  };
}

export function suggestions(lots: MarketLot[], profile: MarketProfile): { include: string[]; exclude: string[] } {
  const rated = lots.filter((lot) => profile.overrides[lotKey(lot.publicationNumber, lot.lotId)]?.relevant != null);
  if (rated.length < 20) return { include: [], exclude: [] };
  const accepted = new Map<string, number>();
  const rejected = new Map<string, number>();
  for (const lot of rated) {
    const relevant = profile.overrides[lotKey(lot.publicationNumber, lot.lotId)]?.relevant === true;
    const bucket = relevant ? accepted : rejected;
    const seen = new Set(
      `${lot.titleLot ?? ''} ${lot.titleProc ?? ''}`
        .toLowerCase()
        .replace(/\//g, '')
        .match(/[a-z0-9äöüß][a-z0-9äöüß-]{3,}/g) ?? []
    );
    for (const token of seen) bucket.set(token, (bucket.get(token) ?? 0) + 1);
  }
  const known = new Set([...profile.includeTerms, ...profile.excludeTerms, ...profile.ignoredSuggestions].map((term) => term.toLowerCase()));
  const include: string[] = [];
  const exclude: string[] = [];
  for (const [term, count] of rejected) {
    if (known.has(term) || count < 2) continue;
    if (count > (accepted.get(term) ?? 0)) exclude.push(term);
  }
  for (const [term, count] of accepted) {
    if (known.has(term) || count < 2) continue;
    if (count > (rejected.get(term) ?? 0)) include.push(term);
  }
  return { include: include.slice(0, 8), exclude: exclude.slice(0, 8) };
}
