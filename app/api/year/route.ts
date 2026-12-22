import { NextRequest, NextResponse } from 'next/server';
import { yearPicture, type YearFilters } from '@/lib/intel/year-view';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const shared = request.nextUrl.searchParams.get('shared');
  const filters: YearFilters = {
    division: request.nextUrl.searchParams.get('division') ?? '',
    country: request.nextUrl.searchParams.get('country') ?? '',
    winner: request.nextUrl.searchParams.get('winner') ?? '',
    buyer: request.nextUrl.searchParams.get('buyer') ?? '',
    shared: shared === '0' || shared === '1' ? shared : ''
  };
  return NextResponse.json(yearPicture(filters));
}
