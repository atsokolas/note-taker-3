import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { WorkInk, heightFor, strokePath } from './workInk';

const page = content => new Editor({ extensions: [StarterKit, WorkInk], content });

test('a drawing saves as an SVG of its strokes and reads back the same', () => {
  const html = '<figure data-ink="" data-height="480"><svg viewBox="0 0 1000 480"><path d="M10 20L30 40L50 45"></path><path d="M5 5l0 0.1"></path></svg></figure><p>after</p>';
  const editor = page(html);
  const ink = editor.state.doc.firstChild;
  expect(ink.type.name).toBe('workInk');
  expect(ink.attrs).toEqual({ strokes: [[[10, 20], [30, 40], [50, 45]], [[5, 5]]], height: 480 });
  expect(page(editor.getHTML()).getJSON()).toEqual(editor.getJSON());
  editor.destroy();
});

test('Draw by hand puts a fresh sheet in the note with a line to keep writing on', () => {
  const editor = page('<p>Meeting</p>');
  editor.chain().focus('end').insertInk().run();
  expect(editor.getJSON().content.map(node => node.type)).toEqual(['paragraph', 'workInk', 'paragraph']);
  expect(editor.getHTML()).toContain('<figure data-ink="" data-height="360"><svg viewBox="0 0 1000 360"></svg></figure>');
  editor.destroy();
});

test('the sheet lengthens only when writing reaches its foot', () => {
  expect(heightFor(360, [[0, 100]])).toBe(360);
  expect(heightFor(360, [[0, 300]])).toBe(480);
  expect(strokePath([[1, 2]])).toBe('M1 2l0 0.1');
});
