import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isEightDigitCpv } from '@/lib/intel/profile-types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const BodySchema = z.object({ sentence: z.string().trim().min(1).max(1000) });

export async function POST(request: NextRequest) {
  try {
    const body = BodySchema.parse(await request.json());
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ error: 'GEMINI_API_KEY is not configured on the server.' }, { status: 500 });
    const response = await fetch('https://generativelanguage.googleapis.com/v1/models/gemini-3.8-flash:generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Turn this seller description into a TED market profile. Use only what the sentence says. CPV codes must be 8 digits. Return JSON only.
Description: ${body.sentence}`
              }
            ]
          }
        ],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              cpvCodes: { type: 'ARRAY', items: { type: 'STRING' } },
              includeTerms: { type: 'ARRAY', items: { type: 'STRING' } },
              excludeTerms: { type: 'ARRAY', items: { type: 'STRING' } },
              categories: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    label: { type: 'STRING' },
                    keywords: { type: 'ARRAY', items: { type: 'STRING' } }
                  },
                  required: ['label', 'keywords']
                }
              }
            },
            required: ['cpvCodes', 'includeTerms', 'excludeTerms', 'categories']
          }
        }
      })
    });
    const raw = await response.text();
    if (!response.ok) return NextResponse.json({ error: raw }, { status: response.status });
    const parsed = JSON.parse(raw) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end < start) return NextResponse.json({ error: text || 'Gemini response did not contain JSON.' }, { status: 502 });
    const suggestion = JSON.parse(text.slice(start, end + 1)) as {
      cpvCodes?: unknown;
      includeTerms?: unknown;
      excludeTerms?: unknown;
      categories?: unknown;
    };
    const cpvCodes = Array.isArray(suggestion.cpvCodes) ? suggestion.cpvCodes.filter((code): code is string => typeof code === 'string') : [];
    return NextResponse.json({
      cpvCodes: cpvCodes.filter(isEightDigitCpv).map((code) => ({ code, suggested: true })),
      rejectedCpv: cpvCodes.filter((code) => !isEightDigitCpv(code)),
      includeTerms: Array.isArray(suggestion.includeTerms) ? suggestion.includeTerms.filter((term): term is string => typeof term === 'string' && term.trim().length > 0) : [],
      excludeTerms: Array.isArray(suggestion.excludeTerms) ? suggestion.excludeTerms.filter((term): term is string => typeof term === 'string' && term.trim().length > 0) : [],
      categories: Array.isArray(suggestion.categories)
        ? suggestion.categories.flatMap((item) => {
            if (!item || typeof item !== 'object') return [];
            const record = item as { label?: unknown; keywords?: unknown };
            if (typeof record.label !== 'string') return [];
            return [{
              label: record.label,
              keywords: Array.isArray(record.keywords) ? record.keywords.filter((keyword): keyword is string => typeof keyword === 'string') : []
            }];
          })
        : []
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
