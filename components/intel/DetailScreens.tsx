'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { assignedCategory, figure, knownEnd, marketView, valueStatus, type MarketLot, type OpenTender } from '@/lib/intel/market-view';
import { lotKey } from '@/lib/intel/profile-types';
import styles from '@/app/intel/intel.module.css';
import { useMarket } from '@/components/intel/useMarket';

function money(value: number | null): string {
  if (value == null) return 'not published';
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(value);
}

function pathName(parts: string | string[] | undefined): string {
  const list = Array.isArray(parts) ? parts : parts ? [parts] : [];
  return list.map(decodeURIComponent).join('/');
}

function Thumbs({ lot, run, onRate }: { lot: MarketLot; run: number | null; onRate: (lot: MarketLot, relevant: boolean) => Promise<void> }) {
  return (
    <>
      <button type="button" onClick={() => void onRate(lot, true)}>Yes</button>
      <button type="button" onClick={() => void onRate(lot, false)}>No</button>
      <Link href={`/intel/setup?like=${encodeURIComponent(lot.publicationNumber)}&lot=${encodeURIComponent(lot.lotId ?? '')}&run=${run ?? ''}`}>Find more like this</Link>
    </>
  );
}

export function BuyerScreen() {
  const params = useParams<{ name: string[] }>();
  const name = pathName(params.name);
  const market = useMarket();
  const [open, setOpen] = useState<OpenTender[]>([]);
  const lots = useMemo(
    () => (market.profile ? market.rows.filter((lot) => lot.buyerName === name) : []),
    [market.profile, market.rows, name]
  );
  useEffect(() => {
    if (!market.profile) return;
    void fetch('/api/intel/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: market.profile.id })
    })
      .then((response) => response.json())
      .then((body: { tenders?: OpenTender[] }) => setOpen((body.tenders ?? []).filter((tender) => tender.buyerName === name)));
  }, [market.profile, name]);
  const profile = market.profile;
  if (!profile) return <main className="page-shell">Loading.</main>;
  const categories = new Map<string, number>();
  const winners = new Map<string, number>();
  for (const lot of lots) {
    const category = assignedCategory(lot, profile);
    categories.set(category, (categories.get(category) ?? 0) + 1);
    if (lot.alignmentOk && lot.winnerName) winners.set(lot.winnerName, (winners.get(lot.winnerName) ?? 0) + 1);
  }
  const notices = new Set(lots.map((lot) => lot.publicationNumber)).size;
  return (
    <main className="page-shell">
      <p><Link href="/intel">Back</Link></p>
      <h1>{name}</h1>
      <p className={styles.note}>{notices} notices · {lots.length} lots</p>
      <section className="panel">
        <h2>What they bought</h2>
        {[...categories.entries()].map(([category, count]) => <p key={category}>{category}: {count} lots</p>)}
      </section>
      <section className="panel">
        <h2>From whom</h2>
        <div className={styles.tableWrap}>
          <table>
            <tbody>
              {[...winners.entries()].sort((a, b) => b[1] - a[1]).map(([winner, count]) => (
                <tr key={winner}><td><Link href={`/intel/winner/${winner.split('/').map(encodeURIComponent).join('/')}`}>{winner}</Link></td><td>{count} lots</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <h2>Contract end dates</h2>
        <div className={styles.tableWrap}>
          <table>
            <tbody>
              {lots.map((lot) => (
                <tr key={lotKey(lot.publicationNumber, lot.lotId)}>
                  <td><Link href={`/intel/lot/${encodeURIComponent(`${lot.publicationNumber}__${lot.lotId ?? ''}`)}`}>{lot.titleLot || lot.titleProc || lot.publicationNumber}</Link></td>
                  <td>{knownEnd(lot) ?? 'not published'}</td>
                  <td>{lot.tedUrl ? <a href={lot.tedUrl}>Notice</a> : 'not published'}</td>
                  <td><Thumbs lot={lot} run={profile.lastRunId} onRate={market.rate} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={styles.note}>{notices} notices · {lots.length} lots</p>
      </section>
      <section className="panel">
        <h2>Open tenders</h2>
        {open.length ? open.map((tender) => <p key={tender.publicationNumber}>{tender.title || tender.publicationNumber} · deadline {tender.deadline || 'not published'}</p>) : <p>not published</p>}
      </section>
    </main>
  );
}

export function WinnerScreen() {
  const params = useParams<{ name: string[] }>();
  const name = pathName(params.name);
  const market = useMarket();
  const lots = useMemo(
    () => market.rows.filter((lot) => lot.alignmentOk && lot.winnerName === name),
    [market.rows, name]
  );
  const profile = market.profile;
  if (!profile) return <main className="page-shell">Loading.</main>;
  const view = marketView(lots, profile);
  const notices = new Set(lots.map((lot) => lot.publicationNumber)).size;
  return (
    <main className="page-shell">
      <p><Link href="/intel">Back</Link></p>
      <h1>{name}</h1>
      <p className={styles.note}>{notices} notices · {lots.length} lots</p>
      <section className="panel">
        <h2>Sizes</h2>
        <p>p25 {figure(money(view.size.p25), view.size.lots)} · median {figure(money(view.size.p50), view.size.lots)} · p75 {figure(money(view.size.p75), view.size.lots)} · n={view.size.lots}</p>
      </section>
      <div className={styles.tableWrap}>
        <table>
          <tbody>
            {lots.map((lot) => (
              <tr key={lotKey(lot.publicationNumber, lot.lotId)}>
                <td><Link href={`/intel/lot/${encodeURIComponent(`${lot.publicationNumber}__${lot.lotId ?? ''}`)}`}>{lot.titleLot || lot.titleProc || lot.publicationNumber}</Link></td>
                <td>{lot.buyerName || 'not published'}</td>
                <td>{assignedCategory(lot, profile)}</td>
                <td>{lot.tedUrl ? <a href={lot.tedUrl}>Notice</a> : 'not published'}</td>
                <td><Thumbs lot={lot} run={profile.lastRunId} onRate={market.rate} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}

export function LotScreen() {
  const params = useParams<{ id: string }>();
  const market = useMarket();
  const [lot, setLot] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const raw = decodeURIComponent(params.id ?? '');
  const splitAt = raw.indexOf('__');
  const publication = splitAt >= 0 ? raw.slice(0, splitAt) : raw;
  const lotId = splitAt >= 0 ? raw.slice(splitAt + 2) : '';

  useEffect(() => {
    if (!market.profile?.lastRunId) return;
    void fetch(`/api/intel/lot-detail?run=${market.profile.lastRunId}&publication=${encodeURIComponent(publication)}&lot=${encodeURIComponent(lotId)}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) setError(body.error ?? 'Lot not found');
        else setLot(body);
      });
  }, [market.profile, publication, lotId]);

  if (!market.profile) return <main className="page-shell">Loading.</main>;
  if (!market.profile.lastRunId) return <main className="page-shell">This market is not loaded yet.</main>;
  if (error) return <main className="page-shell"><pre className={styles.warn}>{error}</pre></main>;
  if (!lot) return <main className="page-shell">Loading.</main>;
  const shaped: MarketLot = {
    publicationNumber: String(lot.publicationNumber),
    lotId: (lot.lotId as string | null) ?? null,
    buyerName: (lot.buyerName as string | null) ?? null,
    winnerName: (lot.winnerName as string | null) ?? null,
    publicationDate: null,
    awardDate: (lot.awardDate as string | null) ?? null,
    contractEnd: (lot.contractEnd as string | null) ?? null,
    durationMonths: (lot.durationMonths as number | null) ?? null,
    valueEur: (lot.valueEur as number | null) ?? null,
    valueRaw: (lot.valueRaw as string | null) ?? null,
    valueValid: lot.valueValid === true,
    isFramework: (lot.isFramework as number | null) ?? null,
    alignmentOk: lot.alignmentOk === true,
    nTenders: (lot.nTenders as number | null) ?? null,
    cpv: (lot.cpv as string | null) ?? null,
    titleLot: (lot.titleLot as string | null) ?? null,
    titleProc: (lot.titleProc as string | null) ?? null,
    descriptionLot: (lot.descriptionLot as string | null) ?? null,
    descriptionProc: (lot.descriptionProc as string | null) ?? null,
    tedUrl: (lot.tedUrl as string | null) ?? null
  };
  return (
    <main className="page-shell">
      <p><Link href="/intel">Back</Link></p>
      <h1>{shaped.titleLot || shaped.titleProc || shaped.publicationNumber}</h1>
      <p>{shaped.descriptionLot || shaped.descriptionProc || 'not published'}</p>
      <p>Category: {assignedCategory(shaped, market.profile)}</p>
      <p>Winner: {shaped.alignmentOk ? shaped.winnerName || 'not published' : 'not published'}</p>
      <p>Bidders: {shaped.nTenders ?? 'not published'}</p>
      <p>Value status: {valueStatus(shaped)}</p>
      <p>End date: {knownEnd(shaped) ?? 'not published'}</p>
      <p>1 notice · 1 lot</p>
      <p>{shaped.tedUrl ? <a href={shaped.tedUrl}>TED notice</a> : 'TED notice: not published'}</p>
      <p>{lot.xmlUrl ? <a href={String(lot.xmlUrl)}>XML</a> : 'XML: not published'}</p>
      <p>
        <Thumbs lot={shaped} run={market.profile.lastRunId} onRate={market.rate} />
      </p>
      <RunLink run={market.profile.lastRunId} publication={publication} lot={lotId} />
    </main>
  );
}

function RunLink({ run, publication, lot }: { run: number | null; publication: string; lot: string }) {
  if (!run) return null;
  return <Link href={`/intel/setup?like=${encodeURIComponent(publication)}&lot=${encodeURIComponent(lot)}&run=${run}`}>Find more like this</Link>;
}

export function ComingScreen() {
  const market = useMarket();
  const [open, setOpen] = useState<OpenTender[]>([]);
  const [openError, setOpenError] = useState<string | null>(null);
  useEffect(() => {
    if (!market.profile) return;
    void fetch('/api/intel/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: market.profile.id })
    }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) setOpenError(body.error ?? 'TED search failed');
      else setOpen(body.tenders ?? []);
    });
  }, [market.profile]);
  if (!market.profile) return <main className="page-shell">Loading.</main>;
  const view = marketView(market.rows, market.profile);
  return (
    <main className="page-shell">
      <p><Link href="/intel">Back</Link></p>
      <h1>Coming up</h1>
      {openError ? <pre className={styles.warn}>{openError}</pre> : null}
      <p className={styles.note}>{view.notices} notices · {view.lots} lots</p>
      <div className={styles.tableWrap}>
        <table>
          <tbody>
            {view.ending.map((lot) => (
              <tr key={lotKey(lot.publicationNumber, lot.lotId)}>
                <td><Link href={`/intel/lot/${encodeURIComponent(`${lot.publicationNumber}__${lot.lotId ?? ''}`)}`}>{lot.titleLot || lot.titleProc || lot.publicationNumber}</Link></td>
                <td>{lot.end}</td>
                <td>{lot.tedUrl ? <a href={lot.tedUrl}>Notice</a> : 'not published'}</td>
                <td><button type="button" onClick={() => void market.rate(lot, true)}>Yes</button><button type="button" onClick={() => void market.rate(lot, false)}>No</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>Open tenders</h2>
      {open.map((tender) => (
        <p key={tender.publicationNumber}>{tender.tedUrl ? <a href={tender.tedUrl}>{tender.title || tender.publicationNumber}</a> : tender.title} · deadline {tender.deadline || 'not published'}</p>
      ))}
    </main>
  );
}

export function WinnersScreen() {
  const market = useMarket();
  if (!market.profile) return <main className="page-shell">Loading.</main>;
  const view = marketView(market.rows, market.profile);
  return (
    <main className="page-shell">
      <p><Link href="/intel">Back</Link></p>
      <h1>Who wins</h1>
      <p className={styles.note}>{view.notices} notices · {view.lots} lots</p>
      <div className={styles.tableWrap}>
        <table>
          <tbody>
            {view.winners.map((winner) => (
              <tr key={winner.name}>
                <td><Link href={`/intel/winner/${winner.name.split('/').map(encodeURIComponent).join('/')}`}>{winner.name}</Link></td>
                <td>{winner.contracts} contracts · {winner.lots} lots · {winner.notices} notices</td>
                <td>{winner.share == null ? 'not enough data' : `${winner.share}%`}</td>
                <td>{winner.mainCategory ?? 'not published'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}

export function BuyersScreen() {
  const market = useMarket();
  if (!market.profile) return <main className="page-shell">Loading.</main>;
  const view = marketView(market.rows, market.profile);
  return (
    <main className="page-shell">
      <p><Link href="/intel">Back</Link></p>
      <h1>Who buys</h1>
      <p className={styles.note}>{view.notices} notices · {view.lots} lots</p>
      <div className={styles.tableWrap}>
        <table>
          <tbody>
            {view.buyers.map((buyer) => (
              <tr key={buyer.name}>
                <td><Link href={`/intel/buyer/${buyer.name.split('/').map(encodeURIComponent).join('/')}`}>{buyer.name}</Link></td>
                <td>{buyer.contracts} contracts</td>
                <td>{buyer.lastAwardDate ?? 'not published'}</td>
                <td>{buyer.nextRenewal ?? 'not published'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}

export function SizeScreen() {
  const market = useMarket();
  if (!market.profile) return <main className="page-shell">Loading.</main>;
  const view = marketView(market.rows, market.profile);
  const sized = market.rows.filter((lot) => lot.alignmentOk && lot.valueEur != null && lot.isFramework === 0);
  return (
    <main className="page-shell">
      <p><Link href="/intel">Back</Link></p>
      <h1>Size and competition</h1>
      <p>p25 {figure(money(view.size.p25), view.size.lots)} · median {figure(money(view.size.p50), view.size.lots)} · p75 {figure(money(view.size.p75), view.size.lots)} · n={view.size.lots}</p>
      <p>Median bidders {figure(String(view.bidders.median ?? ''), view.bidders.lots)} · n={view.bidders.lots}</p>
      <p className={styles.note}>{view.size.notices} notices · {view.size.lots} lots</p>
      <div className={styles.tableWrap}>
        <table>
          <tbody>
            {sized.map((lot) => (
              <tr key={lotKey(lot.publicationNumber, lot.lotId)}>
                <td><Link href={`/intel/lot/${encodeURIComponent(`${lot.publicationNumber}__${lot.lotId ?? ''}`)}`}>{lot.titleLot || lot.titleProc || lot.publicationNumber}</Link></td>
                <td>{money(lot.valueEur)}</td>
                <td>{lot.nTenders ?? 'not published'}</td>
                <td><Link href={`/intel/setup?like=${encodeURIComponent(lot.publicationNumber)}&lot=${encodeURIComponent(lot.lotId ?? '')}&run=${market.profile?.lastRunId ?? ''}`}>Find more like this</Link></td>
                <td>{lot.tedUrl ? <a href={lot.tedUrl}>Notice</a> : 'not published'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
