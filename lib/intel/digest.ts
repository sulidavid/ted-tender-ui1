import { marketView, type MarketLot, type OpenTender } from '@/lib/intel/market-view';
import type { MarketProfile } from '@/lib/intel/profile-types';

export type DigestItem = {
  key: string;
  kind: 'open' | 'ending' | 'award';
  publicationNumber: string;
  lotId: string | null;
  title: string | null;
  buyer: string | null;
  winner: string | null;
  date: string | null;
  tedUrl: string | null;
};

export type Digest = {
  since: string;
  openTenders: DigestItem[];
  ending: DigestItem[];
  newAwards: DigestItem[];
};

function daysAgo(isoDay: string, days: number): string {
  const date = new Date(`${isoDay}T00:00:00`);
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

export function buildDigest(profile: MarketProfile, lots: MarketLot[], openTenders: OpenTender[], today: string): Digest {
  const since = profile.lastDigestAt?.slice(0, 10) ?? (profile.lastRunAt ? daysAgo(today, 7) : daysAgo(today, 7));
  const view = marketView(lots, profile, today);
  const top = new Set(view.winners.slice(0, 5).map((winner) => winner.name));
  return {
    since,
    openTenders: openTenders
      .filter((tender) => tender.publicationDate != null && tender.publicationDate.slice(0, 10) >= since)
      .filter((tender) => !tender.deadline || tender.deadline.slice(0, 10) >= today)
      .slice(0, 30)
      .map((tender) => ({
        key: `${tender.publicationNumber}|`,
        kind: 'open' as const,
        publicationNumber: tender.publicationNumber,
        lotId: null,
        title: tender.title,
        buyer: tender.buyerName,
        winner: null,
        date: tender.deadline,
        tedUrl: tender.tedUrl
      })),
    ending: view.ending
      .filter((lot) => lot.end && lot.end <= addMonthsSafe(today, 6))
      .map((lot) => ({
        key: `${lot.publicationNumber}|${lot.lotId ?? ''}`,
        kind: 'ending' as const,
        publicationNumber: lot.publicationNumber,
        lotId: lot.lotId,
        title: lot.titleLot || lot.titleProc,
        buyer: lot.buyerName,
        winner: lot.alignmentOk ? lot.winnerName : null,
        date: lot.end,
        tedUrl: lot.tedUrl
      })),
    newAwards: view.ending.length >= 0
      ? lots
          .filter(
            (lot) =>
              lot.alignmentOk &&
              lot.winnerName &&
              top.has(lot.winnerName) &&
              lot.publicationDate != null &&
              lot.publicationDate >= since
          )
          .map((lot) => ({
            key: `${lot.publicationNumber}|${lot.lotId ?? ''}`,
            kind: 'award' as const,
            publicationNumber: lot.publicationNumber,
            lotId: lot.lotId,
            title: lot.titleLot || lot.titleProc,
            buyer: lot.buyerName,
            winner: lot.winnerName,
            date: lot.publicationDate,
            tedUrl: lot.tedUrl
          }))
      : []
  };
}

function addMonthsSafe(iso: string, months: number): string {
  const date = new Date(`${iso}T00:00:00`);
  date.setMonth(date.getMonth() + months);
  return date.toISOString().slice(0, 10);
}
