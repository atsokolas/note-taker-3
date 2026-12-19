// Work, the reader's private work notebook: what an agent approved with --work reads and writes.

import assert from 'assert';

import { NoeisClient } from '../src/client.js';

const clientWith = (responses) => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null });
    const next = responses.shift();
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => next, text: async () => JSON.stringify(next) };
  };
  return { client: new NoeisClient({ token: 't', env: {}, fetchImpl }), calls };
};

const run = async () => {
  // One read hands over notes as snippets, lines with whether they are done, and folders with projects.
  {
    const { client } = clientWith([{
      entries: [{ _id: 'n1', title: 'Supplier sync', revision: 3, occurredOn: '2026-11-06', folder: 'f1', content: '<p>Six weeks &amp; counting.</p><p>Ask Sam.</p>' }],
      items: [
        { _id: 'l1', title: 'Send the quote', revision: 1, workItem: { kind: 'task', list: 'waiting', waitingOn: 'Sam', history: [{ type: 'complete', operationId: 'a' }, { type: 'undo', operationId: 'b', undoOf: 'a' }] } },
        { _id: 'l2', title: 'Book the room', revision: 2, workItem: { kind: 'task', history: [{ type: 'complete', operationId: 'c' }] } }
      ],
      folders: [{ _id: 'f1', name: 'Hiring', revision: 0 }, { _id: 'p1', name: 'Launch', kind: 'project', brief: 'Ship it', archivedAt: '2026-11-01' }]
    }]);
    const work = await client.listWork();
    assert.deepStrictEqual(work.notes[0], { id: 'n1', title: 'Supplier sync', revision: 3, occurredOn: '2026-11-06', folder: 'f1', project: null, updatedAt: null, snippet: 'Six weeks & counting. Ask Sam.' });
    assert.strictEqual(work.lines[0].done, false, 'an undone tick is not done');
    assert.strictEqual(work.lines[0].waitingOn, 'Sam');
    assert.strictEqual(work.lines[0].history, undefined);
    assert.strictEqual(work.lines[1].done, true);
    assert.deepStrictEqual(work.folders.map(folder => [folder.kind, folder.archived]), [['folder', false], ['project', true]]);
  }
  {
    const data = { entries: [], folders: [{ _id: 'f', name: 'Office' }, { _id: 'p', name: 'Launch', kind: 'project' }], items: [
      { _id: 'a', title: 'Open', folder: 'f', project: 'p', workItem: { kind: 'task', list: 'next', dueOn: '2026-11-20' } },
      { _id: 'b', title: 'Done', workItem: { kind: 'task', list: 'waiting', history: [{ type: 'complete', operationId: 'c' }] } },
      { _id: 'c', title: 'Deleted', trashedAt: '2026-11-01', workItem: { kind: 'task' } },
      { _id: 'd', title: 'Jot', workItem: { kind: 'jot' } },
      { _id: 'e', title: 'Added from CLI', workItem: { kind: 'task' } }
    ] };
    const { client } = clientWith([data, data, data, data]);
    const result = await client.listWorkActions({ limit: 1 });
    assert.deepStrictEqual([result.count, result.total, result.hasMore], [1, 2, true]);
    assert.deepStrictEqual([result.actions[0].folderName, result.actions[0].projectName, result.actions[0].dueOn], ['Office', 'Launch', '2026-11-20']);
    assert.deepStrictEqual((await client.listWorkActions({ includeDone: true, list: 'waiting' })).actions.map(a => [a.id, a.done]), [['b', true]]);
    assert.deepStrictEqual((await client.listWorkActions({ list: 'next' })).actions.map(a => a.id), ['a', 'e']);
    assert.ok((await client.listWork()).lines.find(a => a.id === 'c').trashedAt);
  }
  {
    const today = new Date().toLocaleDateString('sv-SE');
    const data = {
      entries: [
        { _id: 'note', takenOn: today },
        { _id: 'old', takenOn: '2000-01-01' },
        { _id: 'deleted', takenOn: today, trashedAt: today }
      ],
      items: [
        { _id: 'fresh', workItem: { kind: 'task', noteId: 'note' } },
        { _id: 'planned', workItem: { kind: 'task', noteId: 'note', history: [{ type: 'plan', plannedOn: today }] } },
        { _id: 'older', workItem: { kind: 'task', noteId: 'old' } },
        { _id: 'orphan', workItem: { kind: 'task', noteId: 'deleted' } },
        { _id: 'back', workItem: { kind: 'task', list: 'someday', returnOn: today } },
        { _id: 'later', workItem: { kind: 'task', list: 'someday' } }
      ]
    };
    const { client } = clientWith([data, data]);
    assert.deepStrictEqual((await client.listWorkActions()).actions.map(a => [a.id, a.list]), [
      ['fresh', 'new'], ['planned', 'next'], ['older', 'next'], ['orphan', 'next'], ['back', 'new'], ['later', 'someday']
    ]);
    assert.deepStrictEqual((await client.listWorkActions({ list: 'new' })).actions.map(a => a.id), ['fresh', 'back']);
  }
  {
    const fetchImpl = async () => ({ ok: false, status: 403, headers: { get: () => 'application/json' }, json: async () => ({ error: 'This connection has no Work access. Reconnect it with --work to let it into Work.' }) });
    const client = new NoeisClient({ token: 't', env: {}, fetchImpl });
    await assert.rejects(client.listWork(), /Reconnect it with --work/);
    const missing = new NoeisClient({ token: 't', env: {}, fetchImpl: async () => ({ ok: false, status: 404, headers: { get: () => 'application/json' }, json: async () => ({ error: 'Work note not found.' }) }) });
    await assert.rejects(missing.getWorkNote({ noteId: 'missing' }), /Check the id using list_work/);
  }
  {
    const questions = [{ _id: 'q1', text: 'One' }, { _id: 'q2', text: 'Two' }];
    const concepts = [{ name: 'One' }, { name: 'Two' }];
    const { client } = clientWith([questions, questions, concepts, concepts]);
    assert.strictEqual((await client.listQuestions({ limit: 1 })).length, 1);
    assert.strictEqual((await client.listQuestions()).length, 2);
    assert.strictEqual((await client.listConcepts({ limit: 1 })).length, 1);
    assert.strictEqual((await client.listConcepts()).length, 2);
  }
  // Plain lines become paragraphs, escaped; a read gives them back as lines.
  {
    const { client, calls } = clientWith([
      { _id: 'n2', title: 'Notes', revision: 0, content: '<p>a &lt;b&gt;</p><p>c</p>' },
      { _id: 'n2', title: 'Notes', revision: 0, content: '<p>a &lt;b&gt;</p><p>c</p>' }
    ]);
    await client.createWorkNote({ title: 'Notes', text: 'a <b>\nc', folderId: 'f1', operationId: 'caller-id' });
    assert.strictEqual(calls[0].method, 'POST');
    assert.strictEqual(calls[0].body.content, '<p>a &lt;b&gt;</p><p>c</p>');
    assert.strictEqual(calls[0].body.folder, 'f1');
    assert.strictEqual(calls[0].body.operationId, 'caller-id');
    assert.ok(calls[0].body.timeZone);
    assert.strictEqual((await client.getWorkNote({ noteId: 'n2' })).text, 'a <b>\nc');
  }
  // An update names the revision it read, touches only what it names, and ticks a line with an action.
  {
    const { client, calls } = clientWith([{ _id: 'l1', title: 'Send the quote', revision: 2, workItem: { kind: 'task', history: [{ type: 'complete', operationId: 'x' }] } }]);
    const line = await client.updateWorkNote({ noteId: 'l1', revision: 1, done: true });
    assert.strictEqual(calls[0].method, 'PUT');
    assert.deepStrictEqual(Object.keys(calls[0].body).sort(), ['expectedRevision', 'workActions']);
    assert.strictEqual(calls[0].body.expectedRevision, 1);
    assert.strictEqual(calls[0].body.workActions[0].type, 'complete');
    assert.strictEqual(line.done, true);
  }
  // A line's day is its last standing plan; moving it is a plan action.
  {
    const { client, calls } = clientWith([
      { entries: [], folders: [], items: [{ _id: 'l3', title: 'Call', workItem: { kind: 'task', plannedOn: '2026-11-03', history: [{ type: 'plan', operationId: 'p1', plannedOn: '2026-11-05' }, { type: 'plan', operationId: 'p2', plannedOn: '2026-11-09' }, { type: 'undo', operationId: 'u', undoOf: 'p2' }] } }] },
      { _id: 'l3', title: 'Call', revision: 4, workItem: { kind: 'task', plannedOn: '2026-11-03', history: [{ type: 'plan', operationId: 'p3', plannedOn: '2026-11-10' }] } }
    ]);
    assert.strictEqual((await client.listWork()).lines[0].plannedOn, '2026-11-05', 'an undone move does not count');
    const moved = await client.updateWorkNote({ noteId: 'l3', revision: 3, plannedOn: '2026-11-10' });
    assert.deepStrictEqual(calls[1].body.workActions.map(action => [action.type, action.plannedOn]), [['plan', '2026-11-10']]);
    assert.strictEqual(moved.plannedOn, '2026-11-10');
  }
  // A jot is kept as the plain text the day margin shows.
  {
    const jot = { _id: 'j1', title: '', revision: 1, content: 'a <b> & c', workItem: { kind: 'jot' } };
    const { client, calls } = clientWith([jot, jot, jot, jot]);
    await client.createWorkNote({ title: '', text: 'a <b> & c', line: { kind: 'jot' } });
    assert.strictEqual(calls[0].body.content, 'a <b> & c');
    assert.strictEqual((await client.getWorkNote({ noteId: 'j1' })).text, 'a <b> & c');
    await client.updateWorkNote({ noteId: 'j1', revision: 1, text: 'next' });
    assert.strictEqual(calls.at(-1).body.content, 'next');
  }
  // A project is a folder of kind project.
  {
    const { client, calls } = clientWith([{ _id: 'p2', name: 'Launch', kind: 'project' }]);
    assert.strictEqual((await client.createWorkFolder({ name: 'Launch', project: true })).kind, 'project');
    assert.strictEqual(calls[0].body.kind, 'project');
  }
};

run().then(() => console.log('work tests passed'));
