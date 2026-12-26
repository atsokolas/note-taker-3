import React, { useEffect, useState } from 'react';
import { breakSeal, sealArticle } from '../../api/articleReadingState';
import './sealed-guess.css';

/* The sealed guess at the foot of a piece. When you first opened it, Noeis
   sealed the lines it expected you to mark. Break the seal when you finish:
   the guesses are drawn in pencil in the text, and every line you marked
   that it did not see coming is named. */
const PENCIL = 'noeis-sealed-guess';

const whenOf = (at) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const verdictOf = ({ guesses, surprises }) => {
  const hits = guesses.filter(guess => guess.hit).length;
  if (!hits && !surprises.length) return `You marked nothing here. It guessed ${guesses.length} lines.`;
  if (!surprises.length) return `It knew you: ${hits} of ${guesses.length}.`;
  return `It knew ${hits} of ${guesses.length}. What it didn’t see coming is where you’re changing.`;
};

// A guess as a range in the text, matched with whitespace and curly quotes set aside.
const plainChar = (c) => (/\s/.test(c) ? ' ' : c.replace(/[\u2018\u2019]/, "'").replace(/[\u201c\u201d]/, '"'));
const rangeOf = (root, line) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = '';
  const at = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (let i = 0; i < node.nodeValue.length; i += 1) {
      const c = plainChar(node.nodeValue[i]);
      if (c === ' ' && (!text || text.endsWith(' '))) continue;
      text += c;
      at.push([node, i]);
    }
  }
  const start = text.indexOf(line);
  if (start < 0) return null;
  const range = document.createRange();
  const [endNode, endOffset] = at[start + line.length - 1];
  range.setStart(...at[start]);
  range.setEnd(endNode, endOffset + 1);
  return range;
};

const SealedGuess = ({ articleId, contentRef, layoutKey = '', hidden = false }) => {
  const [seal, setSeal] = useState(null);

  useEffect(() => {
    let live = true;
    setSeal(null);
    if (articleId) sealArticle(articleId).then(found => { if (live) setSeal(found); }).catch(() => {});
    return () => { live = false; };
  }, [articleId]);

  const guesses = seal?.guesses;
  useEffect(() => {
    const root = contentRef.current;
    if (!guesses || !root || hidden || !window.CSS?.highlights) return undefined;
    const ranges = guesses.map(guess => rangeOf(root, guess.text)).filter(Boolean);
    window.CSS.highlights.set(PENCIL, new window.Highlight(...ranges));
    return () => window.CSS.highlights.delete(PENCIL);
  }, [guesses, contentRef, layoutKey, hidden]);

  if (hidden || !seal) return null;
  const open = () => breakSeal(articleId).then(setSeal).catch(() => {});

  if (!seal.openedAt) {
    return (
      <section className="sealed-guess" aria-label="Sealed guess">
        <button type="button" className="sealed-guess__knot" onClick={open} aria-label="Break the seal"><span /></button>
        <p>
          <strong>Sealed {whenOf(seal.sealedAt)}, when you first opened this.</strong>
          The lines it thinks you’ll mark. Break it when you finish.
        </p>
        <button type="button" className="sealed-guess__break" onClick={open}>Break the seal</button>
      </section>
    );
  }
  return (
    <section className="sealed-guess is-open" aria-label="Sealed guess">
      <span className="sealed-guess__knot" aria-hidden="true"><span /></span>
      <div>
        <p><strong>{verdictOf(seal)}</strong></p>
        <ul>
          {seal.guesses.map(guess => (
            <li key={guess.text} className={guess.hit ? 'is-hit' : 'is-guess'}>
              <span>{guess.hit ? 'It guessed this' : 'It thought you’d mark this'}</span> “{guess.text}”
            </li>
          ))}
          {seal.surprises.map(line => (
            <li key={line} className="is-surprise"><span>It didn’t see this coming</span> “{line}”</li>
          ))}
        </ul>
        {seal.surprisesThisYear ? <p className="sealed-guess__year">Lines you’ve surprised it with this year: {seal.surprisesThisYear}</p> : null}
      </div>
    </section>
  );
};

export default SealedGuess;
