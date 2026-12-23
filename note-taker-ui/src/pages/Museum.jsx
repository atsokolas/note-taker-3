import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { readMuseum } from '../api/museum';
import MuseumShelf from '../components/forum/MuseumShelf';
import MuseumWall from '../components/museum/MuseumWall';
import { museumPath } from '../components/museum/museumModel';
import useSeoMetadata from '../hooks/useSeoMetadata';
import PublicShareUnavailable from '../components/PublicShareUnavailable';

/* Someone's museum, read without an account. Every piece has its own address,
   so a link to one piece opens straight into its case. Opening a piece from
   the wall is a step forward; walking the case and closing it are not. */
export default function Museum() {
  const { handle = '', accession = '' } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [museum, setMuseum] = useState();

  useEffect(() => {
    let live = true;
    setMuseum(undefined);
    readMuseum(handle)
      .then(found => { if (live) setMuseum(found ?? null); })
      .catch(() => { if (live) setMuseum(null); });
    return () => { live = false; };
  }, [handle]);

  const piece = museum?.pieces.find(hung => hung.accession === accession);
  useSeoMetadata({
    title: museum ? [piece?.title, museum.name || handle, 'Noeis Museum'].filter(Boolean).join(' · ') : 'Noeis',
    description: piece?.why || museum?.intro || 'The pieces that shaped how someone thinks, and why each one is there.',
    canonicalPath: museumPath(handle, accession)
  });

  if (!museum) {
    return (
      <main className="museum-page museum" aria-busy={museum === undefined}>
        {museum === undefined
          ? <p className="museum-empty" role="status">Opening the museum…</p>
          : <PublicShareUnavailable>This museum is closed.</PublicShareUnavailable>}
      </main>
    );
  }
  return (
    <main className="museum-page">
      <MuseumWall
        museum={museum}
        portrait
        returnLink={!accession && state?.forumBack && <button type="button" onClick={() => navigate(-1)}>← {state.forumBack}</button>}
        open={accession}
        onOpen={next => navigate(museumPath(handle, next), { replace: Boolean(accession) })}
      >
        {!accession && <MuseumShelf handle={handle} />}
      </MuseumWall>
    </main>
  );
}
