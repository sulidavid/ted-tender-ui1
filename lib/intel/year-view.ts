import { getDb } from '@/lib/intel/db';

export type YearFilters = {
  division: string;
  country: string;
  winner: string;
  buyer: string;
  shared: '' | '0' | '1';
};

function where(filters: YearFilters): { sql: string; params: string[] } {
  const clauses = ['1 = 1'];
  const params: string[] = [];
  if (filters.division) {
    clauses.push('l.division = ?');
    params.push(filters.division);
  }
  if (filters.country) {
    clauses.push('l.buyer_country = ?');
    params.push(filters.country);
  }
  if (filters.buyer) {
    clauses.push('l.buyer_name LIKE ?');
    params.push(`%${filters.buyer}%`);
  }
  if (filters.shared === '0' || filters.shared === '1') {
    clauses.push('n.shared = ?');
    params.push(filters.shared);
  }
  if (filters.winner) {
    clauses.push(`EXISTS (SELECT 1 FROM json_each(n.winners) w WHERE w.value = ?)`);
    params.push(filters.winner);
  }
  return { sql: clauses.join(' AND '), params };
}

export function yearPicture(filters: YearFilters) {
  const db = getDb();
  const filter = where(filters);
  const months = db.prepare(`SELECT month, total, ingested, status, error FROM year_months ORDER BY month`).all();
  const coverage = db
    .prepare(
      `SELECT COUNT(DISTINCT n.publication_number) AS notices,
              COUNT(l.publication_number) AS lots,
              SUM(CASE WHEN n.winners != '[]' THEN 1 ELSE 0 END) AS lots_on_named,
              COUNT(DISTINCT CASE WHEN n.winners != '[]' THEN n.publication_number END) AS named_notices,
              SUM(CASE WHEN l.value_eur IS NOT NULL THEN 1 ELSE 0 END) AS valued_lots,
              SUM(l.value_eur) AS eur
       FROM year_lots l JOIN year_notices n ON n.publication_number = l.publication_number
       WHERE ${filter.sql}`
    )
    .get(...filter.params) as Record<string, number | null>;

  const industries = db
    .prepare(
      `SELECT l.division AS division,
              COUNT(DISTINCT n.publication_number) AS notices,
              COUNT(*) AS lots,
              SUM(CASE WHEN l.value_eur IS NOT NULL THEN 1 ELSE 0 END) AS valued,
              SUM(l.value_eur) AS eur
       FROM year_lots l JOIN year_notices n ON n.publication_number = l.publication_number
       WHERE ${filter.sql}
       GROUP BY l.division
       ORDER BY notices DESC`
    )
    .all(...filter.params);

  const winners = db
    .prepare(
      `SELECT w.value AS name,
              COUNT(DISTINCT n.publication_number) AS wins,
              COUNT(DISTINCT CASE WHEN n.shared = 1 THEN n.publication_number END) AS shared
       FROM year_notices n
       JOIN year_lots l ON l.publication_number = n.publication_number
       JOIN json_each(n.winners) w
       WHERE ${filter.sql} AND n.winners != '[]'
       GROUP BY w.value
       ORDER BY wins DESC
       LIMIT 25`
    )
    .all(...filter.params);

  const buyers = db
    .prepare(
      `SELECT l.buyer_name AS name,
              COUNT(DISTINCT n.publication_number) AS tenders,
              COUNT(*) AS lots
       FROM year_lots l JOIN year_notices n ON n.publication_number = l.publication_number
       WHERE ${filter.sql} AND l.buyer_name IS NOT NULL AND l.buyer_name != ''
       GROUP BY l.buyer_name
       ORDER BY tenders DESC
       LIMIT 25`
    )
    .all(...filter.params);

  const divisionOptions = db
    .prepare(
      `SELECT l.division AS division, COUNT(DISTINCT n.publication_number) AS notices
       FROM year_lots l JOIN year_notices n ON n.publication_number = l.publication_number
       WHERE ${where({ ...filters, division: '' }).sql} AND l.division IS NOT NULL
       GROUP BY l.division ORDER BY notices DESC`
    )
    .all(...where({ ...filters, division: '' }).params);

  const countries = db
    .prepare(
      `SELECT buyer_country AS code, COUNT(DISTINCT publication_number) AS notices
       FROM year_lots WHERE buyer_country IS NOT NULL AND buyer_country != ''
       GROUP BY buyer_country ORDER BY notices DESC LIMIT 40`
    )
    .all();

  const detail = filters.winner
    ? db
        .prepare(
          `SELECT n.publication_number AS publicationNumber, n.publication_date AS publicationDate,
                  n.buyer_name AS buyerName, n.ted_url AS tedUrl, n.shared AS shared, n.winners AS winners,
                  l.lot_id AS lotId, l.title AS title, l.division AS division, l.cpv AS cpv,
                  l.value_eur AS valueEur, l.value_valid AS valueValid, l.lot_winner AS lotWinner
           FROM year_notices n JOIN year_lots l ON l.publication_number = n.publication_number
           WHERE ${filter.sql}
           ORDER BY n.publication_date DESC
           LIMIT 80`
        )
        .all(...filter.params)
    : [];

  return { months, coverage, industries, divisionOptions, winners, buyers, countries, detail };
}
