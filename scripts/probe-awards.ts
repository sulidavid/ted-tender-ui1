/**
 * One-shot probe of TED award-notice search fields.
 * Prints the raw error body when TED rejects a field, then retries
 * without only the field names that appear in that body.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const TED_URL = 'https://api.ted.europa.eu/v3/notices/search';

const INITIAL_FIELDS = [
  'publication-number',
  'notice-type',
  'publication-date',
  'buyer-name',
  'buyer-country',
  'classification-cpv',
  'winner-name',
  'winner-identifier',
  'winner-country',
  'winner-selection-status',
  'winner-decision-date',
  'tender-value',
  'tender-value-cur',
  'result-value-lot',
  'result-value-lot-cur',
  'result-value-notice',
  'received-submissions-type-val',
  'received-submissions-type-code',
  'result-lot-identifier',
  'tender-lot-identifier',
  'identifier-lot',
  'links'
] as const;

function yyyymmdd(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

function todayMinus30(): string {
  const date = new Date();
  date.setDate(date.getDate() - 30);
  return yyyymmdd(date);
}

function buildQuery(): string {
  return [
    'notice-type IN (can-standard can-social can-desg can-tran)',
    'FT = ("SAP" OR "S/4HANA")',
    'classification-cpv = 72*',
    'buyer-country = DEU',
    `publication-date >= ${todayMinus30()}`
  ].join(' AND ');
}

function rejectedFieldNames(body: string, fields: readonly string[]): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return [];
  }
  const error = parsed && typeof parsed === 'object' ? (parsed as { error?: unknown }).error : undefined;
  const requested = new Set(fields);
  const named: string[] = [];
  const collect = (value: unknown) => {
    if (typeof value === 'string' && requested.has(value)) named.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
  };
  if (error && typeof error === 'object') {
    const record = error as { unsupportedValue?: unknown; unsupportedValues?: unknown };
    collect(record.unsupportedValue);
    collect(record.unsupportedValues);
  }
  return [...new Set(named)];
}

function arrayLength(value: unknown): string {
  if (value == null) return 'absent';
  if (Array.isArray(value)) return String(value.length);
  return `not-array:${typeof value}`;
}

function hasContent(value: unknown): boolean {
  if (value == null) return false;
  if (Array.isArray(value)) return value.some((item) => hasContent(item));
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return true;
  if (typeof value === 'boolean') return true;
  if (typeof value === 'object') return Object.values(value as Record<string, unknown>).some((item) => hasContent(item));
  return false;
}

async function post(fields: string[], checkQuerySyntax: boolean): Promise<Response> {
  return fetch(TED_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({
      query: buildQuery(),
      fields,
      limit: 20,
      paginationMode: 'ITERATION',
      checkQuerySyntax
    })
  });
}

async function main(): Promise<void> {
  const query = buildQuery();
  console.log('QUERY', query);

  let fields = [...INITIAL_FIELDS];
  const dropped: { field: string; status: number; body: string }[] = [];
  let response: Response | null = null;
  let rawText = '';

  for (let attempt = 0; attempt <= INITIAL_FIELDS.length; attempt += 1) {
    const checkQuerySyntax = true;
    console.log(`\nATTEMPT ${attempt + 1} checkQuerySyntax=${checkQuerySyntax} fields=${fields.length}`);
    response = await post(fields, checkQuerySyntax);
    rawText = await response.text();
    if (response.ok) break;

    console.log('STATUS', response.status);
    console.log('ERROR_BODY');
    console.log(rawText);

    const named = rejectedFieldNames(rawText, fields);
    if (named.length === 0) {
      console.log('STOP error JSON has no unsupportedValue naming a requested field. Not removing fields.');
      process.exitCode = 1;
      return;
    }
    console.log('UNSUPPORTED_VALUE', named.join(', '));
    for (const field of named) {
      dropped.push({ field, status: response.status, body: rawText });
    }
    const drop = new Set(named);
    const next = fields.filter((field) => !drop.has(field));
    if (next.length === fields.length) {
      console.log('STOP field list did not change.');
      process.exitCode = 1;
      return;
    }
    fields = next;
  }

  if (!response || !response.ok) {
    console.log('STOP request still failing after removing named fields.');
    process.exitCode = 1;
    return;
  }

  let data = JSON.parse(rawText) as {
    notices?: Record<string, unknown>[];
    totalNoticeCount?: number;
    iterationNextToken?: string | null;
    timedOut?: boolean;
  };
  if ((data.notices?.length ?? 0) === 0 && data.iterationNextToken) {
    console.log('DRY_CALL_EMPTY token present; following it with checkQuerySyntax=false');
    const follow = await fetch(TED_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query,
        fields,
        limit: 20,
        paginationMode: 'ITERATION',
        iterationNextToken: data.iterationNextToken,
        checkQuerySyntax: false
      })
    });
    rawText = await follow.text();
    console.log('FOLLOW_STATUS', follow.status);
    if (!follow.ok) {
      console.log(rawText);
      process.exitCode = 1;
      return;
    }
  }

  data = JSON.parse(rawText) as {
    notices?: Record<string, unknown>[];
    totalNoticeCount?: number;
    iterationNextToken?: string | null;
    timedOut?: boolean;
  };

  const date = yyyymmdd(new Date());
  const dir = join(process.cwd(), 'data', 'probe');
  mkdirSync(dir, { recursive: true });
  const outPath = join(dir, `raw-${date}.json`);
  writeFileSync(outPath, JSON.stringify(data, null, 2));

  const notices = Array.isArray(data.notices) ? data.notices : [];
  console.log('\nWROTE', outPath);
  console.log('WORKING_FIELDS', fields.join(', '));
  console.log('DROPPED_FIELDS', dropped.length ? dropped.map((item) => item.field).join(', ') : '(none)');
  console.log('(a) totalNoticeCount', data.totalNoticeCount ?? 'absent');
  console.log('iterationNextToken', data.iterationNextToken ?? null);
  console.log('notices_in_page', notices.length);

  let withWinner = 0;
  let withValue = 0;
  let withBidders = 0;
  let lengthsAligned = 0;

  notices.forEach((notice, index) => {
    const winner = notice['winner-name'];
    const value = notice['result-value-lot'];
    const tenderLot = notice['tender-lot-identifier'];
    console.log(
      `(b) #${index + 1} ${String(notice['publication-number'] ?? '?')} winner-name=${arrayLength(winner)} result-value-lot=${arrayLength(value)} tender-lot-identifier=${arrayLength(tenderLot)}`
    );
    if (hasContent(winner)) withWinner += 1;
    const valuePresent =
      hasContent(value) || hasContent(notice['tender-value']) || hasContent(notice['result-value-notice']);
    if (valuePresent) withValue += 1;
    if (hasContent(notice['received-submissions-type-val'])) withBidders += 1;

    const lens = [winner, value, tenderLot].map((item) => (Array.isArray(item) ? item.length : null));
    if (lens.every((len) => len != null && len === lens[0])) lengthsAligned += 1;
  });

  console.log('(c) notices_with_winner', withWinner, 'of', notices.length);
  console.log('(c) notices_with_value', withValue, 'of', notices.length, '(result-value-lot OR tender-value OR result-value-notice)');
  console.log('(c) notices_with_bidder_count', withBidders, 'of', notices.length, '(received-submissions-type-val)');
  console.log('page_notices_where_those_three_array_lengths_match', lengthsAligned, 'of', notices.length);
}

const EXTEND_FIELDS = [
  'publication-number',
  'notice-type',
  'identifier-lot',
  'procedure-identifier',
  'contract-duration-period-lot',
  'duration-period-value-lot',
  'duration-period-unit-lot',
  'contract-duration-start-date-lot',
  'contract-duration-end-date-lot',
  'tender-value-lowest',
  'tender-value-highest',
  'tender-value-cur-lowest',
  'tender-value-cur-highest',
  'estimated-value-lot',
  'estimated-value-proc',
  'estimated-value-cur-lot',
  'estimated-value-cur-proc',
  'award-criterion-type-lot',
  'award-criterion-description-lot',
  'award-criterion-number-lot',
  'award-criterion-number-weight-lot',
  'framework-agreement-lot',
  'framework-value-notice',
  'framework-estimated-value',
  'framework-maximum-value-lot',
  'modification-description',
  'modification-justification',
  'modification-previous-notice-identifier',
  'modification-reason-description'
];

function twelveMonthsAgo(): string {
  const date = new Date();
  date.setFullYear(date.getFullYear() - 1);
  return yyyymmdd(date);
}

function extendQuery(): string {
  return [
    'notice-type IN (can-standard can-social can-desg can-tran)',
    'FT = ("SAP" OR "S/4HANA")',
    'buyer-country = DEU',
    `publication-date >= ${twelveMonthsAgo()}`
  ].join(' AND ');
}

function errorSummary(body: string): string {
  try {
    const parsed = JSON.parse(body) as { message?: unknown; error?: unknown };
    const error = parsed.error;
    const message = typeof parsed.message === 'string' ? parsed.message : '';
    const shortMessage = message.length > 240 ? `${message.slice(0, 240)}…` : message;
    return JSON.stringify({ message: shortMessage, error });
  } catch {
    return body.slice(0, 500);
  }
}

async function officialFieldNames(): Promise<string[]> {
  const response = await fetch('https://docs.ted.europa.eu/ODS/latest/reuse/field-list.html');
  const html = await response.text();
  const names = new Set<string>();
  for (const match of html.matchAll(/>([a-z][a-z0-9-]{2,})</g)) names.add(match[1]);
  return [...names];
}

function closestNames(rejected: string, official: string[]): string[] {
  const tokens = rejected.split('-').filter((token) => token.length > 2);
  return official
    .map((name) => {
      let score = 0;
      for (const token of tokens) if (name.includes(token)) score += token.length;
      return { name, score };
    })
    .filter((item) => item.score > 0 && item.name !== rejected)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, 6)
    .map((item) => item.name);
}

function lotCount(notice: Record<string, unknown>): number {
  const ids = notice['identifier-lot'];
  if (Array.isArray(ids) && ids.length) return ids.length;
  return 1;
}

function filledLots(value: unknown, lots: number): number {
  if (!hasContent(value)) return 0;
  if (Array.isArray(value)) {
    const nonempty = value.filter((item) => hasContent(item)).length;
    if (nonempty === 0) return 0;
    if (value.length === lots) return nonempty;
    if (lots === 1) return 1;
    return 0;
  }
  if (lots === 1) return 1;
  return 0;
}

function example(value: unknown): string {
  const text = JSON.stringify(value);
  if (!text) return 'null';
  return text.length > 180 ? `${text.slice(0, 180)}…` : text;
}

async function mainExtend(): Promise<void> {
  const query = extendQuery();
  const official = await officialFieldNames();
  console.log('OFFICIAL_FIELD_NAMES', official.length);
  console.log('EXTEND_QUERY', query);

  let fields = [...EXTEND_FIELDS];
  const dropped: string[] = [];
  let rawText = '';
  let response: Response | null = null;

  for (let attempt = 0; attempt <= EXTEND_FIELDS.length; attempt += 1) {
    console.log(`\nEXTEND_ATTEMPT ${attempt + 1} fields=${fields.length} checkQuerySyntax=true`);
    response = await fetch(TED_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query,
        fields,
        limit: 200,
        page: 1,
        scope: 'ALL',
        paginationMode: 'PAGE_NUMBER',
        checkQuerySyntax: true,
        onlyLatestVersions: false
      })
    });
    rawText = await response.text();
    if (response.ok) break;
    console.log('STATUS', response.status);
    console.log('ERROR', errorSummary(rawText));
    const named = rejectedFieldNames(rawText, fields);
    if (!named.length) {
      console.log('STOP no unsupportedValue. Full body written to data/probe/extend-error.json');
      mkdirSync(join(process.cwd(), 'data', 'probe'), { recursive: true });
      writeFileSync(join(process.cwd(), 'data', 'probe', 'extend-error.json'), rawText);
      process.exitCode = 1;
      return;
    }
    for (const field of named) {
      dropped.push(field);
      console.log('REJECTED', field);
      console.log('CLOSEST', closestNames(field, official).join(', ') || '(none)');
    }
    fields = fields.filter((field) => !named.includes(field));
  }

  if (!response?.ok) {
    process.exitCode = 1;
    return;
  }

  let data = JSON.parse(rawText) as {
    notices?: Record<string, unknown>[];
    totalNoticeCount?: number | null;
    iterationNextToken?: string | null;
  };
  if ((data.notices?.length ?? 0) === 0) {
    console.log('SYNTAX_OK empty page; repeating with checkQuerySyntax=false for the 200 notices');
    const dataResponse = await fetch(TED_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query,
        fields,
        limit: 200,
        page: 1,
        scope: 'ALL',
        paginationMode: 'PAGE_NUMBER',
        checkQuerySyntax: false,
        onlyLatestVersions: false
      })
    });
    rawText = await dataResponse.text();
    console.log('DATA_STATUS', dataResponse.status);
    if (!dataResponse.ok) {
      console.log('ERROR', errorSummary(rawText));
      process.exitCode = 1;
      return;
    }
    data = JSON.parse(rawText);
  }

  data = data as {
    notices?: Record<string, unknown>[];
    totalNoticeCount?: number | null;
    iterationNextToken?: string | null;
  };
  if ((data.notices?.length ?? 0) === 0 && data.iterationNextToken) {
    console.log('DRY_EMPTY following iterationNextToken');
    const follow = await fetch(TED_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query,
        fields,
        limit: 200,
        scope: 'ALL',
        paginationMode: 'ITERATION',
        iterationNextToken: data.iterationNextToken,
        checkQuerySyntax: false,
        onlyLatestVersions: false
      })
    });
    rawText = await follow.text();
    console.log('FOLLOW_STATUS', follow.status);
    if (!follow.ok) {
      console.log('ERROR', errorSummary(rawText));
      process.exitCode = 1;
      return;
    }
    data = JSON.parse(rawText);
  }

  const notices = data.notices ?? [];
  const totalLots = notices.reduce((sum, notice) => sum + lotCount(notice), 0);
  const dir = join(process.cwd(), 'data', 'probe');
  mkdirSync(dir, { recursive: true });
  const outPath = join(dir, `extend-${yyyymmdd(new Date())}.json`);
  writeFileSync(outPath, JSON.stringify(data, null, 2));
  console.log('\nWROTE', outPath);
  console.log('totalNoticeCount', data.totalNoticeCount ?? 'null', 'page', notices.length, 'lots', totalLots);
  console.log('DROPPED', dropped.join(', ') || '(none)');

  console.log('\nFIELD\taccepted\tlot_fill\tnotice_fill\texamples');
  for (const field of fields) {
    if (field === 'publication-number') continue;
    let filled = 0;
    let noticesFilled = 0;
    const examples: string[] = [];
    for (const notice of notices) {
      const value = notice[field];
      const lots = lotCount(notice);
      const got = filledLots(value, lots);
      if (hasContent(value)) noticesFilled += 1;
      filled += got;
      if (hasContent(value) && examples.length < 3) {
        examples.push(`${String(notice['publication-number'])}: ${example(value)}`);
      }
    }
    const lotPct = totalLots ? Math.round((filled / totalLots) * 1000) / 10 : 0;
    const noticePct = notices.length ? Math.round((noticesFilled / notices.length) * 1000) / 10 : 0;
    const gate = lotPct < 10 ? 'TOO_SPARSE' : 'KEEP';
    console.log(`${field}\tyes\t${filled}/${totalLots} (${lotPct}%)\t${noticesFilled}/${notices.length} (${noticePct}%)\t${gate}`);
    for (const line of examples) console.log('  ex', line);
    if (!examples.length) console.log('  ex (none)');
  }

  const modQuery = [
    'notice-type IN (can-modif compl)',
    'FT = ("SAP" OR "S/4HANA")',
    'buyer-country = DEU',
    `publication-date >= ${twelveMonthsAgo()}`
  ].join(' AND ');
  console.log('\nMODIFICATION_NOTICE_QUERY', modQuery);
  const modResponse = await fetch(TED_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      query: modQuery,
      fields: ['publication-number', 'notice-type', 'procedure-identifier'],
      limit: 5,
      page: 1,
      scope: 'ALL',
      paginationMode: 'PAGE_NUMBER',
      checkQuerySyntax: true,
      onlyLatestVersions: false
    })
  });
  let modText = await modResponse.text();
  console.log('MODIFICATION_STATUS', modResponse.status);
  if (!modResponse.ok) {
    console.log('ERROR', errorSummary(modText));
  } else {
    let modData = JSON.parse(modText) as { totalNoticeCount?: number | null; notices?: { 'notice-type'?: string }[] };
    if ((modData.notices?.length ?? 0) === 0) {
      const retry = await fetch(TED_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          query: modQuery,
          fields: ['publication-number', 'notice-type', 'procedure-identifier'],
          limit: 5,
          page: 1,
          scope: 'ALL',
          paginationMode: 'PAGE_NUMBER',
          checkQuerySyntax: false,
          onlyLatestVersions: false
        })
      });
      modText = await retry.text();
      console.log('MODIFICATION_DATA_STATUS', retry.status);
      if (!retry.ok) {
        console.log('ERROR', errorSummary(modText));
        return;
      }
      modData = JSON.parse(modText);
    }
    console.log('totalNoticeCount', modData.totalNoticeCount ?? 'null', 'page', modData.notices?.length ?? 0);
    console.log('types', [...new Set((modData.notices ?? []).map((notice) => notice['notice-type']))].join(', ') || '(none)');
  }
}

const TEXT_FIELDS = [
  'publication-number',
  'notice-type',
  'identifier-lot',
  'title-lot',
  'title-proc',
  'title-glo',
  'description-lot',
  'description-proc',
  'description-glo',
  'main-classification-lot',
  'main-classification-proc',
  'additional-classification-lot',
  'additional-classification-proc',
  'classification-cpv'
];

async function mainText(): Promise<void> {
  const query = extendQuery();
  console.log('TEXT_QUERY', query);
  const official = await officialFieldNames();
  let fields = [...TEXT_FIELDS];
  let rawText = '';
  let response: Response | null = null;
  for (let attempt = 0; attempt <= TEXT_FIELDS.length; attempt += 1) {
    response = await fetch(TED_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query,
        fields,
        limit: 200,
        page: 1,
        scope: 'ALL',
        paginationMode: 'PAGE_NUMBER',
        checkQuerySyntax: true,
        onlyLatestVersions: false
      })
    });
    rawText = await response.text();
    if (response.ok) break;
    console.log('STATUS', response.status);
    console.log('ERROR', errorSummary(rawText));
    const named = rejectedFieldNames(rawText, fields);
    if (!named.length) {
      process.exitCode = 1;
      return;
    }
    for (const field of named) {
      console.log('REJECTED', field);
      console.log('CLOSEST', closestNames(field, official).join(', ') || '(none)');
    }
    fields = fields.filter((field) => !named.includes(field));
  }
  if (!response?.ok) {
    process.exitCode = 1;
    return;
  }
  let data = JSON.parse(rawText) as { notices?: Record<string, unknown>[]; totalNoticeCount?: number | null };
  if ((data.notices?.length ?? 0) === 0) {
    console.log('SYNTAX_OK empty page; repeating with checkQuerySyntax=false');
    const dataResponse = await fetch(TED_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query,
        fields,
        limit: 200,
        page: 1,
        scope: 'ALL',
        paginationMode: 'PAGE_NUMBER',
        checkQuerySyntax: false,
        onlyLatestVersions: false
      })
    });
    rawText = await dataResponse.text();
    console.log('DATA_STATUS', dataResponse.status);
    if (!dataResponse.ok) {
      console.log('ERROR', errorSummary(rawText));
      process.exitCode = 1;
      return;
    }
    data = JSON.parse(rawText);
  }
  const notices = data.notices ?? [];
  const totalLots = notices.reduce((sum, notice) => sum + lotCount(notice), 0);
  const dir = join(process.cwd(), 'data', 'probe');
  mkdirSync(dir, { recursive: true });
  const outPath = join(dir, `text-${yyyymmdd(new Date())}.json`);
  writeFileSync(outPath, JSON.stringify(data, null, 2));
  console.log('WROTE', outPath);
  console.log('totalNoticeCount', data.totalNoticeCount ?? 'null', 'page', notices.length, 'lots', totalLots);
  for (const field of fields) {
    if (field === 'publication-number') continue;
    let filled = 0;
    let noticesFilled = 0;
    const examples: string[] = [];
    for (const notice of notices) {
      const value = notice[field];
      const lots = lotCount(notice);
      if (hasContent(value)) noticesFilled += 1;
      filled += filledLots(value, lots);
      if (hasContent(value) && examples.length < 2) examples.push(`${String(notice['publication-number'])}: ${example(value)}`);
    }
    const lotPct = totalLots ? Math.round((filled / totalLots) * 1000) / 10 : 0;
    const noticePct = notices.length ? Math.round((noticesFilled / notices.length) * 1000) / 10 : 0;
    console.log(`${field}\t${filled}/${totalLots} (${lotPct}%)\t${noticesFilled}/${notices.length} (${noticePct}%)`);
    for (const line of examples) console.log('  ex', line);
  }
}

const entry = process.argv.includes('--text') ? mainText : process.argv.includes('--extend') ? mainExtend : main;
entry().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
