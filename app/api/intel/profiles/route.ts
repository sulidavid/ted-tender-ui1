import { NextRequest, NextResponse } from 'next/server';
import { listProfiles, saveProfile } from '@/lib/intel/profile';
import { isProfileCpv, type MarketProfile } from '@/lib/intel/profile-types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({ profiles: listProfiles() });
}

export async function POST(request: NextRequest) {
  try {
    const profile = (await request.json()) as MarketProfile;
    if (!profile?.id || !profile.name?.trim()) {
      return NextResponse.json({ error: 'Profile name is required.' }, { status: 400 });
    }
    if (profile.cpvCodes?.some((code) => !isProfileCpv(code))) {
      return NextResponse.json({ error: 'A CPV code must be 2 to 8 digits, with an optional *.' }, { status: 400 });
    }
    return NextResponse.json({ profile: saveProfile(profile) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
