import apiClient from '../api';
import { createWorkOpenComposer } from './workOpenDrafts';
import { operationId, workDraftStorage, workContinuationStorage } from './workDrafts';
import { dayInZone, deviceTimeZone, displayDay, itemMetadata } from './workPlannerModel';
import { plainTextFrom } from '../utils/editorialText';
import { entryDay } from './workNoteEntries';
export { draftKey, operationId } from './workDrafts';

export const workAccount = token => {
  try { return String(JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).id || ''); }
  catch (_) { return ''; }
};
export const localDay = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
// One phrase search for every Work list: a note's title and its words.
export const matchesQuery = (note, query) => !query || `${noteTitle(note)} ${note.content || ''}`.toLowerCase().includes(query.toLowerCase());
export const noteTitle = note => {
  if (note?.title?.trim()) return note.title.trim();
  const blocks = note?.blocks?.filter(block => !(block.type === 'heading' && block.level === 2 && entryDay(block.text?.trim())));
  const content = note?.content?.replace(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi, (heading, text) => entryDay(plainTextFrom(text)) ? '' : heading);
  return noteWords({ blocks, content }).split('\n').find(line => line.trim())?.trim().slice(0, 80) || 'Untitled note';
};
export const boardIntent = place => `work-board:${place}`;
export const noteDate = note => displayDay(note?.occurredOn);
export const noteWords = note => note?.blocks?.length ? note.blocks.map(block => block.text || '').join('\n') : plainTextFrom(note?.content);
const body = (note, creating = false) => ({ ...(creating ? { capturedAt: note.capturedAt, timeZone: note.timeZone } : {}), ...(note.workItem ? { workItem: itemMetadata(note.workItem) } : {}), ...(note.workActions?.length ? { workActions: note.workActions } : {}), ...(!note.workItem ? { trashedAt: note.trashedAt || null } : {}), title: note.title || '', content: note.content || '', blocks: note.blocks || [], folder: note.folder?._id || note.folder || null, project: note.project?._id || note.project || null, occurredOn: note.occurredOn, withText: note.withText || '' });
const MATCHING_SERVER = 'Noeis is updating. Try again in a minute. Your writing stays here.';
const message = error => error?.response?.data?.error || 'Sync paused. Retry when you are connected.';

// The server owns notes. This session holds only unacknowledged edits beside them.
export function createWorkSession({ token, api = apiClient, storage = localStorage }) {
  const account = workAccount(token), writerId = operationId();
  const device = workDraftStorage(account, storage), receipts = workContinuationStorage(account, storage);
  let abort = new AbortController();
  const continuations = new Map();
  const options = { skipAuthHandling: true, headers: { Authorization: `Bearer ${token}` }, signal: abort.signal };
  let saved = {}, drafts = {}, folders = [], disposed = false, tick = 0, loadError = '', loading = true, authNeeded = false, compatible = null;
  let weeklyDraft = null;
  const listeners = new Set(), flights = new Map(), aliases = new Map();
  const isCurrent = () => !disposed && Boolean(account) && workAccount(storage.getItem('token') || '') === account;
  const emit = () => { tick += 1; listeners.forEach(listener => listener()); };
  const requestError = error => {
    if (error?.code === 'work_server_updating') return error.message;
    if (error?.response?.status === 401) { authNeeded = true; return 'Log in to sync.'; }
    return message(error);
  };
  const refreshDrafts = () => {
    try {
      for (const record of device.read()) {
        if (Object.values(drafts).some(draft => draft.draftId === record.draftId)) continue;
        const preferred = record.note._id || record.clientId || record.draftId;
        const id = drafts[preferred] ? record.draftId : preferred;
        drafts[id] = { ...record, saving: false, durable: true };
      }
    } catch (_) { loadError = 'Couldn’t read your unsaved drafts. Keep this page open while it saves.'; }
    Object.values(drafts).forEach(draft => { draft.durable = device.durable(draft); });
    emit();
  };
  const continuation = () => {
    try { receipts.read().forEach(pending => continuations.set(pending.operationId, continuations.get(pending.operationId) || pending)); }
    catch (_) { loadError = 'Your last “Continue” couldn’t be read.'; }
    return continuations.values().next().value || null;
  };
  const forgetContinuation = pending => { receipts.remove(pending); continuations.delete(pending.operationId); };
  continuation();
  refreshDrafts();
  const persist = id => {
    try { drafts[id] = device.write(drafts[id], writerId, id); return true; }
    catch (_) { drafts[id].durable = device.durable(drafts[id]); return false; }
  };
  const forget = id => {
    const draft = drafts[id];
    if (!draft) return;
    try { device.remove(draft); delete drafts[id]; return true; }
    catch (_) { draft.error = 'Saved writing could not be cleared from this device.'; return false; }
  };
  const keepSaved = (note, clientId = note._id) => {
    let linkedDurable = true;
    if (clientId !== note._id) {
      aliases.set(clientId, note._id); delete saved[clientId];
      // Retain a child's canonical link before the parent's local receipt clears.
      // Otherwise a reload between the two saves loses the in-memory alias.
      Object.entries(drafts).forEach(([id, draft]) => {
        if (![clientId, note._id].includes(draft.note.workItem?.noteId)) return;
        draft.note = { ...draft.note, workItem: { ...draft.note.workItem, noteId: note._id } };
        if (!persist(id)) linkedDurable = false;
      });
    }
    if (!saved[note._id] || saved[note._id].revision <= note.revision) {
      saved[note._id] = note;
      if (note.erasedAt) Object.entries(drafts).forEach(([id, draft]) => {
        if (draft.note._id !== note._id) return;
        // Erasure invalidates server copies, never silently discards unsaved device writing.
        if (draft.dirty) { draft.conflict = note; draft.error = 'The server copy was permanently erased. Your unsaved device draft remains here.'; persist(id); }
        else forget(id);
      });
    }
    return linkedDurable;
  };
  const entry = id => drafts[id]?.note || (saved[aliases.get(id) || id]?.erasedAt ? undefined : saved[aliases.get(id) || id]);
  const edit = (id, patch) => {
    if (!isCurrent()) return;
    const current = entry(id); if (!current) return;
    const previous = drafts[id];
    const changedFields = [...new Set([...(previous?.changedFields || []), ...Object.keys(patch).filter(key => key !== 'workActions')])];
    drafts[id] = { ...previous, changedFields, note: { ...current, ...patch }, version: (previous?.version || 0) + 1, dirty: true, error: '' };
    persist(id); emit();
  };
  const capture = (values = {}, identity = {}) => {
    const id = identity.id || `local-${operationId()}`;
    const capturedAt = values.capturedAt || new Date().toISOString(), timeZone = values.timeZone || deviceTimeZone();
    const takenOn = dayInZone(capturedAt, timeZone);
    saved[id] = { title: '', content: '', blocks: [], folder: null, project: null, occurredOn: takenOn, withText: '', ...values, capturedAt, takenOn, timeZone };
    drafts[id] = { note: saved[id], operationId: identity.intent || operationId(), version: 0, dirty: false, durable: false };
    emit(); return id;
  };
  // The first load shows itself; once Work has loaded, a refresh from another device's edits is quiet.
  const load = async () => {
    const request = { ...options }, quiet = compatible === true;
    if (!quiet) { loading = true; loadError = ''; emit(); }
    try {
      const { data } = await api.get('/api/work-notes', request); if (!isCurrent() || request.signal.aborted) return;
      compatible = Array.isArray(data.items);
      if (!compatible) { loadError = MATCHING_SERVER; return; }
      [...data.entries, ...data.items, ...(data.erasedEntries || [])].forEach(note => keepSaved(note));
      mergeFolders([...data.folders, ...(data.erasedProjects || []).map(project => ({ _id: project._id, revision: project.revision, deleted: { erasedAt: project.erasedAt } }))]);
    } catch (error) { if (isCurrent() && !request.signal.aborted) { const failure = requestError(error); if (!quiet) loadError = failure; } }
    finally { if (isCurrent() && !request.signal.aborted) { open.restoreParents(); loading = false; emit(); } }
  };
  const requireServer = async () => { if (compatible !== true) await load(); if (compatible !== true) throw Object.assign(new Error(loadError || MATCHING_SERVER), { code: 'work_server_updating' }); };
  const flush = id => {
    if (flights.has(id)) return flights.get(id);
    const run = async () => {
      while (isCurrent() && drafts[id]?.dirty && !drafts[id].conflict) {
        const linked = drafts[id].note.workItem?.noteId;
        const parentDraft = typeof linked === 'string' && (linked.startsWith('local-') ? linked : drafts[id].note.workItem?.origin && Object.entries(drafts).find(([, value]) => value.note._id === linked && !value.note.workItem)?.[0]);
        if (parentDraft && drafts[parentDraft]?.dirty) {
          if (!await flush(parentDraft) || !entry(parentDraft)?._id) { drafts[id].error = 'This linked note is waiting to sync. Both remain on this device.'; persist(id); emit(); return false; }
          drafts[id].note = { ...drafts[id].note, workItem: { ...drafts[id].note.workItem, noteId: entry(parentDraft)._id } }; persist(id);
        }
        const draft = drafts[id], version = draft.version, sent = draft.note, request = { ...options };
        draft.saving = true; draft.error = ''; emit();
        try {
          await requireServer();
          if (!isCurrent() || request.signal.aborted) return false;
          if (drafts[id]?.conflict?.erasedAt || saved[sent._id]?.erasedAt) { draft.saving = false; emit(); return false; }
          const creating = !sent._id;
          if (creating && !draft.createBody) { draft.createBody = body(sent, true); persist(id); }
          const { data } = creating
            ? await api.post('/api/work-notes', { ...draft.createBody, operationId: draft.operationId }, request)
            : await api.put(`/api/work-notes/${sent._id}`, { ...body(sent), expectedRevision: sent.revision, ...(sent.workingState ? { workingState: { nextTimeLine: sent.workingState.nextTimeLine } } : {}) }, request);
          if (!isCurrent() || request.signal.aborted) return false;
          const latest = drafts[id];
          if (creating && data.revision > 0) {
            latest.conflict = data; latest.saving = false; persist(id); emit(); return false;
          }
          if (data._actionReplay && (latest.changedFields || []).some(key => JSON.stringify(key === 'workItem' ? itemMetadata(sent.workItem) : sent[key]) !== JSON.stringify(key === 'workItem' ? itemMetadata(data.workItem) : data[key]))) {
            latest.conflict = data; latest.saving = false; persist(id); emit(); return false;
          }
          if (!keepSaved(data, id)) { latest.saving = false; latest.error = 'Linked writing could not be kept on this device. Keep this page open and retry.'; emit(); return false; }
          if (latest.version === version && !creating) { if (!forget(id)) { emit(); return false; } }
          else {
            const acknowledged = new Set((data.workItem?.history || []).map(event => event.operationId));
            // A replay can return newer remote metadata. Carry only actual local edits into it.
            const pending = data._actionReplay ? Object.fromEntries((latest.changedFields || []).map(key => [key, latest.note[key]])) : latest.note;
            latest.note = { ...data, ...pending, ...(data.workItem ? { workItem: { ...data.workItem, ...pending.workItem, ...(data.workItem.origin ? { origin: data.workItem.origin } : {}), history: data.workItem.history }, workActions: (latest.note.workActions || []).filter(action => !acknowledged.has(action.operationId)) } : {}), _id: data._id, revision: data.revision }; persist(id);
          }
          emit();
        } catch (error) {
          if (!isCurrent() || request.signal.aborted) return false;
          const latest = drafts[id]; latest.saving = false;
          if (error?.response?.status === 409 && error.response.data?.current) latest.conflict = error.response.data.current;
          latest.error = requestError(error);
          persist(id); emit(); return false;
        }
      }
      return !drafts[id]?.dirty;
    };
    const promise = run().finally(() => flights.delete(id)); flights.set(id, promise); return promise;
  };
  const records = () => [
    ...Object.entries(saved).filter(([id]) => !drafts[id] && !Object.values(drafts).some(draft => draft.note._id === id)).map(([id, note]) => ({ ...note, clientId: id })),
    ...Object.entries(drafts).map(([id, draft]) => ({ ...draft.note, clientId: id, localVersion: Object.values(drafts).some(other => other !== draft && draft.note._id && other.note._id === draft.note._id) }))
  ].filter(note => !note.erasedAt);
  const mergeFolders = incoming => {
    const all = new Map(folders.map(folder => [folder._id, folder]));
    incoming.forEach(folder => { if (!all.has(folder._id) || (all.get(folder._id).revision || 0) <= (folder.revision || 0)) all.set(folder._id, folder); });
    folders = [...all.values()].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || (a.name || '').localeCompare(b.name || ''));
  };
  const open = createWorkOpenComposer({
    account, storage, isCurrent, entry, capture, edit, emit,
    identity: id => entry(id)?.operationId || drafts[id]?.operationId || entry(id)?._id || id,
    findItem: intent => records().find(note => note.workItem && note.operationId === intent),
    findNote: intent => records().find(note => !note.workItem && note.operationId === intent),
    retain: id => !drafts[id]?.dirty || persist(id),
    retainParent: id => {
      if (entry(id)?._id) return true;
      // Explicit Add commits a real parent even when its prose is still blank.
      if (!drafts[id]?.dirty) edit(id, { title: entry(id)?.title || '' });
      return persist(id);
    }
  });
  const mutateProjectDeletion = async (projectId, action, body) => {
    if (!isCurrent()) return null;
    await requireServer();
    if (!isCurrent()) return null;
    if (action === 'delete' && Object.values(drafts).some(draft => draft.dirty)) throw new Error('Your writing changed. Save it, then review this deletion again.');
    const request = { ...options };
    try {
      const { data } = await api.post(`/api/work-notes/projects/${projectId}/${action}`, body, request);
      if (!isCurrent() || request.signal.aborted) return null;
      mergeFolders([data.project]);
      data.entries.forEach(note => keepSaved(note));
      emit(); return data;
    } catch (error) {
      if (isCurrent() && !request.signal.aborted) throw Object.assign(new Error(requestError(error)), { cause: error });
      return null;
    }
  };
  return {
    account, entry, edit, capture, flush, isCurrent, refreshDrafts, open,
    resume(nextToken = storage.getItem('token') || '') {
      if (workAccount(nextToken) !== account || workAccount(storage.getItem('token') || '') !== account) return false;
      if (disposed || options.headers.Authorization !== `Bearer ${nextToken}`) {
        abort.abort(); disposed = false; abort = new AbortController(); options.signal = abort.signal;
        if (options.headers.Authorization !== `Bearer ${nextToken}`) authNeeded = false;
        options.headers = { Authorization: `Bearer ${nextToken}` }; emit();
      }
      return true;
    },
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    snapshot: () => tick,
    entries: () => records().filter(note => !note.workItem && !note.trashedAt),
    trashed: () => records().filter(note => !note.workItem && note.trashedAt),
    trash(id) {
      const note = entry(id); if (!isCurrent() || !note || note.workItem) return Promise.resolve(false);
      edit(id, { trashedAt: note.trashedAt || new Date().toISOString() }); return flush(id);
    },
    restore(id) {
      const note = entry(id); if (!isCurrent() || !note || note.workItem) return Promise.resolve(false);
      edit(id, { trashedAt: null }); return flush(id);
    },
    items: () => records().filter(note => note.workItem && !['week', 'board'].includes(note.workItem.kind) && !note.trashedAt),
    deletedTasks: () => records().filter(note => note.trashedAt && !note.deletionBatchId && ['task', 'question'].includes(note.workItem?.kind)),
    async setTaskDeleted(id, deleted, undoRevision) {
      if (!isCurrent()) return null;
      // Flush the card first. Never hide unsynced writing or replay an edit as a deletion.
      if (deleted && !await flush(id)) throw new Error(this.status(id));
      await requireServer();
      if (!isCurrent()) return null;
      const task = entry(id);
      if (!task?._id || !['task', 'question'].includes(task.workItem?.kind) || task.deletionBatchId || drafts[id]?.dirty) throw new Error('This task changed. Review it again.');
      // Undo belongs to one deletion. A refresh can replace it with a later one.
      if (undoRevision !== undefined && task.revision !== undoRevision) throw new Error('This task changed since deletion. Review it in Deleted.');
      if (Boolean(task.trashedAt) === deleted) return task;
      const request = { ...options };
      try {
        const { data } = await api.put('/api/work-notes/' + task._id, { expectedRevision: task.revision, trashedAt: deleted ? new Date().toISOString() : null }, request);
        if (!isCurrent() || request.signal.aborted) return null;
        keepSaved(data); emit(); return data;
      } catch (error) {
        if (!isCurrent() || request.signal.aborted) return null;
        const current = error?.response?.data?.current;
        if (current?._id === task._id) {
          keepSaved(current); emit();
          // A previous attempt may have succeeded before its reply was lost.
          if (!current.deletionBatchId && current.revision === task.revision + 1 && Boolean(current.trashedAt) === deleted) return current;
          throw new Error('This task changed elsewhere. Review it again.');
        }
        throw new Error(requestError(error));
      }
    },
    weeks: () => records().filter(note => note.workItem?.kind === 'week'),
    // One board per place, named by the place, so every device opens and creates the same one.
    board: place => records().find(note => note.workItem?.kind === 'board' && [note.clientId, note.operationId].includes(boardIntent(place))),
    // Memory-only UI recovery belongs to this account, not the note draft queue.
    weeklyDraft: () => workAccount(storage.getItem('token') || '') === account ? weeklyDraft : null,
    hasWeeklyDraft: () => Boolean(weeklyDraft),
    setWeeklyDraft(value) { if (isCurrent()) weeklyDraft = value; },
    folders: () => folders.filter(folder => !folder.deleted?.erasedAt && (!folder.deleted || folder.deleted.restoredAt)),
    deletedProjects: () => folders.filter(folder => folder.deleted && !folder.deleted.restoredAt && !folder.deleted.erasedAt),
    async previewProjectDeletion(projectId) {
      if (!isCurrent()) return null;
      await requireServer();
      if (!isCurrent()) return null;
      if (Object.values(drafts).some(draft => draft.dirty)) throw new Error('Save or resolve your pending changes before deleting a project.');
      const request = { ...options };
      const { data } = await api.get(`/api/work-notes/projects/${projectId}/delete-preview`, request);
      return isCurrent() && !request.signal.aborted ? data : null;
    },
    async deleteProject(projectId, preview, intent, { autoErase = false } = {}) {
      if (Object.values(drafts).some(draft => draft.dirty)) throw new Error('Your writing changed. Save it, then review this deletion again.');
      return mutateProjectDeletion(projectId, 'delete', { expectedRevision: preview.revision, reviewToken: preview.reviewToken, operationId: intent, ...(autoErase ? { autoErase: true } : {}) });
    },
    restoreProject(project) {
      return mutateProjectDeletion(project._id, 'restore', { operationId: project.deleted.batchId });
    },
    loading: () => loading,
    error: () => loadError,
    authNeeded: () => authNeeded,
    load,
    compatible: () => compatible,
    async saveWeek(week, priorities, expectedRevision = null, timeZone = deviceTimeZone()) {
      if (!isCurrent()) return null;
      await requireServer();
      if (!isCurrent()) return null;
      const request = { ...options };
      try {
        const { data } = await api.put(`/api/work-notes/weeks/${week}`, { priorities, expectedRevision, timeZone }, request);
        if (!isCurrent() || request.signal.aborted) return null;
        keepSaved(data); emit(); return data;
      } catch (error) {
        if (!isCurrent() || request.signal.aborted) return null;
        const current = error?.response?.data?.current;
        if (current?.workItem?.kind === 'week') keepSaved(current);
        const detail = requestError(error); emit();
        throw Object.assign(new Error(detail), { current, cause: error });
      }
    },
    async addFolder(name, intent = operationId(), kind = 'folder', parentFolderId = null) {
      if (!isCurrent()) return null;
      await requireServer();
      if (!isCurrent()) return null;
      const request = { ...options };
      try {
        const { data } = await api.post('/api/work-notes/folders', { name, kind, parentFolderId, operationId: intent }, request);
        if (!isCurrent() || request.signal.aborted) return null; mergeFolders([data]); emit(); return data;
      } catch (error) {
        if (isCurrent() && !request.signal.aborted) { requestError(error); emit(); }
        throw error;
      }
    },
    // The server drafts the week as a new Work note; it arrives here like any other saved note.
    async draftWeekEdition({ through, timeZone, intent }) {
      if (!isCurrent()) return null;
      await requireServer();
      const request = { ...options };
      try {
        const { data } = await api.post('/api/work-notes/week-edition', { through, timeZone, operationId: intent }, request);
        if (!isCurrent() || request.signal.aborted) return null;
        if (data.note) { keepSaved(data.note); emit(); }
        return data;
      } catch (error) {
        if (isCurrent() && !request.signal.aborted) throw Object.assign(new Error(requestError(error)), { cause: error });
        return null;
      }
    },
    action(id, action, patch) {
      const note = entry(id); if (!isCurrent() || !note?.workItem) return null;
      const next = { operationId: operationId(), actionAt: new Date().toISOString(), timeZone: note.timeZone || deviceTimeZone(), ...action };
      edit(id, { ...patch, workActions: [...(note.workActions || []), next] }); return next.operationId;
    },
    rebaseItem(id) {
      const draft = drafts[id], current = draft?.conflict;
      if (!current?.workItem || !isCurrent()) return;
      const acknowledged = new Set((current.workItem.history || []).map(action => action.operationId));
      const note = { ...draft.note, revision: current.revision, workItem: { ...current.workItem, ...itemMetadata(draft.note.workItem), history: current.workItem.history }, workActions: (draft.note.workActions || []).filter(action => !acknowledged.has(action.operationId)) };
      drafts[id] = { ...draft, note, conflict: null, version: draft.version + 1, error: '' }; keepSaved(current, id); persist(id); emit();
    },
    async updateFolder(folder, patch, intent = operationId()) {
      if (!isCurrent()) return null;
      await requireServer();
      if (!isCurrent()) return null;
      const request = { ...options };
      try {
        const { data } = await api.put(`/api/work-notes/folders/${folder._id}`, { ...patch, expectedRevision: folder.revision || 0, operationId: intent }, request);
        if (!isCurrent() || request.signal.aborted) return null; mergeFolders([data]); emit(); return data;
      } catch (error) { if (isCurrent()) { requestError(error); emit(); } throw error; }
    },
    async reorderFolders(ids, intent = operationId()) {
      if (!isCurrent()) return null;
      await requireServer();
      if (!isCurrent()) return null;
      const request = { ...options };
      try {
        const { data } = await api.post('/api/work-notes/folders/order', { operationId: intent, order: ids.map(id => ({ id, revision: folders.find(folder => folder._id === id)?.revision || 0 })) }, request);
        if (!isCurrent() || request.signal.aborted) return null; mergeFolders(data.folders); emit(); return data.folders;
      } catch (error) { if (isCurrent()) { requestError(error); emit(); } throw error; }
    },
    continuation,
    async continueFrom(source, intent, { timeZone = deviceTimeZone() } = {}) {
      if (!isCurrent()) throw new Error('The account changed.');
      await requireServer();
      if (!isCurrent()) throw new Error('The account changed.');
      const held = continuation();
      if (held && (held.operationId !== intent || held.source._id !== source._id)) throw new Error('Finish the last “Continue” first.');
      const request = { ...options };
      const capturedAt = new Date().toISOString();
      const pending = held || { source, operationId: intent, capturedAt, timeZone, occurredOn: dayInZone(capturedAt, timeZone) };
      try { receipts.write(pending); }
      catch (_) { throw new Error('This device is out of space. Free some up and try again.'); }
      continuations.set(pending.operationId, pending);
      const confirmed = pending.source;
      try {
        const { data } = await api.post(`/api/work-notes/${confirmed._id}/continue`, {
          operationId: pending.operationId, expectedRevision: confirmed.revision,
          ...(Number.isInteger(confirmed.workingState?.revision) ? { expectedWorkbenchRevision: confirmed.workingState.revision } : {}), occurredOn: pending.occurredOn, ...(pending.capturedAt ? { capturedAt: pending.capturedAt, timeZone: pending.timeZone } : {})
        }, request);
        if (!isCurrent() || request.signal.aborted) return null;
        keepSaved(confirmed); keepSaved(data); forgetContinuation(pending); emit(); return data._id;
      } catch (error) {
        if (isCurrent() && !request.signal.aborted) { requestError(error); emit(); }
        if (error?.response?.status === 409) { forgetContinuation(pending); }
        throw error;
      }
    },
    conflict: id => drafts[id]?.conflict,
    useServer(id) { if (!drafts[id]?.conflict) return; if (keepSaved(drafts[id].conflict, id)) forget(id); emit(); },
    saveAsNew(id) { const local = body(entry(id)); const workingState = entry(id).workingState; this.useServer(id); const copy = capture(local); edit(copy, { workingState }); return copy; },
    // What is wrong with a draft's save, or '' while saving works.
    trouble(id) {
      const draft = drafts[id];
      if (!draft?.dirty) return '';
      draft.durable = device.durable(draft);
      if (!draft.durable) return 'Not saved on this device. Keep this page open.';
      if (draft.conflict?.erasedAt) return 'The server copy was permanently erased. Your unsaved device draft remains here.';
      if (draft.conflict) return draft.note.workItem && draft.error ? `${draft.error} Both versions are kept.` : 'This note changed elsewhere. Both versions are kept.';
      return draft.error ? `${draft.error} On this device.` : '';
    },
    status(id) {
      const draft = drafts[id];
      if (!draft?.dirty) return entry(id)?._id ? 'Saved' : 'Start writing';
      return this.trouble(id) || (draft.saving ? 'Saving…' : 'On this device');
    },
    pending: () => Object.entries(drafts).filter(([, draft]) => draft.dirty).map(([id, draft]) => { draft.durable = device.durable(draft); return [id, draft]; }),
    canLeave: () => open.canLeave() && Object.values(drafts).every(draft => !draft.dirty || device.durable(draft)),
    discard(id) { forget(id); if (!saved[id]?._id) delete saved[id]; emit(); },
    removeDrafts() { device.removeAll(); receipts.removeAll(); open.removeAll(); drafts = {}; continuations.clear(); emit(); },
    dispose() { disposed = true; abort.abort(); listeners.clear(); }
  };
}
