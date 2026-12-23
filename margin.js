/* The margin.
 *
 * Woken on a page only when the reader presses the Noeis button there, never
 * by visiting it. From then until the page closes, a selection offers Mark,
 * and a marked passage gets a note in the margin beside it: where it can go
 * (a notebook entry, the Partner, a view of your own), and what you already
 * hold that it bears on. After a fresh save it also says, once, if the piece
 * pushes against a view you hold.
 *
 * Everything here lives in a closed shadow root, so the page's styles cannot
 * reach it and its styles cannot leak into the page. The marks themselves are
 * the one thing drawn into the page, as <noeis-mark>, which no site styles. */
(() => {
  if (window.__noeisMargin) return;
  window.__noeisMargin = true;

  const APP = 'https://www.noeis.io';
  const LISTEN_MS = 45000;
  const LISTEN_EVERY_MS = 3000;
  const CARD_INSET = 16;
  const CARD_GAP = 12;
  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|INPUT|SELECT)$/;

  const api = (path, { method = 'GET', body } = {}) => chrome.runtime.sendMessage({ type: 'api', path, method, body })
    .then((reply) => {
      if (!reply?.ok) throw new Error(reply?.error || 'Noeis could not be reached. Try again in a moment.');
      return reply.data;
    });

  const h = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    Object.entries(props).forEach(([name, value]) => {
      if (name === 'on') Object.entries(value).forEach(([event, run]) => node.addEventListener(event, run));
      else if (value === true) node.setAttribute(name, '');
      else if (value || value === 0) node.setAttribute(name, value);
    });
    node.append(...children.flat().filter(child => child || child === 0));
    return node;
  };
  const link = (href, text) => h('a', { href, target: '_blank', rel: 'noreferrer' }, text);
  const onDay = value => (value ? new Date(value).toLocaleDateString(undefined, { month: 'long', day: 'numeric' }) : '');
  const sentence = text => String(text || '').trim().replace(/[.\s]+$/, '');

  let article = null;
  let markColor = 'rgba(177, 134, 46, 0.26)';
  let entries = null;
  const passages = new WeakMap();

  /* The host and its card */

  const host = h('noeis-margin', { style: 'all: initial; position: absolute; top: 0; left: 0; z-index: 2147483647;' });
  const shadow = host.attachShadow({ mode: 'closed' });
  const pill = h('button', { class: 'pill', type: 'button', hidden: true }, 'Mark');
  const card = h('aside', { class: 'card', hidden: true, 'aria-live': 'polite' });
  shadow.append(h('style', {}, STYLE()), pill, card);
  document.documentElement.append(host);

  const place = (node, x, y) => {
    node.style.left = `${Math.max(8, x)}px`;
    node.style.top = `${Math.max(8, y)}px`;
  };

  let anchors = [];
  const close = () => {
    const restore = shadow.activeElement && card.contains(shadow.activeElement);
    card.hidden = true;
    if (restore) anchors[0]?.focus({ preventScroll: true });
  };

  const positionCard = (opening = false) => {
    if (card.hidden) return;
    const mark = anchors[0];
    const anchored = Boolean(mark?.isConnected);
    card.classList.toggle('is-fixed', !anchored);
    card.classList.remove('is-above');
    card.style.maxHeight = '';
    const column = anchored && (mark.closest('p, li, blockquote, figure, pre, h1, h2, h3, h4') || mark).getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    const width = card.offsetWidth;
    const compact = anchored && clientWidth - column.right < width + CARD_GAP + CARD_INSET;
    const changed = opening || card.classList.contains('is-compact') !== compact;
    card.classList.toggle('is-compact', compact);
    if (changed) {
      const actions = card.querySelector('.mark-actions');
      if (actions) {
        actions.hidden = compact && (opening || !actions.contains(shadow.activeElement));
        card.querySelector('.card-toggle').setAttribute('aria-expanded', String(!actions.hidden));
      }
    }
    if (!anchored) {
      card.style.top = card.style.left = '';
      return;
    }

    const rect = mark.getBoundingClientRect();
    if (!compact) {
      place(card, scrollX + column.right + CARD_GAP, scrollY + rect.top - CARD_GAP);
      return;
    }

    const end = anchors.at(-1).getBoundingClientRect();
    const before = rect.top - CARD_GAP - CARD_INSET;
    const after = clientHeight - end.bottom - CARD_GAP - CARD_INSET;
    const above = before > after;
    const room = Math.max(before, after);
    const minimum = card.firstElementChild.offsetHeight + CARD_GAP;
    if (opening && room < minimum && end.bottom > clientHeight / 2) {
      window.scrollBy({ top: end.bottom - clientHeight / 2, behavior: 'instant' });
      positionCard();
      return;
    }
    card.classList.toggle('is-above', above);
    card.style.maxHeight = `${Math.max(minimum, Math.min(room, clientHeight - 2 * CARD_INSET))}px`;
    place(card, scrollX + Math.min(column.left, clientWidth - width - CARD_INSET), scrollY + (above ? rect.top - CARD_GAP : end.bottom + CARD_GAP));
  };

  const showCard = (marks, title, children, disclose = false) => {
    anchors = marks || [];
    const panel = disclose ? h('div', { class: 'mark-actions', id: 'mark-actions', hidden: true }, children) : null;
    const toggle = panel && h('button', {
      type: 'button', class: 'card-toggle', 'aria-controls': panel.id, 'aria-expanded': 'false',
      on: { click: () => {
        panel.hidden = !panel.hidden;
        toggle.setAttribute('aria-expanded', String(!panel.hidden));
        positionCard();
      } }
    }, 'Actions');
    const closeButton = h('button', { type: 'button', class: 'close', 'aria-label': 'Close', on: { click: close } }, '×');
    const header = h('header', {}, h('span', { class: 'kicker' }, title), h('div', { class: 'card-controls' }, toggle, closeButton));
    card.replaceChildren(header, ...(panel ? [panel] : children));
    card.hidden = false;
    positionCard(true);
    card.classList.remove('is-arriving');
    void card.offsetWidth;
    card.classList.add('is-arriving');
  };
  window.addEventListener('resize', () => positionCard());

  /* Marks, drawn into the page */

  const textNodes = (within, accept = () => true) => {
    const walker = document.createTreeWalker(within, NodeFilter.SHOW_TEXT, {
      acceptNode: node => (!SKIP.test(node.parentNode?.nodeName) && accept(node)
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT)
    });
    const nodes = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node);
    return nodes;
  };

  /* A passage that runs through a link, an italic or a paragraph break is
     wrapped piece by piece, one mark per text node it touches. */
  const wrap = (range) => {
    const { startContainer, startOffset, endContainer, endOffset, commonAncestorContainer: root } = range;
    const nodes = root.nodeType === Node.TEXT_NODE ? [root] : textNodes(root, node => range.intersectsNode(node));
    return nodes.flatMap((node) => {
      const from = node === startContainer ? startOffset : 0;
      const to = node === endContainer ? endOffset : node.length;
      if (from >= to || !node.data.slice(from, to).trim()) return [];
      if (to < node.length) node.splitText(to);
      const piece = from > 0 ? node.splitText(from) : node;
      const mark = h('noeis-mark', {
        tabindex: -1,
        style: `background: ${markColor}; color: inherit; border-radius: 2px; cursor: pointer; -webkit-box-decoration-break: clone; box-decoration-break: clone;`
      });
      piece.replaceWith(mark);
      mark.append(piece);
      return [mark];
    });
  };

  const unwrap = marks => marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    mark.replaceWith(...mark.childNodes);
    parent.normalize();
  });

  /* Where saved words are on the page now, ignoring the whitespace that a
     selection and a page lay out differently. Words already marked are passed
     over, so a passage saved twice lands on its second appearance, not inside
     its first. */
  const rangeOf = (text) => {
    const want = String(text || '').replace(/\s+/g, '');
    if (!want) return null;
    let flat = '';
    const at = [];
    textNodes(document.body, node => !node.parentElement?.closest('noeis-mark')).forEach((node) => {
      for (let index = 0; index < node.data.length; index += 1) {
        if (/\s/.test(node.data[index])) continue;
        flat += node.data[index];
        at.push([node, index]);
      }
    });
    const found = flat.indexOf(want);
    if (found < 0) return null;
    const range = document.createRange();
    range.setStart(...at[found]);
    const [endNode, endIndex] = at[found + want.length - 1];
    range.setEnd(endNode, endIndex + 1);
    return range;
  };

  const keep = (passage) => {
    passage.marks.forEach(mark => passages.set(mark, passage));
    return passage;
  };

  /* Marking */

  const editable = node => node?.parentElement?.closest?.('input, textarea, [contenteditable=""], [contenteditable="true"]');

  const selectionAnchor = () => {
    const selection = getSelection();
    const text = selection?.toString().trim();
    if (!text || text.length < 3 || !selection.rangeCount || editable(selection.anchorNode)) return null;
    const range = selection.getRangeAt(0);
    const node = range.commonAncestorContainer;
    const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    const block = element?.closest('p,li,blockquote,h1,h2,h3') || node;
    const before = range.cloneRange();
    const after = range.cloneRange();
    before.selectNodeContents(block);
    after.selectNodeContents(block);
    before.setEnd(range.startContainer, range.startOffset);
    after.setStart(range.endContainer, range.endOffset);
    return { text, prefix: before.toString().slice(-60), suffix: after.toString().slice(0, 60) };
  };

  const offer = () => {
    const selection = getSelection();
    const text = selection.toString().trim();
    if (!article || selection.isCollapsed || text.length < 3 || editable(selection.anchorNode)) {
      pill.hidden = true;
      return;
    }
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    place(pill, scrollX + rect.left + rect.width / 2 - 28, scrollY + rect.top - 40);
    pill.hidden = false;
  };

  const mark = async (event) => {
    const selection = getSelection();
    if (selection.isCollapsed) return;
    const text = selection.toString().trim();
    const range = selection.getRangeAt(0).cloneRange();
    selection.removeAllRanges();
    pill.hidden = true;
    const passage = { text, marks: wrap(range) };
    showCard(passage.marks, 'Marking', [h('p', { class: 'hush' }, 'Keeping this passage…')]);
    try {
      const saved = await api(`/articles/${encodeURIComponent(article.id)}/highlights`, { method: 'POST', body: { text } });
      passage.id = saved?.highlight?._id || saved?.highlight?.id;
      openPassage(keep(passage), event.detail === 0);
    } catch (error) {
      unwrap(passage.marks);
      showCard(null, 'Not marked', [h('p', { class: 'error' }, error.message)]);
    }
  };

  /* What a marked passage can become, and what it bears on */

  const recentEntries = () => {
    entries ||= api('/api/notebook?summary=1&compact=1&limit=6')
      .then(rows => (rows || []).filter(entry => !entry.board?.archivedAt).slice(0, 2))
      .catch(() => []);
    return entries;
  };

  const settle = (row, ...receipt) => row.replaceWith(h('p', { class: 'receipt' }, ...receipt));

  const choices = (row, options) => h('span', { class: 'choices' }, options.map(([label, run, quiet]) => h('button', {
    type: 'button',
    class: quiet ? 'quiet' : '',
    on: {
      click: async () => {
        row.querySelectorAll('button').forEach((button) => { button.disabled = true; });
        try {
          await run();
        } catch (error) {
          row.querySelectorAll('button').forEach((button) => { button.disabled = false; });
          row.append(h('p', { class: 'error' }, error.message));
        }
      }
    }
  }, label)));

  const notebookRow = (passage) => {
    const row = h('div', { class: 'row' });
    recentEntries().then(notes => notes.forEach((entry) => {
      const title = entry.title || 'Untitled note';
      row.append(h('button', {
        type: 'button',
        on: {
          click: async ({ currentTarget: button }) => {
            button.disabled = true;
            try {
              await api(`/api/notebook/${encodeURIComponent(entry._id)}/append-highlight`, { method: 'POST', body: { highlightId: passage.id } });
              button.replaceWith(h('span', { class: 'done' }, 'Added to ', link(`${APP}/think?tab=notebook&entryId=${encodeURIComponent(entry._id)}`, title)));
            } catch (error) {
              button.disabled = false;
              row.append(h('p', { class: 'error' }, error.message));
            }
          }
        }
      }, `Add to “${title}”`));
    }));
    return row;
  };

  const holdRow = (passage) => {
    const row = h('div', { class: 'row' });
    const words = h('textarea', { rows: 3, 'aria-label': 'The view, in your words' });
    words.value = passage.text.slice(0, 400);
    const begin = h('button', {
      type: 'button',
      class: 'quiet',
      on: {
        click: () => {
          begin.replaceWith(h('label', { class: 'hold' }, h('span', {}, 'In your words, what do you now think?'), words),
            choices(row, [['Save as my view', async () => {
              const claim = words.value.trim();
              if (!claim) throw new Error('A view needs a sentence of your own.');
              const held = await api('/api/judgment/from-highlight', { method: 'POST', body: { claim, highlightId: passage.id } });
              settle(row, 'Saved as your view. ', link(`${APP}${held.href}`, 'See the view'), '.');
            }]]));
          words.focus();
        }
      }
    }, 'I think this is right');
    row.append(begin);
    return row;
  };

  const viewRows = (passage, view) => {
    const href = `${APP}/judgment/${encodeURIComponent(view.pageId)}`;
    const file = field => async () => {
      await api(`/api/judgment/pages/${encodeURIComponent(view.pageId)}/evidence`, {
        method: 'POST',
        body: { requestId: crypto.randomUUID(), expectedClaim: view.view, field, articleId: article.id, highlightId: passage.id }
      });
      settle(bears, `Filed ${field === 'why' ? 'for' : 'against'} `, link(href, 'your view'), '.');
    };
    const bears = h('div', { class: 'row' }, h('p', {}, 'This is about your view that ', link(href, sentence(view.view)), '.'));
    const notAbout = async () => {
      await api(`/api/judgment/pages/${encodeURIComponent(view.pageId)}/not-about`, {
        method: 'POST',
        body: { articleId: article.id, highlightId: passage.id }
      });
      bears.remove();
    };
    bears.append(choices(bears, [['For', file('why')], ['Against', file('against')], ['Not about this', notAbout, true]]));
    if (!view.dueBy) return [bears];

    const due = h('div', { class: 'row' }, h('p', {}, `You said you’d know by ${onDay(view.dueBy)}. Did it hold up?`));
    const verdict = (result, said) => async () => {
      await api(`/api/judgment/pages/${encodeURIComponent(view.pageId)}/verdicts`, {
        method: 'POST',
        body: { requestId: crypto.randomUUID(), expectedClaim: view.view, result }
      });
      settle(due, `Recorded: ${said}. `, link(href, 'See the view'), '.');
    };
    due.append(choices(due, [['Held up', verdict('held_up', 'it held up')], ['Broke', verdict('broke', 'it broke')], ['Partly', verdict('partly', 'partly')]]));
    return [bears, due];
  };

  const beforeRow = before => h('div', { class: 'row' },
    h('p', {}, 'You marked something like this in ',
      link(`${APP}/library?articleId=${encodeURIComponent(before.articleId)}&highlightId=${encodeURIComponent(before.highlightId)}`, before.title || 'a source you saved'),
      before.savedAt ? `, ${onDay(before.savedAt)}` : '', ':'),
    h('blockquote', {}, before.text));

  const openPassage = async (passage, keyboard = false) => {
    const reading = h('p', { class: 'hush' }, 'Comparing with your views…');
    const ask = `${APP}/library?articleId=${encodeURIComponent(article.id)}&highlightId=${encodeURIComponent(passage.id)}&ask=1`;
    showCard(passage.marks, 'Marked', [
      notebookRow(passage),
      h('div', { class: 'row' }, link(ask, 'Ask Partner about this')),
      holdRow(passage),
      reading
    ], true);
    if (keyboard) card.querySelector(card.classList.contains('is-compact') ? '.card-toggle' : '.close').focus({ preventScroll: true });
    const margin = await api('/api/judgment/margin', { method: 'POST', body: { text: passage.text, articleId: article.id, highlightId: passage.id } })
      .catch(() => ({}));
    reading.replaceWith(...[
      ...(margin.view ? viewRows(passage, margin.view) : []),
      ...(margin.before ? [beforeRow(margin.before)] : [])
    ]);
  };

  /* After a save: the one view this piece argues with, if reading it finds one */

  const listen = async () => {
    for (let waited = 0; waited < LISTEN_MS; waited += LISTEN_EVERY_MS) {
      await new Promise(resolve => setTimeout(resolve, LISTEN_EVERY_MS));
      const found = await api(`/api/judgment/pushes-against?articleId=${encodeURIComponent(article.id)}`).catch(() => null);
      if (found?.reading) return pushback(found.reading);
    }
    return null;
  };

  const pushback = ({ pageId, view, proposal }) => {
    const href = `${APP}/judgment/${encodeURIComponent(pageId)}`;
    const quote = proposal?.provenance?.after || '';
    const row = h('div', { class: 'row' },
      h('p', {}, 'This piece argues against your view that ', link(href, sentence(view)), ':'),
      quote ? h('blockquote', {}, quote) : null);
    const there = quote && rangeOf(quote);
    row.append(choices(row, [
      ['File against', async () => {
        await api(`/api/judgment/pages/${encodeURIComponent(pageId)}/evidence`, { method: 'POST', body: { proposalId: proposal.id, field: 'against' } });
        settle(row, 'Filed against ', link(href, 'your view'), '.');
      }],
      ...(there ? [['Show me where', async () => {
        there.startContainer.parentElement?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
      }, true]] : []),
      ['Not now', async () => close(), true]
    ]));
    showCard(null, 'Argues with your view', [row]);
  };

  /* Talking to the save card */

  // The active X conversation is a virtual list. Keep the visible run of
  // posts by this author around the selected permalink, stopping at replies,
  // ads and gaps. Never sweep the sidebar or the recommended timeline.
  const readConversation = () => {
    const target = location.pathname.match(/^\/\w+\/status\/(\d+)/)?.[1];
    if (!target) return null;
    const thread = [...document.querySelectorAll('main [data-testid="primaryColumn"] article[data-testid="tweet"]')];
    const path = row => row.querySelector('time')?.closest('a')?.pathname.match(/^\/(\w+)\/status\/(\d+)/);
    const focus = thread.findIndex(row => path(row)?.[2] === target);
    if (focus < 0 || thread[focus].querySelector('[data-testid="twitterArticleReadView"]')) return null;
    const handle = path(thread[focus])[1];
    const sameAuthor = row => row && row.closest('section') === thread[focus].closest('section')
      && path(row)?.[1] === handle;
    let start = focus;
    while (sameAuthor(thread[start - 1])) start--;
    const cards = [];
    for (let i = start; sameAuthor(thread[i]); i++) {
      const row = thread[i];
      const text = row.querySelector('[data-testid="tweetText"]')?.innerText || '';
      const photos = [...row.querySelectorAll('[data-testid="tweetPhoto"] img, video[poster]')]
        .map(el => h('img', { src: el.poster || el.currentSrc || el.src, alt: el.alt || 'Video on X' }));
      if (!text && !photos.length) {
        if (i === focus) return null;
        continue;
      }
      const author = row.querySelector('[data-testid="User-Name"]')?.innerText.split('\n')[0] || handle;
      const avatar = row.querySelector('img[src*="/profile_images/"]');
      cards.push(h('blockquote', { class: 'reader-post', cite: 'https://x.com' + path(row)[0] },
        h('div', {}, avatar && h('img', { src: avatar.src, width: 40, height: 40 }), h('strong', {}, author), ' @' + handle),
        h('p', {}, text), photos, h('time', {}, row.querySelector('time').innerText)).outerHTML);
    }
    return cards.length ? { title: document.title, author: '@' + handle, siteName: 'X', content: cards.join('\n') } : null;
  };

  const readPage = () => {
    if (/^(?:www\.|mobile\.)?(?:x|twitter)\.com$/i.test(location.hostname)) {
      const conversation = readConversation();
      if (conversation) return conversation;
    }
    const parsed = new Readability(document.cloneNode(true)).parse();
    if (!parsed?.content) return null;
    const meta = selector => document.querySelector(selector)?.getAttribute('content') || '';
    return {
      title: parsed.title || document.title,
      content: parsed.content,
      author: String(parsed.byline || '').replace(/^by\s+/i, '').trim(),
      siteName: parsed.siteName || '',
      publicationDate: meta('meta[property="article:published_time"]') || meta('meta[name="date"]')
        || document.querySelector('time[datetime]')?.getAttribute('datetime') || ''
    };
  };

  const start = ({ article: next, marks = [], palette = {}, fresh = false }) => {
    Object.entries(palette).forEach(([name, value]) => value && host.style.setProperty(name, value));
    if (palette['--noeis-thread']) markColor = `color-mix(in srgb, ${palette['--noeis-thread']} 28%, transparent)`;
    if (article?.id === next.id) return true;
    article = next;
    marks.forEach((saved) => {
      const range = rangeOf(saved.text);
      if (range) keep({ id: saved._id, text: saved.text, marks: wrap(range) });
    });
    if (fresh) listen();
    return true;
  };

  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message?.type === 'read') reply(readPage());
    if (message?.type === 'selection') reply(selectionAnchor());
    if (message?.type === 'open') reply(start(message));
    return false;
  });

  document.addEventListener('mouseup', (event) => {
    if (event.composedPath().includes(host)) return;
    const passage = passages.get(event.target.closest?.('noeis-mark'));
    if (passage && getSelection().isCollapsed) openPassage(passage);
    else setTimeout(offer, 0);
  });
  document.addEventListener('keyup', (event) => {
    if (event.key === 'Escape') { close(); pill.hidden = true; }
    else if (event.key === 'Enter' && passages.has(event.target)) openPassage(passages.get(event.target), true);
    else if (event.shiftKey) offer();
  });
  document.addEventListener('mousedown', (event) => {
    if (!event.composedPath().includes(host)) pill.hidden = true;
  });
  pill.addEventListener('mousedown', event => event.preventDefault());
  pill.addEventListener('click', mark);

  function STYLE() {
    return `
      :host { color-scheme: light dark; }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }

      .pill, .card {
        position: absolute;
        font: 14px/1.5 var(--noeis-font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif);
        color: var(--noeis-ink, #182e49);
      }

      .pill {
        padding: 5px 14px;
        border: 0;
        border-radius: 999px;
        background: var(--noeis-ink, #182e49);
        color: var(--noeis-paper, #fffef9);
        font-weight: 600;
        font-size: 13px;
        box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18);
        cursor: pointer;
      }

      .card {
        width: min(300px, calc(100vw - ${2 * CARD_INSET}px));
        max-height: calc(100vh - ${2 * CARD_INSET}px);
        overflow: auto;
        padding: 12px 16px 14px;
        border: 1px solid var(--noeis-rule-strong, rgba(91, 80, 63, 0.28));
        border-radius: 10px;
        background: var(--noeis-paper, #fffef9);
        box-shadow: 0 20px 48px rgba(55, 43, 26, 0.16);
      }
      .card.is-fixed { position: fixed; top: ${CARD_INSET}px; right: ${CARD_INSET}px; }
      .card.is-compact { display: flex; flex-direction: column; overflow: hidden; padding: 4px 12px; }
      .card.is-above { translate: 0 -100%; }
      .card.is-compact header { margin: 0; flex: none; }
      .card.is-compact .mark-actions { min-height: 0; overflow: auto; overscroll-behavior: contain; }
      .card.is-arriving { animation: arrive 180ms cubic-bezier(0.2, 0.8, 0.2, 1); }
      @keyframes arrive { from { opacity: 0; transform: translateY(4px); } }

      header { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 6px; }
      .kicker {
        color: var(--noeis-ink-subtle, #586a78);
        font-size: 11px;
        font-variant-caps: all-small-caps;
        letter-spacing: 0.12em;
      }
      .close { border: 0; background: none; color: var(--noeis-ink-subtle, #586a78); font-size: 18px; line-height: 1; cursor: pointer; }
      .card-controls { display: flex; align-items: center; }
      .card-toggle { display: none; }
      .is-compact :is(.card-toggle, .close) { display: inline-grid; place-items: center; min-height: 44px; min-width: 44px; }
      .is-compact .card-toggle { border: 0; background: none; color: inherit; font: inherit; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }

      p { margin: 0 0 6px; }
      .row { padding: 8px 0; border-top: 1px solid var(--noeis-rule, rgba(91, 80, 63, 0.16)); }
      header + .row, .mark-actions > .row:first-child { border-top: 0; padding-top: 0; }
      .row:empty { display: none; }
      .row > button, .choices button {
        margin: 2px 10px 2px 0;
        padding: 0;
        border: 0;
        background: none;
        color: var(--noeis-ink, #182e49);
        font: inherit;
        text-decoration: underline;
        text-decoration-color: var(--noeis-rule-strong, rgba(91, 80, 63, 0.28));
        text-underline-offset: 3px;
        cursor: pointer;
      }
      .row > button:hover, .choices button:hover { text-decoration-color: currentColor; }
      .quiet, .choices button.quiet { color: var(--noeis-ink-muted, #43566b); }
      button:disabled { opacity: 0.5; cursor: default; }
      .row > button { display: block; text-align: left; }

      a { color: var(--noeis-action, #194dae); text-underline-offset: 3px; }
      blockquote {
        margin: 6px 0;
        padding-left: 10px;
        border-left: 2px solid var(--noeis-thread, #b1862e);
        font-family: var(--noeis-font-reading, "Newsreader", "Iowan Old Style", Georgia, serif);
        font-size: 15px;
        line-height: 1.45;
      }
      .hush, .done, .receipt { color: var(--noeis-ink-muted, #43566b); }
      .error { color: var(--noeis-danger, #9b5a46); }

      .hold { display: block; margin-bottom: 6px; }
      .hold span { display: block; margin-bottom: 4px; color: var(--noeis-ink-muted, #43566b); font-size: 13px; }
      textarea {
        width: 100%;
        padding: 6px 8px;
        border: 1px solid var(--noeis-rule-strong, rgba(91, 80, 63, 0.28));
        border-radius: 6px;
        background: var(--noeis-paper, #fffef9);
        color: inherit;
        font: 15px/1.45 var(--noeis-font-reading, "Iowan Old Style", Georgia, serif);
        resize: vertical;
      }

      :focus-visible { outline: 2px solid var(--noeis-focus, rgba(139, 95, 29, 0.38)); outline-offset: 2px; }

      @media (prefers-reduced-motion: reduce) { .card.is-arriving { animation: none; } }
    `;
  }
})();
