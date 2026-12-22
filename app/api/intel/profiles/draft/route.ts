import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/intel/db';
import { tokens } from '@/lib/intel/profile-types';
import { TedSearchError } from '@/lib/intel/ted-awards';
import { searchNotices } from '@/lib/intel/ted-search';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FIELDS = ['publication-number', 'title-lot', 'title-proc', 'description-lot', 'main-classification-lot', 'additional-classification-lot', 'winner-name'];

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const inner = record.deu ?? record.eng ?? Object.values(record)[0];
    return strings(inner);
  }
  return [];
}

function tally(notices: Record<string, unknown>[]) {
  const cpv = new Map<string, number>();
  const terms = new Map<string, number>();
  const titles: string[] = [];
  for (const notice of notices) {
    const title = strings(notice['title-proc'])[0] ?? strings(notice['title-lot'])[0] ?? '';
    if (title) titles.push(title);
    const codes = new Set([...strings(notice['main-classification-lot']), ...strings(notice['additional-classification-lot'])]);
    for (const code of codes) cpv.set(code, (cpv.get(code) ?? 0) + 1);
    for (const token of new Set(tokens(`${title} ${strings(notice['description-lot']).join(' ')}`))) {
      terms.set(token, (terms.get(token) ?? 0) + 1);
    }
  }
  const ranked = (map: Map<string, number>) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
  return { notices: notices.length, titles: titles.slice(0, 10), cpv: ranked(cpv), terms: ranked(terms) };
}

async function nameGroups(terms: string[]): Promise<{ categories: { label: string; keywords: string[] }[]; error?: string }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { categories: [], error: 'GEMINI_API_KEY is not configured on the server.' };
  const response = await fetch('https://generativelanguage.googleapis.com/v1/models/gemini-3.8-flash:generateContent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: `Group these tender terms into at most 6 category labels. Use the terms as keywords. Return JSON. Terms: ${terms.join(', ')}` }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            categories: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: { label: { type: 'STRING' }, keywords: { type: 'ARRAY', items: { type: 'STRING' } } },
                required: ['label', 'keywords']
              }
            }
          },
          required: ['categories']
        }
      }
    })
  });
  const raw = await response.text();
  if (!response.ok) return { categories: [], error: raw };
  const parsed = JSON.parse(raw) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) return { categories: [], error: text || 'Gemini response did not contain JSON.' };
  const body = JSON.parse(text.slice(start, end + 1)) as { categories?: { label?: string; keywords?: string[] }[] };
  return {
    categories: (body.categories ?? [])
      .filter((item) => item.label)
      .map((item) => ({ label: item.label!, keywords: (item.keywords ?? []).filter((keyword) => typeof keyword === 'string') }))
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      publicationNumbers?: string[];
      run?: number;
      publication?: string;
      lot?: string;
      winner?: string;
    };
    if (body.publication && body.run) {
      const row = getDb()
        .prepare(`SELECT title_lot, title_proc, cpv FROM lots WHERE run_id = ? AND publication_number = ? AND (lot_id = ? OR ? = '') LIMIT 1`)
        .get(body.run, body.publication, body.lot ?? '', body.lot ?? '') as { title_lot: string | null; title_proc: string | null; cpv: string | null } | undefined;
      if (!row) return NextResponse.json({ error: 'Lot not found in this run.' }, { status: 404 });
      return NextResponse.json({
        cpv: (row.cpv ?? '').split(',').map((code) => code.trim()).filter(Boolean).map((code) => [code, 1]),
        terms: tokens(`${row.title_lot ?? ''} ${row.title_proc ?? ''}`).slice(0, 12).map((term) => [term, 1]),
        titles: [row.title_lot || row.title_proc].filter(Boolean)
      });
    }
    if (body.winner && !body.run) {
      const safe = body.winner.replace(/"/g, '');
      const result = await searchNotices(
        `notice-type IN (can-standard can-social can-desg can-tran) AND FT = ("${safe}")`,
        FIELDS,
        50
      );
      const matched = result.notices.filter((notice) =>
        strings(notice['winner-name']).some((name) => name.toLowerCase().includes(body.winner!.toLowerCase()))
      );
      const counted = tally(matched);
      const named = await nameGroups(counted.terms.map(([term]) => term));
      return NextResponse.json({ ...counted, categories: named.categories, categoryError: named.error ?? null, errors: [] });
    }
    if (body.winner && body.run) {
      const rows = getDb()
        .prepare(`SELECT title_lot, title_proc, description_lot, cpv FROM lots WHERE run_id = ? AND winner_name = ? AND alignment_ok = 1`)
        .all(body.run, body.winner) as { title_lot: string | null; title_proc: string | null; description_lot: string | null; cpv: string | null }[];
      const notices = rows.map((row) => ({
        'title-proc': row.title_proc,
        'title-lot': row.title_lot,
        'description-lot': row.description_lot,
        'main-classification-lot': (row.cpv ?? '').split(',').map((code) => code.trim()).filter(Boolean)
      }));
      const counted = tally(notices);
      const named = await nameGroups(counted.terms.map(([term]) => term));
      return NextResponse.json({ ...counted, categories: named.categories, categoryError: named.error ?? null });
    }
    const numbers = (body.publicationNumbers ?? []).map((value) => value.trim()).filter((value) => /^\d+-\d{4}$/.test(value)).slice(0, 40);
    if (!numbers.length) return NextResponse.json({ error: 'No TED publication numbers found. Use the form 123456-2026.' }, { status: 400 });
    const notices: Record<string, unknown>[] = [];
    const errors: string[] = [];
    for (const number of numbers) {
      try {
        const result = await searchNotices(`publication-number = ${number}`, FIELDS, 1);
        if (result.notices[0]) notices.push(result.notices[0]);
      } catch (error) {
        errors.push(error instanceof TedSearchError ? error.body : error instanceof Error ? error.message : 'Unknown error');
      }
    }
    const counted = tally(notices);
    const named = await nameGroups(counted.terms.map(([term]) => term));
    return NextResponse.json({ ...counted, categories: named.categories, categoryError: named.error ?? null, errors });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
