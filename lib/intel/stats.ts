import { getDb } from '@/lib/intel/db';
import { viewsForRun } from '@/lib/intel/views';

function splitPubs(value: unknown): string[] {
  if (typeof value !== 'string' || !value) return [];
  return [...new Set(value.split(',').filter((item) => item.length > 0))];
}

function pct(part: number, whole: number): number | null {
  if (!whole) return null;
  return Math.round((part / whole) * 1000) / 10;
}

export function statsForRun(runId: number) {
  const db = getDb();
  const run = db.prepare(`SELECT id, total, ingested, params_json, created_at FROM runs WHERE id = ?`).get(runId) as
    | { id: number; total: number | null; ingested: number; params_json: string; created_at: string }
    | undefined;
  if (!run) return null;

  const coverageRow = db
    .prepare(
      `SELECT
        COUNT(*) AS lots,
        SUM(CASE WHEN winner_name IS NOT NULL AND winner_name != '' THEN 1 ELSE 0 END) AS with_winner,
        SUM(CASE WHEN value_valid = 1 THEN 1 ELSE 0 END) AS with_valid_value,
        SUM(CASE WHEN value_eur IS NOT NULL THEN 1 ELSE 0 END) AS with_eur,
        SUM(CASE WHEN n_tenders IS NOT NULL THEN 1 ELSE 0 END) AS with_bidders,
        SUM(CASE WHEN alignment_ok = 1 THEN 1 ELSE 0 END) AS aligned,
        COUNT(DISTINCT publication_number) AS notices
      FROM lots WHERE run_id = ?`
    )
    .get(runId) as {
    lots: number;
    with_winner: number | null;
    with_valid_value: number | null;
    with_eur: number | null;
    with_bidders: number | null;
    aligned: number | null;
    notices: number;
  };

  const lots = coverageRow.lots;
  const withWinner = coverageRow.with_winner ?? 0;
  const withValidValue = coverageRow.with_valid_value ?? 0;
  const withEur = coverageRow.with_eur ?? 0;
  const withBidders = coverageRow.with_bidders ?? 0;
  const aligned = coverageRow.aligned ?? 0;

  const totalRow = db
    .prepare(
      `SELECT
        COALESCE(SUM(value_eur), 0) AS value_eur,
        GROUP_CONCAT(DISTINCT CASE WHEN value_eur IS NOT NULL THEN publication_number END) AS value_pubs
      FROM lots WHERE run_id = ? AND alignment_ok = 1`
    )
    .get(runId) as { value_eur: number; value_pubs: string | null };

  const winnerPubs = db
    .prepare(
      `SELECT GROUP_CONCAT(DISTINCT publication_number) AS pubs
       FROM lots WHERE run_id = ? AND alignment_ok = 1 AND winner_name IS NOT NULL AND winner_name != ''`
    )
    .get(runId) as { pubs: string | null };

  const topWinners = (
    db
      .prepare(
        `SELECT winner_name AS name,
            COUNT(*) AS count,
            SUM(value_eur) AS value_eur,
            GROUP_CONCAT(DISTINCT publication_number) AS pubs
         FROM lots
         WHERE run_id = ? AND alignment_ok = 1 AND winner_name IS NOT NULL AND winner_name != ''
         GROUP BY winner_name
         ORDER BY count DESC, value_eur DESC
         LIMIT 10`
      )
      .all(runId) as { name: string; count: number; value_eur: number | null; pubs: string | null }[]
  ).map((row) => ({
    name: row.name,
    count: row.count,
    valueEur: row.value_eur,
    publicationNumbers: splitPubs(row.pubs)
  }));

  const topBuyers = (
    db
      .prepare(
        `SELECT buyer_name AS name,
            COUNT(*) AS count,
            SUM(CASE WHEN alignment_ok = 1 THEN value_eur END) AS value_eur,
            GROUP_CONCAT(DISTINCT publication_number) AS pubs
         FROM lots
         WHERE run_id = ? AND buyer_name IS NOT NULL AND buyer_name != ''
         GROUP BY buyer_name
         ORDER BY count DESC, value_eur DESC
         LIMIT 10`
      )
      .all(runId) as { name: string; count: number; value_eur: number | null; pubs: string | null }[]
  ).map((row) => ({
    name: row.name,
    count: row.count,
    valueEur: row.value_eur,
    publicationNumbers: splitPubs(row.pubs)
  }));

  const quarters = (
    db
      .prepare(
        `SELECT
          substr(publication_date, 1, 4) || '-Q' || ((CAST(substr(publication_date, 6, 2) AS INTEGER) + 2) / 3) AS quarter,
          COUNT(*) AS awards,
          SUM(CASE WHEN alignment_ok = 1 THEN value_eur END) AS value_eur,
          GROUP_CONCAT(DISTINCT publication_number) AS pubs
        FROM lots
        WHERE run_id = ? AND publication_date IS NOT NULL
        GROUP BY quarter
        ORDER BY quarter`
      )
      .all(runId) as { quarter: string; awards: number; value_eur: number | null; pubs: string | null }[]
  ).map((row) => ({
    quarter: row.quarter,
    awards: row.awards,
    valueEur: row.value_eur,
    publicationNumbers: splitPubs(row.pubs)
  }));

  const medianRow = db
    .prepare(
      `WITH v AS (
        SELECT n_tenders AS x,
               ROW_NUMBER() OVER (ORDER BY n_tenders) AS rn,
               COUNT(*) OVER () AS n
        FROM lots
        WHERE run_id = ? AND n_tenders IS NOT NULL
      )
      SELECT AVG(x) AS median FROM v WHERE rn IN ((n + 1) / 2, (n + 2) / 2)`
    )
    .get(runId) as { median: number | null };

  const bidderPubs = db
    .prepare(
      `SELECT GROUP_CONCAT(DISTINCT publication_number) AS pubs
       FROM lots WHERE run_id = ? AND n_tenders IS NOT NULL`
    )
    .get(runId) as { pubs: string | null };

  function percentile(p: number): number | null {
    const row = db
      .prepare(
        `WITH v AS (
          SELECT value_eur AS x,
                 ROW_NUMBER() OVER (ORDER BY value_eur) AS rn,
                 COUNT(*) OVER () AS n
          FROM lots
          WHERE run_id = ? AND value_eur IS NOT NULL
        )
        SELECT x FROM v WHERE rn = CAST(ceil(? * n) AS INTEGER) LIMIT 1`
      )
      .get(runId, p) as { x: number } | undefined;
    return row?.x ?? null;
  }

  const valuePubs = db
    .prepare(
      `SELECT GROUP_CONCAT(DISTINCT publication_number) AS pubs
       FROM lots WHERE run_id = ? AND value_eur IS NOT NULL`
    )
    .get(runId) as { pubs: string | null };

  return {
    runId: run.id,
    createdAt: run.created_at,
    tedTotal: run.total,
    ingested: run.ingested,
    valueRule:
      'EUR totals use result-value-lot when it matches the lot ids, otherwise tender-value when each lot id appears once. result-value-notice is not added on top.',
    coverage: {
      lots,
      notices: coverageRow.notices,
      withWinner,
      withValidValue,
      withEurValue: withEur,
      withBidders,
      aligned,
      winnerPct: pct(withWinner, lots),
      validValuePct: pct(withValidValue, lots),
      biddersPct: pct(withBidders, lots),
      alignedPct: pct(aligned, lots)
    },
    totals: {
      notices: coverageRow.notices,
      lots,
      validValueEur: totalRow.value_eur ?? 0,
      valuePublicationNumbers: splitPubs(totalRow.value_pubs),
      winnerPublicationNumbers: splitPubs(winnerPubs.pubs)
    },
    topWinners,
    topBuyers,
    quarters,
    medianBidders: {
      value: medianRow.median,
      publicationNumbers: splitPubs(bidderPubs.pubs)
    },
    valuePercentiles: {
      p25: percentile(0.25),
      p50: percentile(0.5),
      p75: percentile(0.75),
      publicationNumbers: splitPubs(valuePubs.pubs)
    },
    views: viewsForRun(runId)
  };
}

export type IntelStats = NonNullable<ReturnType<typeof statsForRun>>;

export function rowsForRun(runId: number) {
  const db = getDb();
  const exists = db.prepare(`SELECT 1 AS ok FROM runs WHERE id = ?`).get(runId);
  if (!exists) return null;
  return db
    .prepare(
      `SELECT publication_number, lot_id, buyer_name, buyer_country, publication_date,
              winner_name, winner_id, value_raw, value_clean, value_valid, value_eur,
              currency, n_tenders, cpv, alignment_ok, ted_url,
              duration_months, duration_raw, contract_start, contract_end, award_date,
              is_framework, price_weight_pct, quality_weight_pct, procedure_id, award_notice_type,
              match_status, match_notice, match_estimate_raw, match_estimate_eur,
              tender_low_raw, tender_high_raw, estimated_raw,
              title_lot, title_proc, description_lot, description_proc,
              category, category_method, category_terms, category_reason
       FROM lots WHERE run_id = ? ORDER BY publication_date DESC, publication_number, lot_id`
    )
    .all(runId);
}
