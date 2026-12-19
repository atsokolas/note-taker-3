export const READWISE_TOKEN_URL = 'https://readwise.io/access_token';

/* A pasted passage is named by how it begins: its headline when the first line
   stands alone, else its first sentence. "Pasted text" twice in a row tells a
   reader nothing about which is which. */
export const passageTitle = (prose = '', max = 60) => {
  const text = String(prose || '').trim();
  const headline = text.match(/^([^\n]+)\n[ \t]*\n/)?.[1].trim();
  const first = headline && !/[.,;:!?]$/.test(headline)
    ? headline
    : text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s/)[0];
  if (first.length <= max) return first.replace(/[.!?]$/, '');
  const cut = first.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : max).replace(/[,;:]$/, '')}…`;
};

export const readwiseReceipt = ({ importedHighlights = 0, importedArticles = 0, importedArticleIds } = {}) => {
  if (!importedHighlights && !importedArticles) return 'Readwise is connected. Nothing new came in.';
  const highlights = `${importedHighlights} ${importedHighlights === 1 ? 'highlight' : 'highlights'}`;
  const count = importedArticleIds?.length || importedArticles;
  const sources = `${count} ${count === 1 ? 'source' : 'sources'}`;
  if (!count || !importedHighlights) return (count ? sources : highlights) + ' came in from Readwise.';
  return `${highlights} from ${sources} came in from Readwise.`;
};

/* When a passage was saved, as a reader says it. */
export const savedOn = (value, now = new Date()) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  const sameYear = date.getFullYear() === now.getFullYear();
  return `saved ${date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' })
  })}`;
};
