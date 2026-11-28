import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getLentBook } from '../api/imports';
/* Books first: its stylesheets come before the desk's everywhere else, and
   a lent copy that loaded them the other way round fails the build. */
import { Colophon, Spine } from './Books';
import { BookPages } from '../components/reader/BookDesk.jsx';
import { isEarlier, readingSince } from '../components/reader/bookDesk';
import useSeoMetadata from '../hooks/useSeoMetadata';
import PublicShareUnavailable from '../components/PublicShareUnavailable';

/* A book someone lent you: their copy, read without an account. Their marks
   under the pages they made them on, their own words beside the book's,
   earlier readings in fainter ink, and the sentence they kept when they
   finished it. Nothing here can be changed; taking it back closes the link. */
export default function LentBook() {
  const { slug = '' } = useParams();
  const [book, setBook] = useState();

  useEffect(() => {
    let cancelled = false;
    setBook(undefined);
    getLentBook(slug)
      .then(found => { if (!cancelled) setBook(found ?? null); })
      .catch(() => { if (!cancelled) setBook(null); });
    return () => { cancelled = true; };
  }, [slug]);

  useSeoMetadata({
    title: book ? `${book.title}, a lent copy · Noeis` : 'Noeis',
    description: book?.closingLine || 'A book lent to you, with what its reader marked in it.',
    canonicalPath: `/share/books/${slug}`,
    robots: 'noindex,nofollow'
  });

  if (!book) {
    return (
      <main className="books books--one" aria-busy={book === undefined}>
        {book === undefined
          ? <p className="books__quiet" role="status">Opening the book…</p>
          : <PublicShareUnavailable>This book is not lent any more.</PublicShareUnavailable>}
      </main>
    );
  }
  const since = readingSince(book);
  return (
    <main className="books books--one" aria-labelledby="book-title">
      <header className="books__head">
        <p className="books__author">{['A copy lent to you', book.author].filter(Boolean).join(' · ')}</p>
        <h1 id="book-title">{book.title}</h1>
      </header>
      <Spine marks={book.marks} since={since} />
      <section className="book-desk" aria-label="What they marked">
        <BookPages marks={book.marks} since={since} />
      </section>
      {book.finishedOn ? (
        <Colophon
          book={book}
          marks={book.marks.filter(mark => !isEarlier(mark, since))}
          whose="their"
          line={book.closingLine ? <blockquote>{book.closingLine}</blockquote> : null}
        />
      ) : <p className="books__quiet">They are still reading it.</p>}
      <p className="books__quiet">Kept in <Link to="/">Noeis</Link>, where you type a line as you read.</p>
    </main>
  );
}
