'use client';

import { useCallback, useEffect, useState } from 'react';
import { ACTIVE_PROFILE_KEY, lotKey, type MarketProfile } from '@/lib/intel/profile-types';
import type { MarketLot } from '@/lib/intel/market-view';

export type Coverage = {
  lots: number;
  notices: number;
  withWinner: number;
  withValidValue: number;
  withBidders: number;
  aligned: number;
  winnerPct: number | null;
  validValuePct: number | null;
  biddersPct: number | null;
  alignedPct: number | null;
};

export function useMarket() {
  const [profile, setProfile] = useState<MarketProfile | null>(null);
  const [rows, setRows] = useState<MarketLot[]>([]);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [runAt, setRunAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (profileId?: string) => {
    setLoading(true);
    setError(null);
    const response = await fetch('/api/intel/profiles');
    const body = (await response.json()) as { profiles?: MarketProfile[]; error?: string };
    if (!response.ok || !body.profiles?.length) {
      setError(body.error ?? 'No profile is stored.');
      setLoading(false);
      return;
    }
    const stored = typeof window !== 'undefined' ? window.localStorage.getItem(ACTIVE_PROFILE_KEY) : null;
    const active = body.profiles.find((item) => item.id === (profileId ?? stored)) ?? body.profiles[0];
    window.localStorage.setItem(ACTIVE_PROFILE_KEY, active.id);
    setProfile(active);
    if (!active.lastRunId) {
      setRows([]);
      setCoverage(null);
      setRunAt(null);
      setLoading(false);
      return;
    }
    const [rowsResponse, statsResponse] = await Promise.all([
      fetch(`/api/intel/rows?run=${active.lastRunId}`),
      fetch(`/api/intel/stats?run=${active.lastRunId}`)
    ]);
    const rowsBody = (await rowsResponse.json()) as { rows?: MarketLot[]; error?: string };
    const statsBody = (await statsResponse.json()) as { coverage?: Coverage; createdAt?: string; error?: string };
    if (!rowsResponse.ok || !statsResponse.ok) {
      setError(rowsBody.error ?? statsBody.error ?? 'The saved run could not be read.');
      setLoading(false);
      return;
    }
    setRows(rowsBody.rows ?? []);
    setCoverage(statsBody.coverage ?? null);
    setRunAt(statsBody.createdAt ?? active.lastRunAt);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(next: MarketProfile) {
    const response = await fetch('/api/intel/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next)
    });
    const body = (await response.json()) as { profile?: MarketProfile; error?: string };
    if (!response.ok || !body.profile) throw new Error(body.error ?? 'The profile was not saved.');
    window.localStorage.setItem(ACTIVE_PROFILE_KEY, body.profile.id);
    setProfile(body.profile);
    return body.profile;
  }

  async function rate(lot: MarketLot, relevant: boolean) {
    if (!profile) return;
    const key = lotKey(lot.publicationNumber, lot.lotId);
    await save({
      ...profile,
      overrides: { ...profile.overrides, [key]: { ...profile.overrides[key], relevant } }
    });
  }

  return { profile, rows, coverage, runAt, error, loading, load, save, rate };
}
