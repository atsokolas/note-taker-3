import { Node } from '@tiptap/core';

// Handwriting kept as the strokes themselves. The saved HTML is the drawing (an SVG on a
// 1000-wide page), so it redraws at any width, syncs with the note and reads anywhere.
const SVG = 'http://www.w3.org/2000/svg', WIDTH = 1000, START = 360, GROW = 240;

export const strokePath = points => points.map(([x, y], at) => `${at ? 'L' : 'M'}${x} ${y}`).join('') + (points.length === 1 ? 'l0 0.1' : '');
export const readStrokes = element => [...element.querySelectorAll('path')].map(path =>
  (path.getAttribute('d') || '').match(/[ML]-?[\d.]+ -?[\d.]+/g)?.map(pair => pair.slice(1).split(' ').map(Number)) || []
).filter(points => points.length);
// The page lengthens as you write near its foot, like turning to fresh paper.
export const heightFor = (height, points) => Math.max(height, ...points.map(([, y]) => Math.ceil((y + 80) / GROW) * GROW));

const pathNode = points => { const path = document.createElementNS(SVG, 'path'); path.setAttribute('d', strokePath(points)); return path; };

export const WorkInk = Node.create({
  name: 'workInk',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: () => ({
    strokes: { default: [], rendered: false, parseHTML: readStrokes },
    height: { default: START, rendered: false, parseHTML: element => Number(element.getAttribute('data-height')) || START }
  }),
  parseHTML: () => [{ tag: 'figure[data-ink]' }],
  renderHTML: ({ node }) => ['figure', { 'data-ink': '', 'data-height': node.attrs.height },
    [`${SVG} svg`, { viewBox: `0 0 ${WIDTH} ${node.attrs.height}` }, ...node.attrs.strokes.map(points => [`${SVG} path`, { d: strokePath(points) }])]],
  addCommands() { return { insertInk: () => ({ commands }) => commands.insertContent([{ type: this.name }, { type: 'paragraph' }]) }; },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      let current = node, live = null;
      const dom = Object.assign(document.createElement('figure'), { className: 'work-ink', contentEditable: 'false' });
      const svg = document.createElementNS(SVG, 'svg');
      const caption = Object.assign(document.createElement('figcaption'), { textContent: 'Write or draw here with Apple Pencil' });
      const tools = Object.assign(document.createElement('span'), { className: 'work-ink-tools' });
      const tool = (label, act) => tools.appendChild(Object.assign(document.createElement('button'), { type: 'button', textContent: label, onclick: act }));
      dom.append(svg, caption, tools);
      const save = attrs => editor.view.dispatch(editor.state.tr.setNodeMarkup(getPos(), undefined, { ...current.attrs, ...attrs }));
      tool('Undo stroke', () => save({ strokes: current.attrs.strokes.slice(0, -1) }));
      tool('Remove drawing', () => { const at = getPos(); editor.view.dispatch(editor.state.tr.delete(at, at + current.nodeSize)); });
      const draw = () => {
        svg.setAttribute('viewBox', `0 0 ${WIDTH} ${current.attrs.height}`);
        svg.replaceChildren(...current.attrs.strokes.map(pathNode));
        dom.toggleAttribute('data-empty', !current.attrs.strokes.length);
      };
      const at = event => { const box = svg.getBoundingClientRect(), scale = WIDTH / box.width; return [Math.round((event.clientX - box.left) * scale), Math.round((event.clientY - box.top) * scale)]; };
      // Pencil and mouse write; a finger still scrolls the page and Scribble stays out of the drawing.
      svg.addEventListener('pointerdown', event => {
        if (event.pointerType === 'touch' || !editor.isEditable) return;
        event.preventDefault(); svg.setPointerCapture(event.pointerId);
        live = { id: event.pointerId, points: [at(event)], path: pathNode([at(event)]) }; svg.appendChild(live.path);
      });
      // Only the pointer that began the stroke draws it: a palm resting on the glass never adds to or ends it.
      const own = event => live?.id === event.pointerId;
      svg.addEventListener('pointermove', event => {
        if (!own(event)) return;
        for (const sample of event.getCoalescedEvents?.() || [event]) {
          const [x, y] = at(sample), [px, py] = live.points[live.points.length - 1];
          if (Math.hypot(x - px, y - py) >= 2) live.points.push([x, y]);
        }
        live.path.setAttribute('d', strokePath(live.points));
      });
      const lift = event => { if (!own(event)) return; const { points } = live; live = null; save({ strokes: [...current.attrs.strokes, points], height: heightFor(current.attrs.height, points) }); };
      svg.addEventListener('pointerup', lift); svg.addEventListener('pointercancel', lift);
      const stylus = event => { if ([...event.touches].some(touch => touch.touchType === 'stylus')) event.preventDefault(); };
      svg.addEventListener('touchstart', stylus, { passive: false }); svg.addEventListener('touchmove', stylus, { passive: false });
      draw();
      return {
        dom,
        update: next => { if (next.type !== current.type) return false; current = next; if (!live) draw(); return true; },
        stopEvent: event => dom.contains(event.target),
        ignoreMutation: () => true
      };
    };
  }
});
