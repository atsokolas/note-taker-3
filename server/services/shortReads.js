const pages = require('../data/starterPacks.json').flatMap(pack => pack.pages);

// Only the six headings travel with an empty Home. A chosen piece is copied
// from the same cited text as its wiki page, without adopting a whole pack.
const shelf = [
  ['Anchoring', 'Why the first number sticks', 'Psychology'],
  ['Context Windows', 'What AI misses in the middle', 'Artificial intelligence'],
  ['Inversion', 'The art of thinking backwards', 'Mental models'],
  ['Base Rates', 'When a good story beats the odds', 'Psychology'],
  ['Evals', 'What an AI score really tells you', 'Artificial intelligence'],
  ['Incentives', 'How to slow down a night shift', 'Mental models']
].flatMap(([id, title, topic]) => {
  const page = pages.find(item => item.title === id);
  if (!page?.paragraphs.length || !page.sources.length) return [];
  const minutes = Math.ceil(page.paragraphs.join(' ').split(/\s+/).length / 230);
  return [{ id, title, topic, minutes }];
});

const shortRead = id => {
  const item = shelf.find(read => read.id === id);
  if (!item) return null;
  const { paragraphs, sources } = pages.find(page => page.title === id);
  const body = paragraphs.map(text => text.replace(/\{([\d, ]+)\}/g, ' [$1]'));
  const references = sources.map(({ title, url }, index) => '[' + (index + 1) + '] ' + title + '\n' + url);
  return {
    title: item.title, author: 'Noeis', sourceLabel: 'From the Library',
    url: 'import://noeis/' + encodeURIComponent(id),
    content: [...body, 'Sources', ...references].join('\n\n')
  };
};

module.exports = { shelf, shortRead };
