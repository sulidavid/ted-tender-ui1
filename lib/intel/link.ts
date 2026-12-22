import { getDb } from '@/lib/intel/db';
import type { NoticeJson } from '@/lib/intel/normalize';
import { TedSearchError } from '@/lib/intel/ted-awards';
import { TED_SEARCH_URL } from '@/lib/intel/fields';
import { assessValue } from '@/lib/intel/values';

const CN_FIELDS = [
  'publication-number',
  'notice-type',
  'procedure-identifier',
  'identifier-lot',
  'estimated-value-lot',
  'estimated-value-cur-lot',
  'estimated-value-proc',
  'estimated-value-cur-proc'
];

const PROCEDURE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Estimate = {
  raw: string | null;
  clean: number | null;
  valid: number;
  eur: number | null;
  currency: string | null;
};

type Candidate = {
  publicationNumber: string;
  estimate: Estimate;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function strings(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return null;
  return value.map((item) => item.trim());
}

function scalar(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function estimateFrom(raw: string | null, currency: string | null): Estimate {
  if (!raw) return { raw: null, clean: null, valid: 0, eur: null, currency: null };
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

function emptyEstimate(): Estimate {
  return { raw: null, clean: null, valid: 0, eur: null, currency: null };
}

/**
 * Estimated value for one lot on a contract notice.
 * A procedure-level estimate is used only when that notice has this single lot.
 */
function estimateForLot(notice: NoticeJson, lotId: string): Estimate {
  const lots = strings(notice['identifier-lot']);
  if (!lots) return emptyEstimate();
  const hits = lots.filter((id) => id === lotId);
  if (hits.length !== 1) return emptyEstimate();
  const index = lots.indexOf(lotId);
  const lotValues = strings(notice['estimated-value-lot']);
  if (lotValues && lotValues.length === lots.length) {
    const currencies = strings(notice['estimated-value-cur-lot']);
    const currency =
      currencies?.length === 1 ? currencies[0] : currencies?.length === lots.length ? currencies[index] : null;
    return estimateFrom(lotValues[index], currency);
  }
  if (lots.length === 1) {
    return estimateFrom(scalar(notice['estimated-value-proc']), scalar(notice['estimated-value-cur-proc']));
  }
  return emptyEstimate();
}

async function fetchContractNotices(procedureIds: string[]): Promise<NoticeJson[]> {
  const query = `notice-type IN (cn-standard cn-social) AND procedure-identifier IN (${procedureIds.join(' ')})`;
  const notices: NoticeJson[] = [];
  const seenTokens = new Set<string>();
  let token: string | null = null;

  for (;;) {
    if (token) await sleep(1000);
    const body: Record<string, unknown> = {
      query,
      fields: CN_FIELDS,
      limit: 100,
      scope: 'ALL',
      paginationMode: 'ITERATION',
      checkQuerySyntax: false,
      onlyLatestVersions: true
    };
    if (token) body.iterationNextToken = token;

    let lastError: TedSearchError | null = null;
    let page: { notices: NoticeJson[]; token: string | null } | null = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt > 0) await sleep(1000 * 2 ** (attempt - 1));
      const response = await fetch(TED_SEARCH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store'
      });
      const text = await response.text();
      if (response.ok) {
        const data = JSON.parse(text) as {
          notices?: NoticeJson[];
          iterationNextToken?: string | null;
        };
        page = {
          notices: Array.isArray(data.notices) ? data.notices : [],
          token: typeof data.iterationNextToken === 'string' ? data.iterationNextToken : null
        };
        break;
      }
      const error = new TedSearchError(response.status, text);
      if (response.status === 429 || response.status >= 500) {
        lastError = error;
        continue;
      }
      throw error;
    }
    if (!page) throw lastError ?? new TedSearchError(0, 'TED request failed');
    if (!page.notices.length) break;
    notices.push(...page.notices);
    if (!page.token || seenTokens.has(page.token)) break;
    seenTokens.add(page.token);
    token = page.token;
  }
  return notices;
}

function candidatesFor(notices: NoticeJson[], lotId: string | null): Candidate[] {
  if (!lotId) return [];
  const found: Candidate[] = [];
  const seen = new Set<string>();
  for (const notice of notices) {
    const publicationNumber = scalar(notice['publication-number']);
    const lots = strings(notice['identifier-lot']);
    if (!publicationNumber || !lots || !lots.includes(lotId) || seen.has(publicationNumber)) continue;
    seen.add(publicationNumber);
    found.push({ publicationNumber, estimate: estimateForLot(notice, lotId) });
  }
  return found;
}

export async function linkContractNotices(runId: number): Promise<void> {
  const db = getDb();
  const lots = db
    .prepare(`SELECT id, procedure_id, lot_id FROM lots WHERE run_id = ?`)
    .all(runId) as { id: number; procedure_id: string | null; lot_id: string | null }[];

  const procedureIds = [...new Set(lots.map((lot) => lot.procedure_id).filter((id): id is string => !!id && PROCEDURE_ID.test(id)))];
  const byProcedure = new Map<string, NoticeJson[]>();

  for (let offset = 0; offset < procedureIds.length; offset += 20) {
    if (offset > 0) await sleep(1000);
    const chunk = procedureIds.slice(offset, offset + 20);
    const notices = await fetchContractNotices(chunk);
    for (const notice of notices) {
      const procedureId = scalar(notice['procedure-identifier']);
      if (!procedureId || !chunk.includes(procedureId)) continue;
      const list = byProcedure.get(procedureId) ?? [];
      list.push(notice);
      byProcedure.set(procedureId, list);
    }
  }

  const update = db.prepare(
    `UPDATE lots SET
      match_status = @match_status,
      match_notice = @match_notice,
      match_estimate_raw = @match_estimate_raw,
      match_estimate_clean = @match_estimate_clean,
      match_estimate_valid = @match_estimate_valid,
      match_estimate_eur = @match_estimate_eur,
      match_estimate_currency = @match_estimate_currency
    WHERE id = @id`
  );

  const write = db.transaction(() => {
    for (const lot of lots) {
      const notices =
        lot.procedure_id && PROCEDURE_ID.test(lot.procedure_id) ? byProcedure.get(lot.procedure_id) ?? [] : [];
      const candidates = candidatesFor(notices, lot.lot_id);
      if (candidates.length === 1) {
        const estimate = candidates[0].estimate;
        update.run({
          id: lot.id,
          match_status: 'matched',
          match_notice: candidates[0].publicationNumber,
          match_estimate_raw: estimate.raw,
          match_estimate_clean: estimate.clean,
          match_estimate_valid: estimate.valid,
          match_estimate_eur: estimate.eur,
          match_estimate_currency: estimate.currency
        });
        continue;
      }
      update.run({
        id: lot.id,
        match_status: candidates.length > 1 ? 'ambiguous' : 'no match',
        match_notice: null,
        match_estimate_raw: null,
        match_estimate_clean: null,
        match_estimate_valid: 0,
        match_estimate_eur: null,
        match_estimate_currency: null
      });
    }
  });
  write();
}
