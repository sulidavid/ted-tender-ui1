import { TED_SEARCH_URL } from '@/lib/intel/fields';
import { getDb } from '@/lib/intel/db';
import { assessValue } from '@/lib/intel/values';
import { TedSearchError } from '@/lib/intel/ted-awards';

type Notice = Record<string, unknown>;

const FIELDS = [
  'publication-number',
  'publication-date',
  'buyer-name',
  'buyer-country',
  'identifier-lot',
  'title-lot',
  'title-proc',
  'main-classification-lot',
  'classification-cpv',
  'winner-name',
  'result-value-lot',
  'result-value-cur-lot',
  'winner-decision-date',
  'links'
];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function preferred(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  for (const lang of ['deu', 'DEU', 'eng', 'ENG', 'fra', 'FRA']) {
    if (record[lang] != null) return record[lang];
  }
  return Object.values(record).find((item) => item != null) ?? null;
}

function strings(value: unknown): string[] | null {
  const inner = preferred(value);
  if (typeof inner === 'string' && inner.trim()) return [inner.trim()];
  if (Array.isArray(inner) && inner.every((item) => typeof item === 'string')) {
    return inner.map((item) => item.trim());
  }
  return null;
}

function perLot(list: string[] | null, count: number): string[] | null {
  if (!list || !list.length) return null;
  if (list.length === 1) return Array(count).fill(list[0]);
  if (list.length === count) return list;
  return null;
}

function namesOf(value: unknown): string[] {
  const list = strings(value) ?? [];
  return [...new Set(list.filter(Boolean))];
}

function dateOnly(value: string | null): string | null {
  if (!value) return null;
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function tedUrl(notice: Notice): string | null {
  const links = notice.links as { html?: Record<string, string> } | undefined;
  const html = links?.html;
  if (!html) return null;
  return html.ENG || html.DEU || Object.values(html)[0] || null;
}

function divisionOf(cpv: string | null): string | null {
  const digits = cpv?.replace(/\D/g, '') ?? '';
  return digits.length >= 2 ? digits.slice(0, 2) : null;
}

export function monthWindow(month: string, today = '2026-12-16'): { from: string; to: string } {
  const [year, mon] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const end = `${year}-${String(mon).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
  const to = end < today ? end : today;
  return {
    from: `${year}${String(mon).padStart(2, '0')}01`,
    to: to.replaceAll('-', '')
  };
}

async function postPage(query: string, token: string | null): Promise<{ notices: Notice[]; total: number | null; token: string | null }> {
  const body: Record<string, unknown> = {
    query,
    fields: FIELDS,
    limit: 250,
    scope: 'ALL',
    paginationMode: 'ITERATION',
    checkQuerySyntax: false,
    onlyLatestVersions: true
  };
  if (token) body.iterationNextToken = token;
  let last: TedSearchError | null = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (attempt > 0) await sleep(1500 * attempt);
    const response = await fetch(TED_SEARCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store'
    });
    const text = await response.text();
    if (response.ok) {
      const data = JSON.parse(text) as { notices?: Notice[]; totalNoticeCount?: number | null; iterationNextToken?: string | null };
      return {
        notices: Array.isArray(data.notices) ? data.notices : [],
        total: typeof data.totalNoticeCount === 'number' ? data.totalNoticeCount : null,
        token: typeof data.iterationNextToken === 'string' ? data.iterationNextToken : null
      };
    }
    const error = new TedSearchError(response.status, text);
    if (response.status === 429 || response.status >= 500) {
      last = error;
      continue;
    }
    throw error;
  }
  throw last ?? new TedSearchError(0, 'TED request failed');
}

export function storeNotice(month: string, notice: Notice): void {
  const publication = typeof notice['publication-number'] === 'string' ? notice['publication-number'] : '';
  if (!publication) return;
  const lotIds = strings(notice['identifier-lot']);
  const count = lotIds?.length || 1;
  const ids = lotIds?.length ? lotIds : [''];
  const titles = perLot(strings(notice['title-lot']), count);
  const titleProc = strings(notice['title-proc'])?.[0] ?? null;
  const cpv = perLot(strings(notice['main-classification-lot']) ?? strings(notice['classification-cpv']), count);
  const values = strings(notice['result-value-lot']);
  const valueAt = values && values.length === count ? values : null;
  const currencies = strings(notice['result-value-cur-lot']);
  const currencyAt =
    currencies && currencies.length === 1 ? Array(count).fill(currencies[0]) : currencies && currencies.length === count ? currencies : null;
  const dates = strings(notice['winner-decision-date']);
  const dateAt = dates && dates.length === count ? dates : null;
  const buyers = perLot(strings(notice['buyer-name']), count);
  const countries = perLot(strings(notice['buyer-country']), count);
  const winnerList = namesOf(notice['winner-name']);
  const lotWinners = strings(notice['winner-name']);
  const winnerAt = lotWinners && lotWinners.length === count ? lotWinners : null;
  const db = getDb();
  db.prepare(
    `INSERT INTO year_notices (publication_number, publication_date, buyer_name, buyer_country, ted_url, winners, shared, month)
     VALUES (@publication_number, @publication_date, @buyer_name, @buyer_country, @ted_url, @winners, @shared, @month)
     ON CONFLICT(publication_number) DO UPDATE SET
       publication_date = excluded.publication_date,
       buyer_name = excluded.buyer_name,
       buyer_country = excluded.buyer_country,
       ted_url = excluded.ted_url,
       winners = excluded.winners,
       shared = excluded.shared,
       month = excluded.month`
  ).run({
    publication_number: publication,
    publication_date: dateOnly(typeof notice['publication-date'] === 'string' ? notice['publication-date'] : null),
    buyer_name: buyers?.[0] ?? null,
    buyer_country: countries?.[0] ?? null,
    ted_url: tedUrl(notice),
    winners: JSON.stringify(winnerList),
    shared: winnerList.length > 1 ? 1 : 0,
    month
  });
  const insertLot = db.prepare(
    `INSERT INTO year_lots (publication_number, lot_id, title, cpv, division, value_raw, value_eur, currency, value_valid, award_date, lot_winner, buyer_name, buyer_country)
     VALUES (@publication_number, @lot_id, @title, @cpv, @division, @value_raw, @value_eur, @currency, @value_valid, @award_date, @lot_winner, @buyer_name, @buyer_country)
     ON CONFLICT(publication_number, lot_id) DO UPDATE SET
       title = excluded.title, cpv = excluded.cpv, division = excluded.division,
       value_raw = excluded.value_raw, value_eur = excluded.value_eur, currency = excluded.currency,
       value_valid = excluded.value_valid, award_date = excluded.award_date, lot_winner = excluded.lot_winner,
       buyer_name = excluded.buyer_name, buyer_country = excluded.buyer_country`
  );
  for (let index = 0; index < ids.length; index += 1) {
    const assessed = assessValue(valueAt?.[index] ?? null);
    const currency = currencyAt?.[index]?.toUpperCase() ?? null;
    const code = cpv?.[index] ?? null;
    insertLot.run({
      publication_number: publication,
      lot_id: ids[index] || '',
      title: titles?.[index] || titleProc,
      cpv: code,
      division: divisionOf(code),
      value_raw: assessed.raw,
      value_eur: assessed.valid && currency === 'EUR' ? assessed.clean : null,
      currency,
      value_valid: assessed.valid ? 1 : 0,
      award_date: dateOnly(dateAt?.[index] ?? null),
      lot_winner: winnerAt?.[index] || null,
      buyer_name: buyers?.[index] ?? null,
      buyer_country: countries?.[index] ?? null
    });
  }
}

export async function loadMonth(month: string): Promise<{ total: number | null; ingested: number }> {
  const db = getDb();
  const window = monthWindow(month);
  const query = `notice-type IN (can-standard can-social can-desg can-tran) AND publication-date >= ${window.from} AND publication-date <= ${window.to}`;
  db.prepare(`INSERT INTO year_months (month, total, ingested, status, error) VALUES (?, NULL, 0, 'loading', NULL)
    ON CONFLICT(month) DO UPDATE SET status = 'loading', error = NULL`).run(month);
  db.prepare(`DELETE FROM year_lots WHERE publication_number IN (SELECT publication_number FROM year_notices WHERE month = ?)`).run(month);
  db.prepare(`DELETE FROM year_notices WHERE month = ?`).run(month);

  let token: string | null = null;
  let total: number | null = null;
  let ingested = 0;
  const seen = new Set<string>();
  try {
    for (;;) {
      if (token) await sleep(350);
      const page = await postPage(query, token);
      if (total == null) total = page.total;
      if (!page.notices.length) break;
      const write = db.transaction((notices: Notice[]) => {
        for (const notice of notices) storeNotice(month, notice);
      });
      write(page.notices);
      ingested += page.notices.length;
      db.prepare(`UPDATE year_months SET total = ?, ingested = ? WHERE month = ?`).run(total, ingested, month);
      if (!page.token || seen.has(page.token)) break;
      seen.add(page.token);
      token = page.token;
    }
    db.prepare(`UPDATE year_months SET status = 'done', total = ?, ingested = ? WHERE month = ?`).run(total, ingested, month);
    return { total, ingested };
  } catch (error) {
    const message = error instanceof TedSearchError ? error.body : error instanceof Error ? error.message : 'Unknown error';
    db.prepare(`UPDATE year_months SET status = 'error', error = ? WHERE month = ?`).run(message.slice(0, 2000), month);
    throw error;
  }
}
