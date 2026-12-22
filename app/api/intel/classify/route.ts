import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { CATEGORY_IDS, isCategoryId } from '@/lib/intel/categories';
import { getDb } from '@/lib/intel/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

const BodySchema = z.object({
  run: z.number().int().positive()
});

const CONFIDENCE = ['high', 'medium', 'low'] as const;

type UnclearLot = {
  id: number;
  publication_number: string;
  lot_id: string | null;
  title_lot: string | null;
  title_proc: string | null;
  description_lot: string | null;
  description_proc: string | null;
  cpv: string | null;
};

function clip(value: string | null, max: number): string {
  if (!value) return '';
  return value.length > max ? value.slice(0, max) : value;
}

function lotKey(publicationNumber: string, lotId: string | null): string {
  return `${publicationNumber}\u0000${lotId ?? ''}`;
}

export async function POST(request: NextRequest) {
  try {
    const body = BodySchema.parse(await request.json());
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'GEMINI_API_KEY is not configured on the server.' }, { status: 500 });
    }
    const db = getDb();
    const run = db.prepare(`SELECT id FROM runs WHERE id = ?`).get(body.run);
    if (!run) return NextResponse.json({ error: 'Run not found' }, { status: 404 });

    const unclear = db
      .prepare(
        `SELECT id, publication_number, lot_id, title_lot, title_proc, description_lot, description_proc, cpv
         FROM lots
         WHERE run_id = ? AND (category IS NULL OR category = 'unclear') AND (category_method IS NULL OR category_method = 'rule')`
      )
      .all(body.run) as UnclearLot[];

    const update = db.prepare(
      `UPDATE lots SET
        category = @category,
        category_method = 'llm',
        category_terms = '[]',
        category_confidence = @confidence,
        category_reason = @reason
       WHERE id = @id AND run_id = @run`
    );

    let updated = 0;
    let rejected = 0;
    for (let offset = 0; offset < unclear.length; offset += 20) {
      const batch = unclear.slice(offset, offset + 20);
      const allowed = new Map(batch.map((lot) => [lotKey(lot.publication_number, lot.lot_id), lot]));
      const payload = batch.map((lot) => ({
        publication_number: lot.publication_number,
        lot_id: lot.lot_id ?? '',
        title: clip(lot.title_lot || lot.title_proc, 600),
        description: clip([lot.description_lot, lot.description_proc].filter(Boolean).join('\n'), 600),
        cpv: lot.cpv ?? ''
      }));
      const prompt = `Classify each lot into one category. Use only the supplied title, description, and CPV codes.
If the text does not support a category, use "unclear".
Categories: ${CATEGORY_IDS.join(', ')}.
Return a JSON array. Each item: {"publication_number": string, "lot_id": string, "category": string, "confidence": "high"|"medium"|"low", "reason": string of at most 140 characters}.

Lots:
${JSON.stringify(payload)}`;

      const geminiResponse = await fetch(
        'https://generativelanguage.googleapis.com/v1/models/gemini-3.8-flash:generateContent',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: 'application/json',
              responseSchema: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    publication_number: { type: 'STRING' },
                    lot_id: { type: 'STRING' },
                    category: { type: 'STRING', enum: [...CATEGORY_IDS] },
                    confidence: { type: 'STRING', enum: [...CONFIDENCE] },
                    reason: { type: 'STRING' }
                  },
                  required: ['publication_number', 'lot_id', 'category', 'confidence', 'reason']
                }
              }
            }
          })
        }
      );
      const geminiText = await geminiResponse.text();
      if (!geminiResponse.ok) {
        return NextResponse.json({ error: geminiText, updated, rejected }, { status: geminiResponse.status });
      }
      const geminiJson = JSON.parse(geminiText) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = geminiJson.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      if (!text) {
        return NextResponse.json({ error: 'Gemini response did not contain text output.', updated, rejected }, { status: 502 });
      }
      const start = text.indexOf('[');
      const end = text.lastIndexOf(']');
      if (start < 0 || end < start) {
        return NextResponse.json({ error: text, updated, rejected }, { status: 502 });
      }
      const items = JSON.parse(text.slice(start, end + 1)) as unknown[];
      if (!Array.isArray(items)) {
        return NextResponse.json({ error: text, updated, rejected }, { status: 502 });
      }
      const write = db.transaction(() => {
        for (const item of items) {
          if (!item || typeof item !== 'object') {
            rejected += 1;
            continue;
          }
          const record = item as Record<string, unknown>;
          const publicationNumber = typeof record.publication_number === 'string' ? record.publication_number : '';
          const lotId = typeof record.lot_id === 'string' ? record.lot_id : '';
          const category = typeof record.category === 'string' ? record.category : '';
          const confidence = typeof record.confidence === 'string' ? record.confidence : '';
          const reason = typeof record.reason === 'string' ? record.reason : '';
          const lot = allowed.get(lotKey(publicationNumber, lotId || null));
          const confidenceOk = (CONFIDENCE as readonly string[]).includes(confidence);
          if (!lot || !isCategoryId(category) || !confidenceOk || reason.length > 140) {
            rejected += 1;
            continue;
          }
          update.run({
            id: lot.id,
            run: body.run,
            category,
            confidence,
            reason
          });
          updated += 1;
        }
      });
      write();
    }

    return NextResponse.json({ updated, rejected, unclear: unclear.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
