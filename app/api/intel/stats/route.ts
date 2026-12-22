import { NextRequest, NextResponse } from 'next/server';
import { statsForRun } from '@/lib/intel/stats';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const run = Number(request.nextUrl.searchParams.get('run'));
  if (!Number.isInteger(run) || run < 1) {
    return NextResponse.json({ error: 'Missing run id' }, { status: 400 });
  }
  const stats = statsForRun(run);
  if (!stats) return NextResponse.json({ error: 'Run not found' }, { status: 404 });
  return NextResponse.json(stats);
}
