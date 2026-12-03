import { fileIn, isWithin, placeOf } from './workProjects';

const records = [{ _id: 'p', kind: 'project' }, { _id: 'specs', kind: 'folder', parentFolderId: 'p' }, { _id: 'drafts', kind: 'folder', parentFolderId: 'specs' }, { _id: 'meetings', kind: 'folder' }];

test('filing in a project, or any folder inside one, makes the note part of it', () => {
  expect(fileIn('p', records)).toEqual({ folder: null, project: 'p' });
  expect(fileIn('drafts', records)).toEqual({ folder: 'drafts', project: 'p' });
  expect(fileIn('meetings', records)).toEqual({ folder: 'meetings' });
  expect(fileIn('', records)).toEqual({ folder: null, project: null });
});

test('a note is listed in its folder, else its project, else the Inbox', () => {
  expect(placeOf({ folder: { _id: 'meetings' }, project: 'p' })).toBe('meetings');
  expect(placeOf({ folder: null, project: 'p' })).toBe('p');
  expect(placeOf({ folder: null, project: null })).toBe('');
});

test('a done project no longer claims the notes filed in its folders', () => {
  const done = records.map(record => record._id === 'p' ? { ...record, archivedAt: '2026-12-01' } : record);
  expect(fileIn('specs', done)).toEqual({ folder: 'specs' });
});

test('a folder is within every place above it, and never within its own children', () => {
  expect(isWithin('drafts', 'p', records)).toBe(true);
  expect(isWithin('drafts', 'specs', records)).toBe(true);
  expect(isWithin('specs', 'drafts', records)).toBe(false);
});
