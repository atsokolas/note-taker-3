import { buildTextSnapshot, renderArticleContentWithHighlights } from './highlightMarkup';

describe('renderArticleContentWithHighlights', () => {
  it('restores a highlight that spans mixed formatting nodes', () => {
    const html = renderArticleContentWithHighlights(
      {
        content: '<article><p>Hello <strong>bold</strong> normal text.</p></article>',
        url: 'https://example.com/article'
      },
      [{
        _id: 'h-1',
        text: 'bold normal',
        color: '#bde0fe',
        anchor: {
          text: 'bold normal',
          prefix: 'Hello ',
          suffix: ' text.',
          startOffsetApprox: 6
        }
      }]
    );

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const marks = [...doc.querySelectorAll('mark[data-highlight-id="highlight-h-1"]')];

    expect(marks).toHaveLength(2);
    expect(marks.map(mark => mark.textContent).join(' ').replace(/\s+/g, ' ').trim()).toBe('bold normal');
    marks.forEach(mark => {
      expect(mark.style.backgroundColor).toBe('rgb(189, 224, 254)');
    });
  });

  it('demotes imported article h1 tags so the reader header can own the page title', () => {
    const html = renderArticleContentWithHighlights(
      {
        content: '<h1>Original title</h1><p>Body copy.</p>',
        url: 'https://example.com/article'
      },
      []
    );

    const doc = new DOMParser().parseFromString(html, 'text/html');

    expect(doc.querySelector('h1')).toBeNull();
    expect(doc.querySelector('h2')?.textContent).toBe('Original title');
  });

  it('falls back to article text matching when no anchor exists', () => {
    const html = renderArticleContentWithHighlights(
      {
        content: '<p>Alpha beta gamma.</p>',
        url: 'https://example.com/article'
      },
      [{
        _id: 'h-2',
        text: 'beta gamma'
      }]
    );

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const marks = [...doc.querySelectorAll('mark[data-highlight-id="highlight-h-2"]')];

    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe('beta gamma');
  });

  it('cites the anchored occurrence when identical words appear twice', () => {
    const article = {
      content: '<p>Early: Same words.</p><p>Later: Same words.</p>',
      url: 'https://example.com/article'
    };
    const highlight = { _id: 'h', text: 'Same words.' };
    const ambiguous = renderArticleContentWithHighlights(article, [highlight], 'h');
    expect(ambiguous).not.toContain('data-highlight-id');

    const anchor = { text: highlight.text, prefix: 'Later: ', suffix: '', startOffsetApprox: 0 };
    const exact = renderArticleContentWithHighlights(article, [{ ...highlight, anchor }], 'h');
    const doc = new DOMParser().parseFromString(exact, 'text/html');
    expect(doc.querySelectorAll('p')[1].querySelector('mark[data-highlight-id="highlight-h"]')?.textContent).toBe(highlight.text);
  });

  it('checks the saved context before trusting a repeated quote at the old offset', () => {
    const article = { content: '<p>First: river east.</p><p>Later: river west.</p>' };
    const anchor = { text: 'river', prefix: 'Later: ', suffix: ' west.', startOffsetApprox: 7 };
    for (const focus of ['', 'river']) {
      const html = renderArticleContentWithHighlights(article, [{ _id: 'river', anchor }], focus);
      const doc = new DOMParser().parseFromString(html, 'text/html');
      expect(doc.querySelector('mark').parentElement.textContent).toBe('Later: river west.');
    }
  });

  it('keeps the first ink on overlaps and fills gaps across formatting in either direction', () => {
    const article = { content: '<p>ab<em>cdef</em>ghij</p>' };
    const html = renderArticleContentWithHighlights(article, [
      { _id: 'right', text: 'gh', color: '#abcdef' },
      { _id: 'left', text: 'cd' },
      { _id: 'inside', text: 'd' },
      { _id: 'outer', text: 'bcdefghi', opens: 6 },
      { _id: 'duplicate', text: 'bcdefghi' }
    ]);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.body.textContent).toBe('abcdefghij');
    expect(doc.querySelector('mark mark')).toBeNull();
    expect([...doc.querySelectorAll('mark')].map(mark => [mark.dataset.highlightId, mark.textContent])).toEqual([
      ['highlight-outer', 'b'], ['highlight-left', 'cd'], ['highlight-outer', 'ef'],
      ['highlight-right', 'gh'], ['highlight-outer', 'i']
    ]);
    expect(doc.querySelectorAll('[data-ink="3"]')).toHaveLength(3);
    expect(doc.querySelector('[data-highlight-id="highlight-right"]').style.getPropertyValue('--highlight-color')).toBe('#abcdef');
  });

  it('walks the source text once for 200 highlights, including stale and missing anchors', () => {
    const words = Array.from({ length: 200 }, (_, i) => 'word' + String(i).padStart(3, '0'));
    const article = { content: '<p>' + words.join(' ') + '</p>' };
    const highlights = words.map((text, i) => ({
      _id: String(i), text,
      anchor: i % 3 ? { text, startOffsetApprox: i % 3 === 1 ? 0 : i * 8 } : null
    }));
    const walker = jest.spyOn(document, 'createTreeWalker');
    try {
      const html = renderArticleContentWithHighlights(article, highlights.reverse());
      const walks = walker.mock.calls.filter(([, show]) => show === NodeFilter.SHOW_TEXT);
      expect(walks).toHaveLength(1);
      const doc = new DOMParser().parseFromString(html, 'text/html');
      expect([...doc.querySelectorAll('mark')].map(mark => mark.textContent)).toEqual(words);
    } finally {
      walker.mockRestore();
    }
  });

  it('excludes controls nested in or around the source when mapping offsets', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>one<span data-reader-control><b>skip</b></span>two</p>';
    expect(buildTextSnapshot(root).fullText).toBe('onetwo');
    expect(buildTextSnapshot(root.querySelector('b')).fullText).toBe('');
  });

  it('inks a new highlight in the warm pen when no colour was stored', () => {
    const html = renderArticleContentWithHighlights(
      {
        content: '<p>Alpha beta gamma.</p>',
        url: 'https://example.com/article'
      },
      [{
        _id: 'h-warm',
        text: 'beta'
      }]
    );

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const mark = doc.querySelector('mark[data-highlight-id="highlight-h-warm"]');
    expect(mark.style.getPropertyValue('--highlight-color')).toBe('#f6e27a');
    expect(mark.style.backgroundColor).toBe('rgb(246, 226, 122)');
  });

  it('removes imported template syntax while preserving the article body', () => {
    const html = renderArticleContentWithHighlights({
      content: [
        '<p>URL: https://example.com/story</p>',
        '<p>Thought and Opinion</p>',
        '<p>Read Caption</p>',
        '<p>[[Margin of Safety]] ( attr(href) ) protects against mistakes.</p>'
      ].join(''),
      url: 'https://example.com/story'
    });

    const text = new DOMParser().parseFromString(html, 'text/html').body.textContent;
    expect(text).toContain('Margin of Safety protects against mistakes.');
    expect(text).not.toMatch(/attr\(href\)|Read Caption|Thought and Opinion|URL:/i);
  });
  it('keeps the paragraphs of pasted text and drops a first line that repeats the title', () => {
    const html = renderArticleContentWithHighlights(
      {
        title: 'Why checklists beat expertise',
        content: 'Why checklists beat expertise\n\nIn fields where <failure> costs lives,\nprocedure helps.\n\nJudgment still matters.',
        url: 'import://manual/1'
      },
      [{ _id: 'h-3', text: 'Judgment still' }]
    );

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const paragraphs = [...doc.querySelectorAll('p')];

    expect(paragraphs.map(p => p.textContent)).toEqual([
      'In fields where <failure> costs lives,procedure helps.',
      'Judgment still matters.'
    ]);
    expect(paragraphs[0].querySelector('br')).not.toBeNull();
    expect(doc.querySelector('mark[data-highlight-id="highlight-h-3"]')?.textContent).toBe('Judgment still');
  });
});

describe('a saved page with script in it', () => {
  it('keeps the prose and drops handlers, scripts and javascript: links', () => {
    const html = renderArticleContentWithHighlights({
      url: 'https://example.com/post',
      content: '<p>Hello</p><img src="x" onerror="alert(1)"><a href="javascript:alert(2)">go</a><script>alert(3)</script><iframe srcdoc="<script>alert(4)</script>"></iframe><svg><animate onbegin="alert(5)"/></svg>'
    });
    expect(html).toContain('<p>Hello</p>');
    expect(html).not.toMatch(/onerror|onbegin|javascript:|<script|srcdoc|alert/);
  });

  it('keeps an embedded video', () => {
    const html = renderArticleContentWithHighlights({
      url: 'https://example.com/post',
      content: '<p>Watch</p><iframe src="https://www.youtube.com/embed/abc" allowfullscreen></iframe>'
    });
    expect(html).toContain('src="https://www.youtube.com/embed/abc"');
  });
});
