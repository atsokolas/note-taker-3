/* A PDF keeps no paragraphs, only words placed on a page, so they are read
   back from the page: a line is text on one baseline, a paragraph ends where
   the next line drops further than a line's height or changes size, and lines
   set larger than the body are headings. A bare number on its own line is a
   page number. Without a title in its metadata, the first heading names it.
   Every way a PDF enters Noeis (a file, a link) reads it here, so a PDF is
   always kept as its text. */

const pdfjs = () => import('pdfjs-dist/legacy/build/pdf.mjs');

const tidy = (value = '') => String(value ?? '').replace(/\s+/g, ' ').trim();
const sameWords = (value = '') => tidy(value).toLowerCase();

const pdfLines = async (page) => {
  const lines = [];
  (await page.getTextContent()).items.forEach(({ str, transform: [, , , size, , y] }) => {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.y - y) < 1) {
      line.text += str;
      line.size = Math.max(line.size, str.trim() ? size : 0);
    } else {
      lines.push({ text: str, size: str.trim() ? size : 0, y });
    }
  });
  return lines.map(line => ({ ...line, text: tidy(line.text) })).filter(line => line.text && !/^\d+$/.test(line.text));
};

const pdfBlocks = (pages) => {
  const sizes = new Map();
  pages.flat().forEach(({ text, size }) => sizes.set(size, (sizes.get(size) || 0) + text.length));
  const body = [...sizes].sort((a, b) => b[1] - a[1])[0][0];
  const blocks = [];
  pages.forEach((lines) => {
    lines.forEach((line, index) => {
      const previous = index ? lines[index - 1] : null;
      const block = blocks[blocks.length - 1];
      const heading = line.size > body * 1.2;
      const continues = previous
        ? previous.size === line.size && previous.y > line.y && previous.y - line.y < line.size * 1.6
        // A sentence left unfinished at the foot of a page goes on over the leaf.
        : block && !block.heading && !heading && !/[.!?:"”’)]$/.test(block.text);
      if (!continues) {
        blocks.push({ heading, text: line.text });
      } else if (/\p{L}-$/u.test(block.text) && /^\p{Ll}/u.test(line.text)) {
        // A word the layout broke across two lines is one word again.
        block.text = block.text.slice(0, -1) + line.text;
      } else {
        block.text += ` ${line.text}`;
      }
    });
  });
  return blocks;
};

/** @returns {Promise<{ title: string, author: string, blocks: { heading: boolean, text: string }[] } | null>} null when damaged, locked or without text */
const readPdf = async (buffer) => {
  const { getDocument } = await pdfjs();
  const loading = getDocument({ data: new Uint8Array(buffer), verbosity: 0 });
  try {
    const pdf = await loading.promise;
    const { info = {} } = await pdf.getMetadata();
    const meta = /** @type {{ Title?: string, Author?: string }} */ (info);
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number += 1) pages.push(await pdfLines(await pdf.getPage(number)));
    if (!pages.flat().length) return null;
    const blocks = pdfBlocks(pages);
    const title = tidy(meta.Title) || blocks.find(block => block.heading)?.text || '';
    if (blocks[0].heading && sameWords(blocks[0].text) === sameWords(title)) blocks.shift();
    return { title, author: tidy(meta.Author), blocks };
  } catch (_error) {
    return null;
  } finally {
    await loading.destroy();
  }
};

const isPdf = (buffer) => Buffer.isBuffer(buffer) && buffer.subarray(0, 5).toString('latin1') === '%PDF-';
const PDF_TYPE = /^application\/pdf(?:\s*;|\s*$)/i;
// A paper runs larger than a web page; the text it yields is small.
const PDF_MAX_BYTES = 10 * 1024 * 1024;
/** A PDF as text with a blank line between blocks, the shape page text takes. */
const pdfParagraphs = ({ blocks }) => blocks.map(block => block.text).join('\n\n');

module.exports = { readPdf, isPdf, pdfParagraphs, PDF_TYPE, PDF_MAX_BYTES };
