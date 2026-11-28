import { renderArticleContentWithHighlights } from './highlightMarkup';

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
