import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rowsForRun, statsForRun } from '@/lib/intel/stats';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const BodySchema = z.object({
  run: z.number().int().positive(),
  question: z.string().trim().min(1).max(2000),
  excludePublicationNumbers: z.array(z.string()).optional()
});

type RowRecord = Record<string, unknown>;

function rowText(row: RowRecord): string {
  return [
    row.publication_number,
    row.lot_id,
    row.buyer_name,
    row.buyer_country,
    row.winner_name,
    row.cpv,
    row.currency,
    row.value_raw
  ]
    .filter((part) => part != null)
    .join(' ')
    .toLowerCase();
}

function pickRows(rows: RowRecord[], question: string, excluded: Set<string>): RowRecord[] {
  const tokens = question
    .toLowerCase()
    .split(/[^a-z0-9/]+/i)
    .filter((token) => token.length >= 3);
  const scored = rows
    .filter((row) => !excluded.has(String(row.publication_number)))
    .map((row) => {
      const text = rowText(row);
      const score = tokens.reduce((sum, token) => sum + (text.includes(token) ? 1 : 0), 0);
      return { row, score };
    });
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const av = typeof a.row.value_eur === 'number' ? a.row.value_eur : -1;
    const bv = typeof b.row.value_eur === 'number' ? b.row.value_eur : -1;
    return bv - av;
  });
  const matched = scored.filter((item) => item.score > 0);
  const chosen = (matched.length ? matched : scored).slice(0, 50);
  return chosen.map((item) => item.row);
}

function slim(row: RowRecord) {
  return {
    publicationNumber: row.publication_number,
    lotId: row.lot_id,
    buyerName: row.buyer_name,
    buyerCountry: row.buyer_country,
    publicationDate: row.publication_date,
    winnerName: row.winner_name,
    winnerId: row.winner_id,
    valueRaw: row.value_raw,
    valueEur: row.value_eur,
    currency: row.currency,
    valueValid: row.value_valid === 1,
    nTenders: row.n_tenders,
    cpv: row.cpv,
    alignmentOk: row.alignment_ok === 1,
    tedUrl: row.ted_url,
    durationMonths: row.duration_months,
    contractStart: row.contract_start,
    contractEnd: row.contract_end,
    awardDate: row.award_date,
    isFramework: row.is_framework,
    priceWeightPct: row.price_weight_pct,
    qualityWeightPct: row.quality_weight_pct,
    matchStatus: row.match_status,
    matchNotice: row.match_notice,
    matchEstimateEur: row.match_estimate_eur,
    tenderLowRaw: row.tender_low_raw,
    tenderHighRaw: row.tender_high_raw,
    estimatedRaw: row.estimated_raw,
    titleLot: row.title_lot,
    titleProc: row.title_proc,
    category: row.category,
    categoryMethod: row.category_method,
    categoryTerms: row.category_terms
  };
}

function withholdSmallGroups(stats: NonNullable<ReturnType<typeof statsForRun>>) {
  const views = structuredClone(stats.views);
  const hideBand = (group: { lots: number; p25: number | null; p50: number | null; p75: number | null; reliable: boolean }) => {
    if (group.lots >= 10) return;
    group.p25 = null;
    group.p50 = null;
    group.p75 = null;
    group.reliable = false;
  };
  hideBand(views.priceVsEstimate);
  for (const group of views.benchmarks.byYear) hideBand(group);
  for (const group of views.benchmarks.byDuration) hideBand(group);
  if (views.bidSpread.lots < 10) {
    views.bidSpread.rows = [];
  }
  return { ...stats, views };
}

export async function POST(request: NextRequest) {
  try {
    const body = BodySchema.parse(await request.json());
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'GEMINI_API_KEY is not configured on the server.' }, { status: 500 });
    }

    const stats = statsForRun(body.run);
    const rawRows = rowsForRun(body.run);
    if (!stats || !rawRows) {
      return NextResponse.json({ error: 'Run not found' }, { status: 404 });
    }

    const excluded = new Set(body.excludePublicationNumbers ?? []);
    const rows = pickRows(rawRows as RowRecord[], body.question, excluded).map(slim);
    const allowed = new Set(
      (rawRows as RowRecord[])
        .map((row) => String(row.publication_number))
        .filter((id) => !excluded.has(id))
    );

    const prompt = `
Answer ONLY from the supplied JSON. Do not use outside knowledge.
Cite publication numbers for every figure you state.
Always state n and the coverage for the figure you use (how many lots, out of how many, have that field).
Do not give a price, a percentile, a ratio, or a trend when the group has fewer than 10 lots. Say that the group has fewer than 10 lots.
A missing field is not published. Do not fill it with 0 or an estimate.
If the supplied data does not contain the answer, say "not in the data".
Do not compute a new total by adding lot values to notice values. The stats totals are already the only totals.
Percentiles for groups under 10 lots are omitted from this JSON on purpose.

Return STRICT JSON and nothing else:
{"answer": string, "cited_publication_numbers": string[]}

Question:
${body.question}

Stats:
${JSON.stringify(withholdSmallGroups(stats))}

Rows (at most 50):
${JSON.stringify(rows)}
`.trim();

    const geminiResponse = await fetch(
      'https://generativelanguage.googleapis.com/v1/models/gemini-3.8-flash:generateContent',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2 }
        })
      }
    );

    const geminiText = await geminiResponse.text();
    if (!geminiResponse.ok) {
      return NextResponse.json({ error: geminiText }, { status: geminiResponse.status });
    }

    const geminiJson = JSON.parse(geminiText) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = geminiJson.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    if (!text) {
      return NextResponse.json({ error: 'Gemini response did not contain text output.' }, { status: 502 });
    }

    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end < start) {
      return NextResponse.json({ error: text }, { status: 502 });
    }
    const parsed = JSON.parse(text.slice(start, end + 1)) as {
      answer?: unknown;
      cited_publication_numbers?: unknown;
    };
    if (typeof parsed.answer !== 'string') {
      return NextResponse.json({ error: text }, { status: 502 });
    }
    const cited = Array.isArray(parsed.cited_publication_numbers)
      ? parsed.cited_publication_numbers.filter((item): item is string => typeof item === 'string' && allowed.has(item))
      : [];

    return NextResponse.json({ answer: parsed.answer, cited_publication_numbers: cited });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
