// node:test, not jest: pdf.js is an ES module, which jest's require cannot load.
const test = require('node:test');
const assert = require('node:assert/strict');
const PDFDocument = require('pdfkit');
const { fetchReadableArticle } = require('../readableArticle');

const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];
const paper = () => new Promise((resolve) => {
  const doc = new PDFDocument({ info: { Title: 'A linked paper' } });
  const chunks = [];
  doc.on('data', chunk => chunks.push(chunk)).on('end', () => resolve(Buffer.concat(chunks)));
  doc.text('The finding, in a sentence.');
  doc.end();
});
const served = body => async () => new Response(body, { headers: { 'content-type': 'application/pdf' } });

test('a linked PDF is kept as its words, and one that will not open is not kept at all', async () => {
  const read = await fetchReadableArticle({ url: 'https://example.com/paper.pdf', lookup: publicLookup, fetchImpl: served(await paper()) });
  assert.equal(read.ok, true);
  assert.equal(read.title, 'A linked paper');
  assert.equal(read.content, 'The finding, in a sentence.');
  const broken = await fetchReadableArticle({ url: 'https://example.com/broken.pdf', lookup: publicLookup, fetchImpl: served('%PDF-1.7') });
  assert.equal(broken.ok, false);
});
