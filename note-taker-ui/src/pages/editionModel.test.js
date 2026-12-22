import {
  aheadLine, barsOf, byHand, byPaper, bySection, costLine, datelineLine, handsOf,
  issueLine, hasNew, passageHref, publicSourceHref, sourceLine, sourceNote, sureLine, watchThreads,
  runGrid, sectionTones, standLayout, stateOf, windowLine, frontPage, coverFigure, updatedLine, dekOf, earLine, lateFiling
} from './editionModel';

describe('the window a paper covers', () => {
  it('prints daily and monthly ranges accurately, including leap years', () => {
    const now = Date.parse('2026-12-11');
    const daily = { windowStart: '2026-11-28', windowEnd: '2026-11-28' };
    expect(windowLine(daily)).toBe('Nov 28');
    expect(aheadLine(daily, 'Day', now)).toBe('The next one covers Nov 29');
    expect(aheadLine({ windowStart: '2024-01-01', windowEnd: '2024-01-31' }, 'Issue', now)).toBe('The next one covers Feb 1 – 29');
    expect(aheadLine({ windowStart: '2026-10-01', windowEnd: '2026-10-31' }, 'Issue', now)).toBe('The next one covers Nov 1 – 30');
  });

  it('says one month once', () => {
    expect(windowLine({ windowStart: '2026-09-01', windowEnd: '2026-09-07' })).toBe('Sep 1 – 7');
  });

  it('names both months when the week crosses one', () => {
    expect(windowLine({ windowStart: '2026-08-30', windowEnd: '2026-09-05' })).toBe('Aug 30 – Sep 5');
  });

  it('says nothing rather than Invalid Date', () => {
    expect(windowLine({ windowStart: 'someday', windowEnd: '2026-09-07' })).toBe('');
    expect(windowLine()).toBe('');
  });
});

describe('the issue line', () => {
  it('uses the paper’s own word for an issue', () => {
    expect(issueLine({ issueLabel: 'Issue', number: 14 })).toBe('Issue 14');
    expect(issueLine({ number: 3 })).toBe('Edition 3');
  });

  /* A run nobody has numbered is not issue zero. */
  it('says nothing when there is no number', () => {
    expect(issueLine({ number: null })).toBe('');
    expect(issueLine({ number: 0 })).toBe('');
    expect(issueLine()).toBe('');
  });
});

describe('the updated line', () => {
  const now = new Date('2026-10-26T18:00:00Z');

  it('prints the day an agent last filed, counting second readings, apart from the week it covers', () => {
    const issue = { windowStart: '2026-10-12', items: [{ filedAt: '2026-10-21T14:00:00Z', readings: [{ filedAt: '2026-10-25T14:00:00Z' }] }, { filedAt: '2026-10-23T09:00:00Z' }] };
    expect(updatedLine(issue, now)).toBe('Updated Sun, Oct 25');
  });

  it('reads a stand row by its filings, and names the year only when it is not this one', () => {
    expect(updatedLine({ filings: [{ filedAt: '2025-12-30T12:00:00Z' }] }, now)).toBe('Updated Tue, Dec 30, 2025');
  });

  it('stays quiet when nothing says when it was filed', () => {
    expect(updatedLine({ items: [{}] }, now)).toBe('');
  });
});

describe('reading it in sections', () => {
  const sections = [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }];

  it('keeps the order the profile names, empty sections included', () => {
    const read = bySection({ sections, items: [{ section: 'b', title: 'two' }] });
    expect(read.map(entry => entry.key)).toEqual(['a', 'b']);
    expect(read[0].items).toEqual([]);
    expect(read[1].items).toHaveLength(1);
  });

  /* The validator refuses unknown sections on the way in, so this only fires
     when a profile's sections change under an edition already filed. Those
     items still get read rather than silently vanishing. */
  it('still shows an item whose section the profile no longer names', () => {
    const read = bySection({ sections, items: [{ section: 'gone', title: 'orphan' }] });
    expect(read[read.length - 1]).toMatchObject({ label: 'Elsewhere' });
    expect(read[read.length - 1].items).toHaveLength(1);
  });

  it('adds no Elsewhere when every item has a home', () => {
    const read = bySection({ sections, items: [{ section: 'a' }] });
    expect(read.map(entry => entry.label)).toEqual(['A', 'B']);
    expect(bySection()).toEqual([]);
  });

  /* No configured columns is silence. Inventing Elsewhere — or evidence /
     counter-evidence — would be filler. */
  it('does not invent a column when none were configured', () => {
    expect(bySection({
      sections: [],
      items: [{ section: 'deployment', title: 'A finding' }]
    })).toEqual([]);
  });

  it('hands unsectioned items through as a list, not a role', () => {
    const items = [{ section: 'deployment', title: 'A finding' }];
    expect(standLayout({ sections: [], items })).toEqual({
      ready: true,
      columns: [],
      looseItems: items
    });
    expect(standLayout({ sections, items: [{ section: 'a' }] }).looseItems).toEqual([]);
    expect(standLayout(null).ready).toBe(false);
  });


});

describe('the stand, arranged as papers', () => {
  const issue = (profile, number, startDay) => ({
    _id: `${profile}-${number}`,
    profile,
    profileLabel: profile === 'ai' ? 'This Week in AI' : 'Weekend Readings',
    issueLabel: 'Issue',
    number,
    windowStart: new Date(Date.UTC(2026, 8, startDay)).toISOString(),
    windowEnd: new Date(Date.UTC(2026, 8, startDay + 6)).toISOString()
  });

  /* Editions arrive newest-first across every profile, which reads as a pile. */
  it('gathers each profile into one paper, oldest issue first', () => {
    const papers = byPaper([issue('ai', 2, 13), issue('weekend', 1, 6), issue('ai', 1, 6)]);
    expect(papers).toHaveLength(2);
    const ai = papers.find(paper => paper.profile === 'ai');
    expect(ai.title).toBe('This Week in AI');
    expect(ai.issues.map(row => row.number)).toEqual([1, 2]);
    /* Without a filing timestamp, the latest calendar window remains current. */
    expect(ai.current).toBe(1);
    expect(papers[0].profile).toBe('ai');
  });

  it('opens the edition most recently filed, even when its window is older', () => {
    const past = {
      ...issue('weekend', 3, 6),
      updatedAt: '2026-09-27T10:02:38.987Z'
    };
    const future = {
      ...issue('weekend', 4, 20),
      updatedAt: '2026-09-20T10:03:47.010Z'
    };
    const [paper] = byPaper([future, past]);
    expect(paper.current).toBe(0);
    expect(paper.issues[paper.current]._id).toBe(past._id);
  });

  it('ignores a row with no paper to belong to', () => {
    expect(byPaper([{ _id: 'x' }])).toEqual([]);
    expect(byPaper()).toEqual([]);
  });
});

describe('the tense of an issue', () => {
  const at = (day) => Date.UTC(2026, 8, day);
  const window = { windowStart: '2026-09-06', windowEnd: '2026-09-12' };

  /* The whole stand turns on this: an issue inside its window is still being
     written, and one past it has finished. */
  it('is filling inside its window and closed after it', () => {
    expect(stateOf(window, at(9))).toBe('filling');
    expect(stateOf(window, at(6))).toBe('filling');
    expect(stateOf(window, at(15))).toBe('closed');
  });

  /* The window includes its last day, so Saturday is not already over. */
  it('is still filling on the day it closes', () => {
    expect(stateOf(window, at(12) + 60 * 60 * 1000)).toBe('filling');
  });

  it('is open before it begins', () => {
    expect(stateOf(window, at(1))).toBe('open');
  });

});

describe('the dateline a paper prints', () => {
  it('names the days and spells the month', () => {
    expect(datelineLine({ windowStart: '2026-09-06', windowEnd: '2026-09-12' }))
      .toBe('Sunday 6 – Saturday 12 September 2026');
  });

  it('names both months when the window crosses one', () => {
    expect(datelineLine({ windowStart: '2026-08-30', windowEnd: '2026-09-05' }))
      .toBe('Sunday 30 August – Saturday 5 September 2026');
  });

  /* A single day says one date, not the same date twice. */
  it('sets a daily issue as one day', () => {
    expect(datelineLine({ windowStart: '2026-09-09', windowEnd: '2026-09-09' }))
      .toBe('Wednesday 9 September 2026');
  });

  /* A whole month is a month, not the 1st through the 30th. */
  it('sets a monthly issue as its month', () => {
    expect(datelineLine({ windowStart: '2026-09-01', windowEnd: '2026-09-30' })).toBe('September 2026');
  });

  it('says nothing without a window', () => {
    expect(datelineLine()).toBe('');
  });
});

describe('a source a stranger may follow', () => {
  it('keeps http(s) and drops javascript', () => {
    expect(publicSourceHref('https://example.com/p')).toBe('https://example.com/p');
    expect(publicSourceHref('javascript:alert(1)')).toBe('');
    expect(publicSourceHref('not a url')).toBe('');
  });
});

describe('one paper’s run', () => {
  const sections = [
    { key: 'models', label: 'Models & methods' },
    { key: 'infra', label: 'Infrastructure & systems' },
    { key: 'evaluation_counterevidence', label: 'Evaluation & counterevidence' }
  ];
  const codex = (section, extra = {}) => ({ section, filedBy: 'Codex job', filedByRuntime: 'codex', ...extra });
  const issue = (number, filings, silences = []) => ({
    _id: `issue-${number}`,
    number,
    windowStart: `2026-09-${String(number * 7).padStart(2, '0')}`,
    windowEnd: `2026-09-${String(number * 7 + 6).padStart(2, '0')}`,
    sections,
    filings,
    silences
  });
  const paper = {
    current: 2,
    issues: [
      issue(1, [codex('models'), codex('infra'), codex('evaluation_counterevidence'), codex('evaluation_counterevidence')]),
      issue(2, [codex('models')], [{ key: 'infra', state: 'unreported', by: [] }]),
      issue(3, [codex('models'), { section: 'evaluation_counterevidence', filedBy: 'Claude', filedByRuntime: 'claude-code' }],
        [{ key: 'infra', state: 'checked', by: [{ label: 'Codex job', runtime: 'codex' }] }])
    ]
  };

  it('reads newest first, with a column in each of the four states', () => {
    const grid = runGrid(paper);
    expect(grid.rows.map(row => row.issue.number)).toEqual([3, 2, 1]);
    expect(grid.rows[1].cells.map(cell => cell.state)).toEqual(['filled', 'unreported', 'unknown']);
    expect(grid.rows[0].cells[1]).toEqual(expect.objectContaining({ state: 'checked', count: 0, label: 'Infrastructure & systems' }));
    expect(grid.rows[2].cells[2]).toEqual(expect.objectContaining({ state: 'filled', count: 2 }));
    expect(runGrid(null)).toEqual({ sections: [], rows: [] });
  });

  it('says whether anything is new, never how much, and nothing when no issue said', () => {
    expect(hasNew([{ newCount: 2 }, { newCount: 0 }, {}])).toBe(true);
    expect(hasNew([{ newCount: 0 }])).toBe(false);
    expect(hasNew([{}, {}])).toBeNull();
  });

  it('colours counter-evidence red and the rest in profile order', () => {
    expect(sectionTones(sections)).toEqual({ models: 'thread', infra: 'living', evaluation_counterevidence: 'danger' });
  });
});

describe('who filed what', () => {
  const edition = {
    items: [
      { itemId: 'a', filedBy: 'Codex Wiki account grounding audit' },
      { itemId: 'b', filedBy: 'Desk', filedByRuntime: 'codex', readings: [{ filedBy: 'Jarvis', filedByRuntime: 'openclaw' }] },
      { itemId: 'c', filedBy: 'Second reader', filedByRuntime: 'openclaw' },
      { itemId: 'd', filedBy: 'Desk', filedByRuntime: 'codex' }
    ]
  };

  it('offers each hand once, most filings first, counting second readings', () => {
    expect(handsOf(edition).map(hand => [hand.agent.name, hand.count])).toEqual([['Codex', 3], ['OpenClaw', 2]]);
    expect(handsOf(null)).toEqual([]);
  });

  it('keeps the items a hand filed or read, and everything when no hand is chosen', () => {
    expect(edition.items.filter(item => byHand(item, 'openclaw')).map(item => item.itemId)).toEqual(['b', 'c']);
    expect(edition.items.filter(item => byHand(item, '')).length).toBe(4);
  });
});

describe('the reader’s layer', () => {
  it('opens the original at a passage only once the passage was found in it', () => {
    const item = { url: 'https://example.com/paper#s3', passage: 'naive retry caused duplicate external effects in 53.33% of trials', passageCheck: 'found' };
    expect(passageHref(item)).toBe('https://example.com/paper#:~:text=naive%20retry%20caused%20duplicate%20external%20effects%20in%2053.33%25%20of%20trials');
    expect(passageHref({ ...item, passageCheck: 'missing' })).toBe('https://example.com/paper#s3');
    expect(passageHref({ url: 'javascript:alert(1)' })).toBe('');
    expect(passageHref({ ...item, passage: 'A well-known effect … far later' })).toBe('https://example.com/paper#:~:text=A%20well%2Dknown%20effect');
    expect(passageHref({ ...item, passage: '… naive retry caused it' })).toBe('https://example.com/paper#:~:text=naive%20retry%20caused%20it');
    expect(passageHref({ ...item, passage: '…' })).toBe('https://example.com/paper#s3');
  });

  it('says the source, its kind and how sure in one line, and nothing it was not told', () => {
    expect(sourceLine({ sourceLabel: 'arXiv', sourceDate: '2026-10-04', sourceKind: 'peer_reviewed', confidence: 'high' }))
      .toBe('arXiv · 2026-10-04 · peer-reviewed · high confidence');
    expect(sourceLine({ sourceLabel: 'arXiv', sourceKind: 'other' })).toBe('arXiv');
  });

  it('threads a watch list through the issue that answered it, open lines first', () => {
    const issues = [
      { _id: 'b', windowStart: '2026-09-08', watchNext: ['Second lab'], followUps: [{ watch: 'a replication', status: 'dropped', note: 'No one tried.' }] },
      { _id: 'a', windowStart: '2026-09-01', watchNext: ['A replication', 'A price cut'] }
    ];
    const { open, settled } = watchThreads(issues);
    expect(open.map(thread => [thread.watch, thread.status, thread.since._id])).toEqual([['Second lab', 'open', 'b'], ['A price cut', 'open', 'a']]);
    expect(settled).toEqual([expect.objectContaining({ watch: 'A replication', status: 'dropped', note: 'No one tried.' })]);
    expect(watchThreads([])).toEqual({ open: [], settled: [] });
  });
});

describe('reading an issue before you start', () => {
  const finding = { plain: 'Agents finish most tasks.', finding: 'word '.repeat(400), boundary: 'One study.', sourceKind: 'preprint' };
  it('says how many findings, about how long, and the kind they share', () => {
    expect(costLine([finding, { ...finding, finding: 'short' }])).toBe('2 findings · about 2 minutes · both preprints');
    expect(costLine([{ ...finding, finding: 'short' }])).toBe('1 finding · about a minute · a preprint');
  });
  it('says nothing about kind when the findings differ, and nothing at all for an empty issue', () => {
    expect(costLine([finding, { ...finding, finding: 'short', sourceKind: 'news' }])).toBe('2 findings · about 2 minutes');
    expect(costLine([])).toBe('');
  });
  it('says where a finding comes from and how sure to be, in sentences', () => {
    expect(sourceNote({ sourceLabel: 'arXiv', sourceKind: 'preprint', sourceDate: '2026-10-04' })).toBe('arXiv preprint, Oct 4. Not yet peer reviewed.');
    expect(sourceNote({ sourceLabel: 'Reuters', sourceKind: 'news' })).toBe('Reuters news.');
    expect(sourceNote({})).toBe('');
    expect(sureLine({ confidence: 'moderate' })).toBe('A real signal, not a settled fact.');
    expect(sureLine({})).toBe('');
  });
  it('draws only shares of the same kind as bars', () => {
    expect(barsOf([{ label: 'Completed', value: '83.5%' }, { label: 'Recovered', value: '46.7%' }]).map(bar => bar.share)).toEqual([83.5, 46.7]);
    expect(barsOf([{ label: 'Gain', value: '1.5–3.2%' }, { label: 'Datasets', value: '6' }])).toBeNull();
    expect(barsOf([{ label: 'Alone', value: '40%' }])).toBeNull();
  });
  it('says what comes after an issue: until when it fills, or the week the next one covers', () => {
    const issue = { number: 5, windowStart: '2026-09-28', windowEnd: '2026-10-04' };
    expect(aheadLine(issue, 'Issue', Date.parse('2026-10-10'))).toBe('Issue 6 covers Oct 5 – 11');
    expect(aheadLine(issue, 'Issue', Date.parse('2026-10-02'))).toBe('Still filling, through Sun, Oct 4');
    expect(aheadLine(issue, 'Issue', Date.parse('2026-09-20'))).toBe('Opens Mon, Sep 28');
  });
});

describe('the stand as a front page and a newsstand', () => {
  const finding = (itemId, extra = {}) => ({ itemId, title: itemId, finding: 'A finding.', boundary: 'A limit.', filedAt: '2026-10-05T10:00:00Z', ...extra });
  const paper = (profile, issue) => ({ profile, title: profile, issues: [{ _id: `${profile}-old`, windowStart: '2026-09-01' }, issue] });
  const ai = { _id: 'ai', windowStart: '2026-10-04', filings: [{ filedBy: 'Codex job', filedByRuntime: 'codex', filedAt: '2026-10-06T09:00:00Z' }, { filedBy: 'Claw', filedByRuntime: 'openclaw', filedAt: '2026-10-05T09:00:00Z' }] };
  const wr = { _id: 'wr', windowStart: '2026-10-03', filings: [{ filedBy: 'Codex job', filedByRuntime: 'codex', filedAt: '2026-10-07T09:00:00Z' }] };
  const papers = [paper('ai', ai), paper('wr', wr), paper('empty', { _id: 'empty', windowStart: '2026-10-01' })];
  const opened = {
    ai: { ...ai, items: [finding('plain'), finding('checked', { passage: 'x', passageCheck: 'found', figures: [{ label: 'share', value: '46.7%' }] })], silences: [{ key: 'infra', label: 'Infrastructure', state: 'checked' }] },
    wr: { ...wr, items: [finding('reading', { confidence: 'high' })] },
    empty: { _id: 'empty', items: [], silences: [{ key: 'policy', label: 'Policy', state: 'checked' }] }
  };

  it('leads with the finding a reader can check most, gives every other filled paper a column, and invents nothing', () => {
    const page = frontPage(papers, opened);
    expect(page.lead.item.itemId).toBe('checked');
    expect(page.alsoIn.map(story => story.item.itemId)).toEqual(['plain']);
    expect(page.columns.map(column => [column.paper.profile, column.stories.map(story => story.item.itemId)])).toEqual([['wr', ['reading']]]);
    expect(frontPage(papers, {})).toEqual({ lead: null, alsoIn: [], columns: [], watching: [] });
  });

  it('fronts a cover with its strongest figure, or nothing', () => {
    expect(coverFigure(opened.ai)).toEqual({ label: 'share', value: '46.7%' });
    expect(coverFigure(opened.wr)).toBeNull();
    expect(coverFigure(null)).toBeNull();
  });
});


it('gives a contents line the first sentence of the finding, unless the headline already says it', () => {
  expect(dekOf({ title: 'Source', finding: 'Few recover.  Most stop at the first error.' })).toBe('Few recover.');
  expect(dekOf({ plain: 'Few recover.', finding: 'Few recover. Most stop.' })).toBe('Most stop.');
  expect(dekOf({ title: 'A study', why: 'A study.', finding: 'A study.', boundary: 'Unclear in winter.' })).toBe('Unclear in winter.');
  expect(dekOf({ title: 'A study', why: 'Look here. Next sentence.' })).toBe('Look here. Next sentence.');
  expect(dekOf({ title: 'A study', why: 'A study. It answers your March question.', finding: 'Few recover.' })).toBe('It answers your March question.');
  expect(dekOf({ finding: 'Word '.repeat(100) }).length).toBeLessThanOrEqual(185);
  expect(dekOf({ title: 'Source', finding: 'No full stop here' })).toBe('No full stop here');
  expect(dekOf({ title: 'Source' })).toBe('');
});

describe('the masthead and the presses', () => {
  const run = [{ windowStart: '2026-10-05' }, { windowStart: '2027-01-04' }];

  it('prints the paper year and founding in the ear', () => {
    expect(earLine(run, run[0])).toBe('Vol. I · Est. October 2026');
    expect(earLine(run, run[1])).toBe('Vol. II · Est. October 2026');
    expect(earLine([], run[0])).toBe('');
  });

  it('stamps a finding filed after the issue went to press', () => {
    const issue = { windowStart: '2026-11-16', windowEnd: '2026-11-22' };
    expect(lateFiling({ filedAt: '2026-11-22T20:00:00Z' }, issue)).toBe(false);
    expect(lateFiling({ filedAt: '2026-11-23T09:00:00Z' }, issue)).toBe(true);
    expect(lateFiling({}, issue)).toBe(false);
  });
});
