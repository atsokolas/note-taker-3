import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.node';
import BookCover, { bookArtwork } from './BookCover';

// The cover is decorative, so compare its printed markup. Books.test.jsx
// covers the shelf button's accessible name and selection behavior.
const cover = (title, author) => new DOMParser().parseFromString(
  renderToStaticMarkup(<BookCover title={title} author={author} />), 'text/html'
).body.firstElementChild;
const print = element => element.querySelector('svg').innerHTML;
const cloth = element => element.style.getPropertyValue('--cloth');

test('books from different subjects have distinct locally drawn prints', () => {
  const titles = [
    'Orbits', 'Seeing', 'Glaciers', 'Trees', 'Cities', 'Memories', 'Shadows', 'Islands',
    'Poetry', 'Markets', 'Algorithms', 'Journeys'
  ];
  expect(new Set(titles.map(title => bookArtwork(title).motif)).size).toBe(titles.length);
  const prints = titles.map(title => print(cover(title)));
  expect(new Set(prints).size).toBe(titles.length);
});

test('whole words select the illustration without stray matches inside other words', () => {
  expect(bookArtwork('The Practice of Law').motif).toBe(bookArtwork('Justice').motif);
  expect(bookArtwork('The Art of Research').motif).toBe(bookArtwork('Poetry').motif);
  expect(bookArtwork('Starting a Garden').motif).toBe(bookArtwork('Leaves').motif);
});

test('related titles keep their subject while the engraving and binding change', () => {
  const first = cover('The Last Moon');
  const second = cover('Distant Moons');
  expect(bookArtwork('The Last Moon').motif).toBe(bookArtwork('Distant Moons').motif);
  expect(print(first)).not.toEqual(print(second));
  expect(cloth(first)).not.toEqual(cloth(second));
});

test('a title without keywords keeps its art when reimported or opened without author details', () => {
  const first = cover('  Café   Azul ', 'A. Reader');
  const second = cover('CAFE\u0301 AZUL');
  expect(print(first)).toEqual(print(second));
  expect(first.style.cssText).toEqual(second.style.cssText);
  expect(first.getAttribute('aria-hidden')).toBe('true');
  expect(first.querySelector('path')).not.toBeNull();
  expect(first.querySelector('image, img')).toBeNull();
});

test('the decorative title handles blank records, wide glyphs and unusually long subtitles', () => {
  expect(cover('   ').textContent).toBe('Untitled book');
  expect(cover('百年孤独的故事和一个现代社会的传奇小说之旅').firstElementChild.dataset.length).toBe('long');
  expect(cover('The Lighthouse: A Journey Across Three Oceans in Search of the Last Lightkeepers').textContent)
    .toBe('The Lighthouse');
});

test('a shelf of titles about one subject never cycles back to the same drawing', () => {
  const titles = Array.from({ length: 100 }, (_, i) => `Moon atlas, volume ${i}`);
  expect(new Set(titles.map(t => print(cover(t)))).size).toBe(titles.length);
  // These suffixes collide in the old base-31 title hash.
  const first = cover('Moon an');
  const second = cover('Moon c0');
  expect(cloth(first)).toBe(cloth(second));
  expect(print(first)).not.toEqual(print(second));
});
