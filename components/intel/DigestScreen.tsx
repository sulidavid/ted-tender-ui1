'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { Digest, DigestItem } from '@/lib/intel/digest';
import { ACTIVE_PROFILE_KEY, type DigestChoice } from '@/lib/intel/profile-types';
import styles from '@/app/intel/intel.module.css';

export default function DigestScreen() {
  const [digest, setDigest] = useState<Digest | null>(null);
  const [choices, setChoices] = useState<Record<string, DigestChoice>>({});
  const [error, setError] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);

  useEffect(() => {
    const id = window.localStorage.getItem(ACTIVE_PROFILE_KEY);
    setProfileId(id);
    if (!id) return;
    void fetch(`/api/intel/digest?profile=${encodeURIComponent(id)}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) setError(typeof body.error === 'string' ? body.error : 'The digest could not be built.');
        else {
          setDigest(body.digest);
          setChoices(body.choices ?? {});
        }
      });
  }, []);

  async function choose(item: DigestItem, choice: DigestChoice) {
    if (!profileId) return;
    const response = await fetch('/api/intel/digest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId, key: item.key, choice })
    });
    const body = await response.json();
    if (response.ok) setChoices(body.choices ?? {});
    else setError(body.error ?? 'The choice was not saved.');
  }

  function list(title: string, items: DigestItem[]) {
    return (
      <section className="panel">
        <h2>{title}</h2>
        {items.length ? items.map((item) => (
          <p key={`${item.kind}-${item.key}`}>
            <Link href={`/intel/lot/${encodeURIComponent(`${item.publicationNumber}__${item.lotId ?? ''}`)}`}>{item.title || item.publicationNumber}</Link>
            {' '}{item.buyer || 'not published'} · {item.winner || 'not published'} · {item.date || 'not published'}
            {' '}{item.tedUrl ? <a href={item.tedUrl}>Notice</a> : null}
            {' '}<button type="button" onClick={() => void choose(item, 'bid')}>Bid</button>
            <button type="button" onClick={() => void choose(item, 'watch')}>Watch</button>
            <button type="button" onClick={() => void choose(item, 'skip')}>Skip</button>
            {choices[item.key] ? ` · ${choices[item.key]}` : ''}
          </p>
        )) : <p>None in this window.</p>}
      </section>
    );
  }

  return (
    <main className="page-shell">
      <p><Link href="/intel">Back</Link></p>
      <h1>Weekly digest</h1>
      {error ? <pre className={styles.warn}>{error}</pre> : null}
      {digest ? <p className={styles.note}>Since {digest.since}. Nothing is emailed.</p> : error ? null : <p>Loading.</p>}
      {digest ? list('New open tenders', digest.openTenders) : null}
      {digest ? list('Contracts ending in the next 6 months', digest.ending) : null}
      {digest ? list('New awards to the top 5 winners', digest.newAwards) : null}
    </main>
  );
}
