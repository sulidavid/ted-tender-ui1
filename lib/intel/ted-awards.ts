import { AWARD_FIELDS, MAX_NOTICES, PAGE_LIMIT, TED_SEARCH_URL } from '@/lib/intel/fields';
import type { NoticeJson } from '@/lib/intel/normalize';

export class TedSearchError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, body: string) {
    super(body);
    this.status = status;
    this.body = body;
  }
}

type TedPage = {
  notices: NoticeJson[];
  totalNoticeCount: number | null;
  iterationNextToken: string | null;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function postPage(query: string, token: string | null): Promise<TedPage> {
  const body: Record<string, unknown> = {
    query,
    fields: [...AWARD_FIELDS],
    limit: PAGE_LIMIT,
    scope: 'ALL',
    paginationMode: 'ITERATION',
    checkQuerySyntax: false,
    onlyLatestVersions: false
  };
  if (token) body.iterationNextToken = token;

  let lastError: TedSearchError | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await sleep(1000 * 2 ** (attempt - 1));
    const response = await fetch(TED_SEARCH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(body),
      cache: 'no-store'
    });
    const text = await response.text();
    if (response.ok) {
      const data = JSON.parse(text) as {
        notices?: NoticeJson[];
        totalNoticeCount?: number | null;
        iterationNextToken?: string | null;
      };
      return {
        notices: Array.isArray(data.notices) ? data.notices : [],
        totalNoticeCount: typeof data.totalNoticeCount === 'number' ? data.totalNoticeCount : null,
        iterationNextToken: typeof data.iterationNextToken === 'string' ? data.iterationNextToken : null
      };
    }
    const error = new TedSearchError(response.status, text);
    if (response.status === 429 || response.status >= 500) {
      lastError = error;
      continue;
    }
    throw error;
  }
  throw lastError ?? new TedSearchError(0, 'TED request failed');
}

export async function fetchAwardNotices(query: string): Promise<{ notices: NoticeJson[]; total: number | null }> {
  const notices: NoticeJson[] = [];
  const seenTokens = new Set<string>();
  let token: string | null = null;
  let total: number | null = null;

  for (;;) {
    if (token) await sleep(1000);
    const page = await postPage(query, token);
    if (total == null) total = page.totalNoticeCount;
    if (!page.notices.length) break;

    const room = MAX_NOTICES - notices.length;
    notices.push(...page.notices.slice(0, room));
    if (notices.length >= MAX_NOTICES) break;
    if (!page.iterationNextToken) break;
    if (seenTokens.has(page.iterationNextToken)) break;
    seenTokens.add(page.iterationNextToken);
    token = page.iterationNextToken;
  }

  return { notices, total };
}
