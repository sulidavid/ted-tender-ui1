'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import styles from '@/app/intel/intel.module.css';
import IntelViews, { type IntelViewData } from '@/components/intel/IntelViews';
import { CATEGORY_IDS, CATEGORY_LABELS, type CategoryId, isCategoryId } from '@/lib/intel/categories';

const COUNTRIES = [
  ['DEU', 'Germany'],
  ['AUT', 'Austria'],
  ['CHE', 'Switzerland'],
  ['FRA', 'France'],
  ['ITA', 'Italy'],
  ['ESP', 'Spain'],
  ['NLD', 'Netherlands'],
  ['BEL', 'Belgium'],
  ['POL', 'Poland'],
  ['GRC', 'Greece']
] as const;

const SUGGESTED = [
  'Which suppliers won the most awards, and what valid EUR value is attached?',
  'What is the median number of bidders, and which notices report a bidder count?',
  'Which notices have a valid EUR award value, and what do those values sum to?'
];

const HIDDEN_KEY = 'ted-intel-hidden-publications';
const OVERRIDE_KEY = 'ted-intel-category-overrides';

type RunResponse = { id: number; total: number | null; ingested: number; query: string };

type NamedStat = {
  name: string;
  count: number;
  valueEur: number | null;
  publicationNumbers: string[];
};

type Stats = {
  runId: number;
  tedTotal: number | null;
  ingested: number;
  valueRule: string;
  coverage: {
    lots: number;
    notices: number;
    withWinner: number;
    withValidValue: number;
    withEurValue: number;
    withBidders: number;
    aligned: number;
    winnerPct: number | null;
    validValuePct: number | null;
    biddersPct: number | null;
    alignedPct: number | null;
  };
  totals: {
    notices: number;
    lots: number;
    validValueEur: number;
    valuePublicationNumbers: string[];
    winnerPublicationNumbers: string[];
  };
  topWinners: NamedStat[];
  topBuyers: NamedStat[];
  quarters: { quarter: string; awards: number; valueEur: number | null; publicationNumbers: string[] }[];
  medianBidders: { value: number | null; publicationNumbers: string[] };
  valuePercentiles: { p25: number | null; p50: number | null; p75: number | null; publicationNumbers: string[] };
  views: IntelViewData;
};

type LotRow = {
  publicationNumber: string;
  lotId: string | null;
  buyerName: string | null;
  buyerCountry: string | null;
  publicationDate: string | null;
  winnerName: string | null;
  winnerId: string | null;
  valueRaw: string | null;
  valueClean: number | null;
  valueValid: boolean;
  valueEur: number | null;
  currency: string | null;
  nTenders: number | null;
  cpv: string | null;
  alignmentOk: boolean;
  tedUrl: string | null;
  durationMonths: number | null;
  durationRaw: string | null;
  contractStart: string | null;
  contractEnd: string | null;
  awardDate: string | null;
  isFramework: number | null;
  priceWeightPct: number | null;
  qualityWeightPct: number | null;
  procedureId: string | null;
  awardNoticeType: string | null;
  matchStatus: string | null;
  matchNotice: string | null;
  matchEstimateRaw: string | null;
  matchEstimateEur: number | null;
  tenderLowRaw: string | null;
  tenderHighRaw: string | null;
  estimatedRaw: string | null;
  titleLot: string | null;
  titleProc: string | null;
  category: string | null;
  categoryMethod: string | null;
  categoryTerms: string | null;
  categoryReason: string | null;
};

type AskResponse = { answer: string; cited_publication_numbers: string[] };

function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function defaultRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to);
  from.setFullYear(from.getFullYear() - 1);
  return { from: isoDate(from), to: isoDate(to) };
}

function money(value: number | null | undefined): string {
  if (value == null) return 'not published';
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(value);
}

function published(value: string | number | null | undefined): string {
  if (value == null || value === '') return 'not published';
  return String(value);
}

function namedStats(rows: LotRow[], field: 'winnerName' | 'buyerName', alignedOnly: boolean): NamedStat[] {
  const map = new Map<string, { count: number; value: number; hasValue: boolean; pubs: Set<string> }>();
  for (const row of rows) {
    if (alignedOnly && !row.alignmentOk) continue;
    const name = row[field];
    if (!name) continue;
    const item = map.get(name) ?? { count: 0, value: 0, hasValue: false, pubs: new Set<string>() };
    item.count += 1;
    if (row.alignmentOk && row.valueEur != null) {
      item.value += row.valueEur;
      item.hasValue = true;
    }
    item.pubs.add(row.publicationNumber);
    map.set(name, item);
  }
  return [...map.entries()]
    .sort((a, b) => b[1].count - a[1].count || b[1].value - a[1].value)
    .slice(0, 10)
    .map(([name, item]) => ({
      name,
      count: item.count,
      valueEur: item.hasValue ? item.value : null,
      publicationNumbers: [...item.pubs]
    }));
}

function quarterStats(rows: LotRow[]): Stats['quarters'] {
  const map = new Map<string, { awards: number; value: number; hasValue: boolean; pubs: Set<string> }>();
  for (const row of rows) {
    if (!row.publicationDate) continue;
    const month = Number(row.publicationDate.slice(5, 7));
    if (!month) continue;
    const quarter = `${row.publicationDate.slice(0, 4)}-Q${Math.floor((month + 2) / 3)}`;
    const item = map.get(quarter) ?? { awards: 0, value: 0, hasValue: false, pubs: new Set<string>() };
    item.awards += 1;
    if (row.alignmentOk && row.valueEur != null) {
      item.value += row.valueEur;
      item.hasValue = true;
    }
    item.pubs.add(row.publicationNumber);
    map.set(quarter, item);
  }
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([quarter, item]) => ({
      quarter,
      awards: item.awards,
      valueEur: item.hasValue ? item.value : null,
      publicationNumbers: [...item.pubs]
    }));
}

function durationLabel(months: number): string {
  if (Number.isInteger(months) && months > 0 && months % 12 === 0) {
    const years = months / 12;
    return years === 1 ? '1 year' : `${years} years`;
  }
  return `${months} months`;
}

function scopeFrom(rows: LotRow[]) {
  const benchmark = rows.filter((row) => row.alignmentOk && row.valueEur != null && row.isFramework === 0);
  const byYear = new Map<string, LotRow[]>();
  const byDuration = new Map<string, LotRow[]>();
  for (const row of benchmark) {
    const year = row.publicationDate?.slice(0, 4);
    if (year) byYear.set(year, [...(byYear.get(year) ?? []), row]);
    if (row.durationMonths != null) {
      const label = durationLabel(row.durationMonths);
      byDuration.set(label, [...(byDuration.get(label) ?? []), row]);
    }
  }
  const groups = (map: Map<string, LotRow[]>) =>
    [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([label, group]) => ({
        label,
        lots: group.length,
        notices: new Set(group.map((row) => row.publicationNumber)).size,
        ...(() => {
          const values = group.map((row) => row.valueEur!).sort((a, b) => a - b);
          return {
            p25: percentile(values, 0.25),
            p50: percentile(values, 0.5),
            p75: percentile(values, 0.75),
            reliable: values.length >= 10
          };
        })(),
        publicationNumbers: [...new Set(group.map((row) => row.publicationNumber))]
      }));
  const weighted = rows.filter((row) => row.priceWeightPct != null);
  const bucket = (list: LotRow[]) => ({
    lots: list.length,
    notices: new Set(list.map((row) => row.publicationNumber)).size,
    publicationNumbers: [...new Set(list.map((row) => row.publicationNumber))]
  });
  const under = weighted.filter((row) => row.priceWeightPct! < 30);
  const mid = weighted.filter((row) => row.priceWeightPct! >= 30 && row.priceWeightPct! <= 50);
  const over = weighted.filter((row) => row.priceWeightPct! > 50);
  const compared = rows.filter(
    (row) => row.alignmentOk && row.valueEur != null && row.matchEstimateEur != null && row.matchEstimateEur > 0
  );
  const ratios = compared.map((row) => row.valueEur! / row.matchEstimateEur!).sort((a, b) => a - b);
  return {
    benchmarks: {
      lots: benchmark.length,
      notices: new Set(benchmark.map((row) => row.publicationNumber)).size,
      byYear: groups(byYear),
      byDuration: groups(byDuration)
    },
    criteria: {
      lots: weighted.length,
      notices: new Set(weighted.map((row) => row.publicationNumber)).size,
      under30: under.length,
      under30Notices: bucket(under).notices,
      under30PublicationNumbers: bucket(under).publicationNumbers,
      from30to50: mid.length,
      from30to50Notices: bucket(mid).notices,
      from30to50PublicationNumbers: bucket(mid).publicationNumbers,
      over50: over.length,
      over50Notices: bucket(over).notices,
      over50PublicationNumbers: bucket(over).publicationNumbers,
      publicationNumbers: [...new Set(weighted.map((row) => row.publicationNumber))]
    },
    priceVsEstimate: {
      lots: compared.length,
      notices: new Set(compared.map((row) => row.publicationNumber)).size,
      p25: percentile(ratios, 0.25),
      p50: percentile(ratios, 0.5),
      p75: percentile(ratios, 0.75),
      reliable: ratios.length >= 10,
      publicationNumbers: [...new Set(compared.map((row) => row.publicationNumber))]
    }
  };
}

function lotKey(row: { publicationNumber: string; lotId: string | null }): string {
  return `${row.publicationNumber}|${row.lotId ?? ''}`;
}

function readOverrides(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const parsed = JSON.parse(window.localStorage.getItem(OVERRIDE_KEY) ?? '{}') as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && isCategoryId(entry[1]))
    );
  } catch {
    return {};
  }
}

function matchedTerms(row: LotRow): string {
  if (row.categoryMethod === 'llm') return row.categoryReason?.trim() || 'not published';
  try {
    const parsed = JSON.parse(row.categoryTerms ?? '[]') as unknown;
    if (!Array.isArray(parsed) || !parsed.length) return 'not published';
    return parsed.filter((item): item is string => typeof item === 'string').join(', ') || 'not published';
  } catch {
    return 'not published';
  }
}

function lotTitle(row: LotRow): string {
  return row.titleLot || row.titleProc || 'not published';
}

function categoryLabel(value: string): string {
  return isCategoryId(value) ? CATEGORY_LABELS[value] : CATEGORY_LABELS.unclear;
}

function percentile(sorted: number[], p: number): number | null {
  if (!sorted.length) return null;
  const rank = Math.ceil(p * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] ?? null;
}

function readHidden(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(HIDDEN_KEY) ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export default function MarketIntel() {
  const range = useMemo(() => defaultRange(), []);
  const [keywords, setKeywords] = useState('SAP, S/4HANA');
  const [cpvPrefix, setCpvPrefix] = useState('72*');
  const [countries, setCountries] = useState<string[]>(['DEU', 'AUT', 'CHE']);
  const [dateFrom, setDateFrom] = useState(range.from);
  const [dateTo, setDateTo] = useState(range.to);
  const [runId, setRunId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState<string[] | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [category, setCategory] = useState<string | null>(null);
  const [sample, setSample] = useState<LotRow[] | null>(null);
  const [question, setQuestion] = useState(SUGGESTED[0]);
  const [answer, setAnswer] = useState<AskResponse | null>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    setHidden(readHidden());
    setOverrides(readOverrides());
  }, []);

  const runMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch('/api/intel/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          keywords: keywords.split(','),
          cpvPrefix,
          countries,
          dateFrom,
          dateTo
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : JSON.stringify(data));
      return data as RunResponse;
    },
    onMutate: () => {
      setError(null);
      setAnswer(null);
      setFocus(null);
      setElapsed(0);
    },
    onSuccess: (data) => setRunId(data.id),
    onError: (err: unknown) => setError(err instanceof Error ? err.message : 'Run failed')
  });

  useEffect(() => {
    if (!runMutation.isPending) return;
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 500);
    return () => window.clearInterval(timer);
  }, [runMutation.isPending]);

  const statsQuery = useQuery({
    queryKey: ['intel-stats', runId],
    enabled: runId != null,
    queryFn: async () => {
      const response = await fetch(`/api/intel/stats?run=${runId}`);
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'Stats failed');
      return data as Stats;
    }
  });

  const rowsQuery = useQuery({
    queryKey: ['intel-rows', runId],
    enabled: runId != null,
    queryFn: async () => {
      const response = await fetch(`/api/intel/rows?run=${runId}`);
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'Rows failed');
      return data.rows as LotRow[];
    }
  });

  const askMutation = useMutation({
    mutationFn: async (text: string) => {
      const response = await fetch('/api/intel/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ run: runId, question: text, excludePublicationNumbers: hidden })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'Ask failed');
      return data as AskResponse;
    },
    onSuccess: (data) => {
      setError(null);
      setAnswer(data);
    },
    onError: (err: unknown) => setError(err instanceof Error ? err.message : 'Ask failed')
  });

  function toggleCountry(code: string) {
    setCountries((current) => (current.includes(code) ? current.filter((item) => item !== code) : [...current, code]));
  }

  function toggleHidden(publicationNumber: string) {
    setHidden((current) => {
      const next = current.includes(publicationNumber)
        ? current.filter((item) => item !== publicationNumber)
        : [...current, publicationNumber];
      window.localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
      return next;
    });
  }

  const classifyMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch('/api/intel/classify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ run: runId })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : JSON.stringify(data));
      return data as { updated: number; rejected: number; unclear: number };
    },
    onSuccess: async () => {
      setError(null);
      await Promise.all([statsQuery.refetch(), rowsQuery.refetch()]);
    },
    onError: (err: unknown) => setError(err instanceof Error ? err.message : 'Classification failed')
  });

  const stats = statsQuery.data;
  const rows = rowsQuery.data ?? [];
  function effectiveCategory(row: LotRow): string {
    return overrides[lotKey(row)] ?? row.category ?? 'unclear';
  }
  const categoryRows = rows.filter((row) => !category || effectiveCategory(row) === category);
  const allowedKeys = useMemo(
    () => (category ? new Set(categoryRows.map((row) => lotKey(row))) : null),
    [category, categoryRows]
  );
  const categoryOf = useMemo(() => {
    const map = new Map(rows.map((row) => [lotKey(row), effectiveCategory(row)]));
    return (publicationNumber: string, lotId: string | null) => map.get(`${publicationNumber}|${lotId ?? ''}`) ?? 'unclear';
  }, [rows, overrides]);
  const visible = categoryRows.filter((row) => {
    if (hidden.includes(row.publicationNumber)) return false;
    if (focus && !focus.includes(row.publicationNumber)) return false;
    return true;
  });
  const partial =
    stats != null &&
    [stats.coverage.winnerPct, stats.coverage.validValuePct, stats.coverage.biddersPct].some(
      (value) => value != null && value < 50
    );
  const displayWinners = category ? namedStats(categoryRows, 'winnerName', true) : stats?.topWinners ?? [];
  const displayBuyers = category ? namedStats(categoryRows, 'buyerName', false) : stats?.topBuyers ?? [];
  const displayQuarters = category ? quarterStats(categoryRows) : stats?.quarters ?? [];
  const scoped = category ? scopeFrom(categoryRows) : null;
  const chipCounts = useMemo(() => {
    const counts = new Map<string, number>();
    let rule = 0;
    let llm = 0;
    let unclear = 0;
    for (const row of rows) {
      const assigned = overrides[lotKey(row)] ?? row.category ?? 'unclear';
      counts.set(assigned, (counts.get(assigned) ?? 0) + 1);
      if (assigned === 'unclear') unclear += 1;
      if (row.categoryMethod === 'llm') llm += 1;
      else if (row.category && row.category !== 'unclear' && !overrides[lotKey(row)]) rule += 1;
    }
    return { counts, rule, llm, unclear };
  }, [overrides, rows]);

  return (
    <main className="page-shell">
      <section className="hero">
        <p className="eyebrow">Market intelligence</p>
        <h1>Who wins TED awards</h1>
        <p className="hero-copy">
          Award notices only. Figures come from SQL on lot rows. A lot is left out of winner and value totals when its
          arrays do not line up. <a href="/">Back to the explorer</a>
        </p>
      </section>

      <section className="panel filters-panel">
        <div className={styles.grid}>
          <label className="field">
            <span>Keywords</span>
            <input value={keywords} onChange={(event) => setKeywords(event.target.value)} />
          </label>
          <label className="field">
            <span>CPV prefix</span>
            <input value={cpvPrefix} onChange={(event) => setCpvPrefix(event.target.value)} />
          </label>
          <label className="field">
            <span>Published from</span>
            <input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
          </label>
          <label className="field">
            <span>Published to</span>
            <input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
          </label>
        </div>
        <div className="field" style={{ marginTop: 14 }}>
          <span>Buyer country</span>
          <div className={styles.checks}>
            {COUNTRIES.map(([code, label]) => (
              <label key={code}>
                <input
                  type="checkbox"
                  checked={countries.includes(code)}
                  onChange={() => toggleCountry(code)}
                />
                {label}
              </label>
            ))}
          </div>
        </div>
        <div style={{ marginTop: 16 }}>
          <button className="primary-button" type="button" disabled={runMutation.isPending} onClick={() => runMutation.mutate()}>
            {runMutation.isPending ? (
              <>
                <Loader2 className="spin" size={14} /> Running TED search… {elapsed}s
              </>
            ) : (
              'Run'
            )}
          </button>
        </div>
      </section>

      {error ? <div className="panel error-box">{error}</div> : null}
      {statsQuery.error ? <div className="panel error-box">{statsQuery.error.message}</div> : null}

      {stats ? (
        <>
          <section className="panel filters-panel">
            <h2>Coverage</h2>
            <p>
              {stats.coverage.winnerPct ?? 0}% of lots have a winner, {stats.coverage.validValuePct ?? 0}% a valid value,{' '}
              {stats.coverage.biddersPct ?? 0}% a bidder count. {stats.coverage.alignedPct ?? 0}% of lots are aligned (
              {stats.coverage.aligned} of {stats.coverage.lots}). TED reported {stats.tedTotal ?? 'no'} total; this run
              stored {stats.ingested} notices. Contract-notice link: {stats.views.match.matched} of {stats.views.match.lots}{' '}
              lots matched, {stats.views.match.noMatch} no match, {stats.views.match.ambiguous} ambiguous (
              {stats.views.match.matchedNotices} matched notices).
            </p>
            <div className={styles.barWrap}>
              <div className={styles.bar} title="Lots with a winner">
                <span style={{ width: `${stats.coverage.winnerPct ?? 0}%`, background: '#0f62fe' }} />
              </div>
              <div className={styles.bar} title="Lots with a valid value" style={{ marginTop: 6 }}>
                <span style={{ width: `${stats.coverage.validValuePct ?? 0}%`, background: '#0e9384' }} />
              </div>
              <div className={styles.bar} title="Lots with a bidder count" style={{ marginTop: 6 }}>
                <span style={{ width: `${stats.coverage.biddersPct ?? 0}%`, background: '#b54708' }} />
              </div>
            </div>
            <p className="hero-copy">{stats.valueRule}</p>
            {partial ? (
              <p className={styles.warn}>
                Figures are partial. At least one of winner, valid value, or bidder count covers under half of the lots.
              </p>
            ) : null}
          </section>

          <section className={styles.kpis}>
            <button className={`panel filters-panel ${styles.kpi}`} type="button" onClick={() => setFocus(null)}>
              <span>Notices</span>
              <strong>{stats.totals.notices}</strong>
            </button>
            <button className={`panel filters-panel ${styles.kpi}`} type="button" onClick={() => setFocus(null)}>
              <span>Lots</span>
              <strong>{stats.totals.lots}</strong>
            </button>
            <button
              className={`panel filters-panel ${styles.kpi}`}
              type="button"
              onClick={() => setFocus(stats.totals.valuePublicationNumbers)}
            >
              <span>Valid EUR total</span>
              <strong>{money(stats.totals.validValueEur)}</strong>
            </button>
            <button
              className={`panel filters-panel ${styles.kpi}`}
              type="button"
              onClick={() => setFocus(stats.medianBidders.publicationNumbers)}
            >
              <span>Median bidders</span>
              <strong>{stats.medianBidders.value == null ? '—' : stats.medianBidders.value}</strong>
            </button>
          </section>

          <section className="panel filters-panel" style={{ marginTop: 14 }}>
            <h2>What was bought</h2>
            <p className={styles.coverage}>
              Category assigned by rule for {chipCounts.rule} lots, by LLM for {chipCounts.llm}, unclear for {chipCounts.unclear}.
            </p>
            <div className={styles.checks}>
              <button className="secondary-button" type="button" onClick={() => setCategory(null)}>
                All {rows.length}
              </button>
              {CATEGORY_IDS.map((id) => (
                <button key={id} className="secondary-button" type="button" onClick={() => setCategory(id)}>
                  {CATEGORY_LABELS[id]} {chipCounts.counts.get(id) ?? 0}
                </button>
              ))}
            </div>
            <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                className="secondary-button"
                type="button"
                disabled={classifyMutation.isPending || !runId}
                onClick={() => classifyMutation.mutate()}
              >
                {classifyMutation.isPending ? 'Classifying…' : 'Classify unclear lots'}
              </button>
              <button
                className="secondary-button"
                type="button"
                onClick={() => {
                  const pool = [...categoryRows];
                  for (let index = pool.length - 1; index > 0; index -= 1) {
                    const swap = Math.floor(Math.random() * (index + 1));
                    const current = pool[index];
                    pool[index] = pool[swap];
                    pool[swap] = current;
                  }
                  setSample(pool.slice(0, 50));
                }}
              >
                Show 50 random lots
              </button>
            </div>
            {category ? <p className={styles.coverage}>Filter: {CATEGORY_LABELS[category as CategoryId] ?? category}</p> : null}
            {sample ? (
              <div className={`${styles.tableWrap} ${styles.scroll}`} style={{ marginTop: 12 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Title</th>
                      <th>Notice</th>
                      <th>Lots</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sample.map((row) => (
                      <tr key={lotKey(row)}>
                        <td>{categoryLabel(effectiveCategory(row))}</td>
                        <td>{lotTitle(row)}</td>
                        <td>
                          <button className={styles.linkish} type="button" onClick={() => setFocus([row.publicationNumber])}>
                            {row.publicationNumber}
                          </button>
                        </td>
                        <td>{published(row.lotId)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>

          <section className={styles.tables}>
            <div className="panel filters-panel">
              <h2>Top winners</h2>
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Winner</th>
                      <th>Lots</th>
                      <th>Notices</th>
                      <th>Valid EUR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayWinners.map((row) => (
                      <tr key={row.name}>
                        <td>{row.name}</td>
                        <td>
                          <button className={styles.linkish} type="button" onClick={() => setFocus(row.publicationNumbers)}>
                            {row.count}
                          </button>
                        </td>
                        <td>{row.publicationNumbers.length}</td>
                        <td>
                          <button className={styles.linkish} type="button" onClick={() => setFocus(row.publicationNumbers)}>
                            {money(row.valueEur)}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="panel filters-panel">
              <h2>Top buyers</h2>
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Buyer</th>
                      <th>Lots</th>
                      <th>Notices</th>
                      <th>Valid EUR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayBuyers.map((row) => (
                      <tr key={row.name}>
                        <td>{row.name}</td>
                        <td>
                          <button className={styles.linkish} type="button" onClick={() => setFocus(row.publicationNumbers)}>
                            {row.count}
                          </button>
                        </td>
                        <td>{row.publicationNumbers.length}</td>
                        <td>
                          <button className={styles.linkish} type="button" onClick={() => setFocus(row.publicationNumbers)}>
                            {money(row.valueEur)}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <section className="panel filters-panel" style={{ marginTop: 14 }}>
            <h2>Awards per quarter</h2>
            <div className={styles.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th>Quarter</th>
                    <th>Lots</th>
                    <th>Notices</th>
                    <th>Valid EUR</th>
                  </tr>
                </thead>
                <tbody>
                  {displayQuarters.map((row) => (
                    <tr key={row.quarter}>
                      <td>{row.quarter}</td>
                      <td>
                        <button className={styles.linkish} type="button" onClick={() => setFocus(row.publicationNumbers)}>
                          {row.awards}
                        </button>
                      </td>
                      <td>{row.publicationNumbers.length}</td>
                      <td>{money(row.valueEur)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              Value percentiles (valid EUR):{' '}
              <button className={styles.linkish} type="button" onClick={() => setFocus(stats.valuePercentiles.publicationNumbers)}>
                p25 {money(stats.valuePercentiles.p25)}
              </button>
              {' · '}
              <button className={styles.linkish} type="button" onClick={() => setFocus(stats.valuePercentiles.publicationNumbers)}>
                p50 {money(stats.valuePercentiles.p50)}
              </button>
              {' · '}
              <button className={styles.linkish} type="button" onClick={() => setFocus(stats.valuePercentiles.publicationNumbers)}>
                p75 {money(stats.valuePercentiles.p75)}
              </button>
            </p>
          </section>

          <IntelViews
            views={stats.views}
            onFocus={setFocus}
            allowedKeys={allowedKeys}
            categoryOf={categoryOf}
            scoped={scoped}
          />

          <section style={{ marginTop: 18 }}>
            <div className="results-header">
              <div>
                <h2>Lots</h2>
                <p>
                  {focus ? `${visible.length} matching the selected number` : `${visible.length} shown`}
                  {hidden.length ? ` · ${hidden.length} publication ${hidden.length === 1 ? 'number' : 'numbers'} marked not relevant` : ''}
                  {focus ? (
                    <>
                      {' '}
                      <button className={styles.linkish} type="button" onClick={() => setFocus(null)}>
                        Show all
                      </button>
                    </>
                  ) : null}
                </p>
              </div>
            </div>
            {visible.map((row) => (
              <article key={`${row.publicationNumber}-${row.lotId}`} className={`panel ${styles.row}`}>
                <div>
                  <div className="tender-card-topline">
                    <span className="badge">{row.publicationNumber}</span>
                    {row.lotId ? <span className="muted-pill">{row.lotId}</span> : null}
                    {row.alignmentOk ? null : <span className="muted-pill">not aligned</span>}
                  </div>
                  <h3 style={{ margin: '8px 0' }}>{lotTitle(row)}</h3>
                  <p className="description-preview">
                    {categoryLabel(effectiveCategory(row))} ·{' '}
                    {row.categoryMethod === 'llm' ? 'LLM' : 'rule'} · {matchedTerms(row)}
                    <br />
                    {row.alignmentOk ? published(row.winnerName) : 'not published'}
                    <br />
                    {published(row.buyerName)} · {published(row.buyerCountry)} · {published(row.publicationDate)}
                    <br />
                    Value {row.alignmentOk ? published(row.valueRaw) : 'not published'} {row.currency ?? ''}{' '}
                    {row.valueEur != null ? `(${money(row.valueEur)})` : ''}
                    {' · '}
                    Bidders {published(row.nTenders)}
                    <br />
                    Duration {row.durationMonths != null ? `${row.durationMonths} months` : published(row.durationRaw)} ·{' '}
                    {published(row.contractStart)} to {published(row.contractEnd)}
                    <br />
                    Framework {row.isFramework == null ? 'not published' : row.isFramework === 1 ? 'Yes' : 'No'} · Price weight{' '}
                    {published(row.priceWeightPct)} · Quality weight {published(row.qualityWeightPct)}
                    <br />
                    Link {published(row.matchStatus)}
                    {row.matchNotice ? ` · contract notice ${row.matchNotice}` : ''} · Estimate {published(row.matchEstimateRaw)}
                    <br />
                    CPV {published(row.cpv)}
                  </p>
                  {row.tedUrl ? (
                    <a href={row.tedUrl} target="_blank" rel="noreferrer">
                      TED notice
                    </a>
                  ) : null}
                </div>
                <div>
                  <label className="field">
                    <span>Wrong category</span>
                    <select
                      value={effectiveCategory(row)}
                      onChange={(event) => {
                        const next = event.target.value;
                        setOverrides((current) => {
                          const key = lotKey(row);
                          const updated = { ...current };
                          if (!isCategoryId(next) || next === (row.category ?? 'unclear')) delete updated[key];
                          else updated[key] = next;
                          window.localStorage.setItem(OVERRIDE_KEY, JSON.stringify(updated));
                          return updated;
                        });
                      }}
                    >
                      {CATEGORY_IDS.map((id) => (
                        <option key={id} value={id}>
                          {CATEGORY_LABELS[id]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="secondary-button" type="button" onClick={() => toggleHidden(row.publicationNumber)} style={{ marginTop: 8 }}>
                    Not relevant
                  </button>
                </div>
              </article>
            ))}
          </section>

          <section className="panel filters-panel" style={{ marginTop: 8 }}>
            <h2>Ask about this run</h2>
            <div className={styles.checks} style={{ marginBottom: 12 }}>
              {SUGGESTED.map((item) => (
                <button key={item} className="secondary-button" type="button" onClick={() => setQuestion(item)}>
                  {item}
                </button>
              ))}
            </div>
            <label className="field">
              <span>Question</span>
              <input value={question} onChange={(event) => setQuestion(event.target.value)} />
            </label>
            <div style={{ marginTop: 12 }}>
              <button
                className="primary-button"
                type="button"
                disabled={askMutation.isPending || !question.trim()}
                onClick={() => askMutation.mutate(question)}
              >
                {askMutation.isPending ? 'Asking…' : 'Ask'}
              </button>
            </div>
            {answer ? (
              <div style={{ marginTop: 16 }}>
                <p>{answer.answer}</p>
                <p>
                  Cited:{' '}
                  {answer.cited_publication_numbers.length
                    ? answer.cited_publication_numbers.map((id) => (
                        <button key={id} className={styles.linkish} type="button" onClick={() => setFocus([id])}>
                          {id}{' '}
                        </button>
                      ))
                    : 'none'}
                </p>
              </div>
            ) : null}
          </section>
        </>
      ) : null}
    </main>
  );
}
