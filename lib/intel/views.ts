import { getDb } from '@/lib/intel/db';

type LotRow = {
  publication_number: string;
  lot_id: string | null;
  buyer_name: string | null;
  winner_name: string | null;
  publication_date: string | null;
  award_date: string | null;
  value_raw: string | null;
  value_valid: number;
  value_eur: number | null;
  alignment_ok: number;
  duration_months: number | null;
  contract_end: string | null;
  is_framework: number | null;
  n_tenders: number | null;
  tender_low_raw: string | null;
  tender_low_clean: number | null;
  tender_low_valid: number | null;
  tender_low_currency: string | null;
  tender_high_raw: string | null;
  tender_high_clean: number | null;
  tender_high_valid: number | null;
  tender_high_currency: string | null;
  price_weight_pct: number | null;
  match_status: string | null;
  match_notice: string | null;
  match_estimate_eur: number | null;
  title_lot: string | null;
  title_proc: string | null;
  category: string | null;
  category_method: string | null;
};

function noticesOf(rows: { publication_number: string }[]): string[] {
  return [...new Set(rows.map((row) => row.publication_number))];
}

function percentile(sorted: number[], p: number): number | null {
  if (!sorted.length) return null;
  const rank = Math.ceil(p * sorted.length);
  const index = Math.min(sorted.length, Math.max(1, rank)) - 1;
  return sorted[index];
}

function band(values: number[]): { p25: number | null; p50: number | null; p75: number | null; reliable: boolean } {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    p25: percentile(sorted, 0.25),
    p50: percentile(sorted, 0.5),
    p75: percentile(sorted, 0.75),
    reliable: sorted.length >= 10
  };
}

function addMonths(iso: string, months: number): string | null {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match || !Number.isInteger(months)) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1 + months, Number(match[3])));
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function monthsUntil(end: string, today: string): number | null {
  const endMatch = end.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const todayMatch = today.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!endMatch || !todayMatch) return null;
  let months =
    (Number(endMatch[1]) - Number(todayMatch[1])) * 12 + (Number(endMatch[2]) - Number(todayMatch[2]));
  if (Number(endMatch[3]) < Number(todayMatch[3])) months -= 1;
  return months;
}

function todayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function durationLabel(months: number): string {
  if (Number.isInteger(months) && months > 0 && months % 12 === 0) {
    const years = months / 12;
    return years === 1 ? '1 year' : `${years} years`;
  }
  return Number.isInteger(months) ? `${months} months` : `${months} months`;
}

export function viewsForRun(runId: number) {
  const db = getDb();
  const lots = db
    .prepare(
      `SELECT publication_number, lot_id, buyer_name, winner_name, publication_date, award_date,
              value_raw, value_valid, value_eur, alignment_ok, duration_months, contract_end,
              is_framework, n_tenders, tender_low_raw, tender_low_clean, tender_low_valid, tender_low_currency,
              tender_high_raw, tender_high_clean, tender_high_valid, tender_high_currency,
              price_weight_pct, match_status, match_notice, match_estimate_eur,
              title_lot, title_proc, category, category_method
       FROM lots WHERE run_id = ?`
    )
    .all(runId) as LotRow[];

  const lotCount = lots.length;
  const noticeCount = noticesOf(lots).length;
  const today = todayIso();

  const matched = lots.filter((lot) => lot.match_status === 'matched');
  const noMatch = lots.filter((lot) => lot.match_status === 'no match');
  const ambiguous = lots.filter((lot) => lot.match_status === 'ambiguous');

  const pairMap = new Map<
    string,
    {
      buyer: string;
      winner: string;
      pubs: Set<string>;
      lots: number;
      dates: string[];
      members: { publicationNumber: string; lotId: string | null; category: string }[];
    }
  >();
  for (const lot of lots) {
    if (lot.alignment_ok !== 1 || !lot.buyer_name || !lot.winner_name) continue;
    const key = `${lot.buyer_name}\u0000${lot.winner_name}`;
    const pair = pairMap.get(key) ?? {
      buyer: lot.buyer_name,
      winner: lot.winner_name,
      pubs: new Set<string>(),
      lots: 0,
      dates: [],
      members: []
    };
    pair.pubs.add(lot.publication_number);
    pair.lots += 1;
    pair.members.push({
      publicationNumber: lot.publication_number,
      lotId: lot.lot_id,
      category: lot.category ?? 'unclear'
    });
    if (lot.award_date) pair.dates.push(lot.award_date);
    pairMap.set(key, pair);
  }
  const customers = [...pairMap.values()]
    .map((pair) => {
      const dates = [...pair.dates].sort();
      return {
        buyer: pair.buyer,
        winner: pair.winner,
        contracts: pair.pubs.size,
        lots: pair.lots,
        firstAwardDate: dates[0] ?? null,
        lastAwardDate: dates[dates.length - 1] ?? null,
        publicationNumbers: [...pair.pubs],
        members: pair.members
      };
    })
    .sort((a, b) => b.contracts - a.contracts || b.lots - a.lots);

  const customerLots = customers.reduce((sum, pair) => sum + pair.lots, 0);
  const customerNotices = noticesOf(customers.flatMap((pair) => pair.publicationNumbers.map((publicationNumber) => ({ publication_number: publicationNumber }))));

  const renewals = lots
    .map((lot) => {
      const end = lot.contract_end ?? (lot.award_date && lot.duration_months != null ? addMonths(lot.award_date, lot.duration_months) : null);
      if (!end) return null;
      return {
        buyer: lot.buyer_name,
        winner: lot.alignment_ok === 1 ? lot.winner_name : null,
        endDate: end,
        monthsUntilEnd: monthsUntil(end, today),
        framework: lot.is_framework,
        publicationNumber: lot.publication_number,
        lotId: lot.lot_id,
        category: lot.category ?? 'unclear',
        title: lot.title_lot || lot.title_proc
      };
    })
    .filter((row): row is NonNullable<typeof row> => row != null)
    .sort((a, b) => a.endDate.localeCompare(b.endDate));

  const benchmarkLots = lots.filter((lot) => lot.alignment_ok === 1 && lot.value_eur != null && lot.is_framework === 0);
  const byYearMap = new Map<string, LotRow[]>();
  const byDurationMap = new Map<string, LotRow[]>();
  for (const lot of benchmarkLots) {
    const year = lot.publication_date?.slice(0, 4);
    if (year) {
      const group = byYearMap.get(year) ?? [];
      group.push(lot);
      byYearMap.set(year, group);
    }
    if (lot.duration_months != null) {
      const label = durationLabel(lot.duration_months);
      const group = byDurationMap.get(label) ?? [];
      group.push(lot);
      byDurationMap.set(label, group);
    }
  }
  const groupStats = (groups: Map<string, LotRow[]>) =>
    [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, rows]) => ({
        label,
        lots: rows.length,
        notices: noticesOf(rows).length,
        ...band(rows.map((row) => row.value_eur!)),
        publicationNumbers: noticesOf(rows)
      }));

  const spread = lots
    .filter(
      (lot) =>
        lot.alignment_ok === 1 &&
        lot.tender_low_valid === 1 &&
        lot.tender_high_valid === 1 &&
        lot.tender_low_clean != null &&
        lot.tender_high_clean != null &&
        lot.tender_low_currency != null &&
        lot.tender_low_currency === lot.tender_high_currency
    )
    .map((lot) => ({
      publicationNumber: lot.publication_number,
      lotId: lot.lot_id,
      lowest: lot.tender_low_clean!,
      highest: lot.tender_high_clean!,
      currency: lot.tender_low_currency,
      ratio: lot.tender_high_clean! / lot.tender_low_clean!,
      nTenders: lot.n_tenders,
      category: lot.category ?? 'unclear'
    }))
    .sort((a, b) => b.ratio - a.ratio);

  const compared = lots.filter(
    (lot) => lot.alignment_ok === 1 && lot.match_status === 'matched' && lot.value_eur != null && lot.match_estimate_eur != null && lot.match_estimate_eur > 0
  );
  const ratios = compared.map((lot) => lot.value_eur! / lot.match_estimate_eur!);

  const weighted = lots.filter((lot) => lot.price_weight_pct != null);
  const under30 = weighted.filter((lot) => lot.price_weight_pct! < 30);
  const from30to50 = weighted.filter((lot) => lot.price_weight_pct! >= 30 && lot.price_weight_pct! <= 50);
  const over50 = weighted.filter((lot) => lot.price_weight_pct! > 50);

  const exclusions = lots
    .map((lot) => {
      const reasons: string[] = [];
      if (lot.alignment_ok !== 1) reasons.push('alignment');
      if (lot.is_framework === 1) reasons.push('framework');
      if (lot.value_raw != null && lot.value_valid !== 1 && lot.alignment_ok === 1) reasons.push('placeholder');
      if (lot.alignment_ok === 1 && lot.value_raw == null) reasons.push('missing');
      const inBenchmark = lot.alignment_ok === 1 && lot.value_eur != null && lot.is_framework === 0;
      if (inBenchmark || reasons.length === 0) return null;
      return {
        publicationNumber: lot.publication_number,
        lotId: lot.lot_id,
        buyer: lot.buyer_name,
        winner: lot.alignment_ok === 1 ? lot.winner_name : null,
        reasons,
        category: lot.category ?? 'unclear'
      };
    })
    .filter((row): row is NonNullable<typeof row> => row != null);

  const countReason = (reason: string) => exclusions.filter((row) => row.reasons.includes(reason)).length;

  const categoryCounts: Record<string, number> = {};
  for (const lot of lots) {
    const category = lot.category ?? 'unclear';
    categoryCounts[category] = (categoryCounts[category] ?? 0) + 1;
  }
  const ruleAssigned = lots.filter((lot) => lot.category_method === 'rule' && lot.category && lot.category !== 'unclear').length;
  const llmAssigned = lots.filter((lot) => lot.category_method === 'llm').length;
  const unclear = lots.filter((lot) => (lot.category ?? 'unclear') === 'unclear').length;

  return {
    lots: lotCount,
    notices: noticeCount,
    categoryCounts,
    categoryAssignment: { rule: ruleAssigned, llm: llmAssigned, unclear },
    today,
    match: {
      lots: lotCount,
      notices: noticeCount,
      matched: matched.length,
      matchedNotices: noticesOf(matched).length,
      noMatch: noMatch.length,
      ambiguous: ambiguous.length,
      withEstimate: matched.filter((lot) => lot.match_estimate_eur != null).length
    },
    customers: {
      lots: customerLots,
      notices: customerNotices.length,
      pairs: customers
    },
    renewals: {
      lots: renewals.length,
      notices: noticesOf(renewals.map((row) => ({ publication_number: row.publicationNumber }))).length,
      rows: renewals
    },
    benchmarks: {
      lots: benchmarkLots.length,
      notices: noticesOf(benchmarkLots).length,
      byYear: groupStats(byYearMap),
      byDuration: groupStats(byDurationMap)
    },
    bidSpread: {
      lots: spread.length,
      notices: noticesOf(spread.map((row) => ({ publication_number: row.publicationNumber }))).length,
      rows: spread
    },
    priceVsEstimate: {
      lots: compared.length,
      notices: noticesOf(compared).length,
      ...band(ratios),
      publicationNumbers: noticesOf(compared)
    },
    criteria: {
      lots: weighted.length,
      notices: noticesOf(weighted).length,
      under30: under30.length,
      under30Notices: noticesOf(under30).length,
      under30PublicationNumbers: noticesOf(under30),
      from30to50: from30to50.length,
      from30to50Notices: noticesOf(from30to50).length,
      from30to50PublicationNumbers: noticesOf(from30to50),
      over50: over50.length,
      over50Notices: noticesOf(over50).length,
      over50PublicationNumbers: noticesOf(over50),
      publicationNumbers: noticesOf(weighted)
    },
    exclusions: {
      lots: exclusions.length,
      notices: noticesOf(exclusions.map((row) => ({ publication_number: row.publicationNumber }))).length,
      framework: countReason('framework'),
      placeholder: countReason('placeholder'),
      missing: countReason('missing'),
      alignment: countReason('alignment'),
      rows: exclusions
    }
  };
}
