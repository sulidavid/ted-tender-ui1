import { TED_SEARCH_URL } from '@/lib/intel/fields';
import type { NoticeJson } from '@/lib/intel/normalize';
import { TedSearchError } from '@/lib/intel/ted-awards';

export type SearchResult = {
  total: number | null;
  notices: NoticeJson[];
};

export async function searchNotices(query: string, fields: string[], limit: number): Promise<SearchResult> {
  const request = async (checkQuerySyntax: boolean) => {
    const response = await fetch(TED_SEARCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query,
        fields,
        limit,
        page: 1,
        scope: 'ALL',
        paginationMode: 'PAGE_NUMBER',
        checkQuerySyntax,
        onlyLatestVersions: false
      }),
      cache: 'no-store'
    });
    const text = await response.text();
    if (!response.ok) throw new TedSearchError(response.status, text);
    return JSON.parse(text) as { notices?: NoticeJson[]; totalNoticeCount?: number | null };
  };

  let data = await request(true);
  if ((data.notices?.length ?? 0) === 0) data = await request(false);
  return {
    total: typeof data.totalNoticeCount === 'number' ? data.totalNoticeCount : null,
    notices: Array.isArray(data.notices) ? data.notices : []
  };
}
