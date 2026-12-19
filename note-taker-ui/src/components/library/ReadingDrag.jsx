import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useCombinedRefs } from '@dnd-kit/utilities';
import {
  DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors
} from '@dnd-kit/core';
import { readingSections } from './LibraryLinks';

// The heading, shelf shortcut and section all point to the same destination.
// Only Up next has positions. Reading now and Inbox put a moved piece first.
function readingTarget({ active, pointerCoordinates }) {
  if (!pointerCoordinates) return [];
  const { x, y } = pointerCoordinates;
  const hit = document.elementFromPoint(x, y);
  const target = hit?.closest('[data-reading-drop]');
  if (!target || hit.closest('[data-dragging]')) return [];
  const id = target.dataset.readingDrop;
  const { lane, index } = active.data.current;
  if (id === readingSections[lane].placement && (lane === 'saw' || index === 0)) return [];
  if (id === active.id) return [];
  return [{ id }];
}

const atPointer = ({ transform, activatorEvent, activeNodeRect }) => !activatorEvent || !activeNodeRect ? transform : ({
  ...transform,
  x: transform.x + activatorEvent.clientX - activeNodeRect.left + 12,
  y: transform.y + activatorEvent.clientY - activeNodeRect.top + 12
});

export function ReadingDrag({ children, drop }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [dragged, setDragged] = useState(null);
  const finish = ({ active, over }) => {
    setDragged(null);
    if (over) drop(active.data.current, over.data.current.destination, over.data.current.index);
  };
  return <DndContext sensors={sensors} collisionDetection={readingTarget}
    onDragStart={({ active }) => setDragged(active.data.current.item)}
    onDragEnd={finish} onDragCancel={() => setDragged(null)}>
    <div className="library-catalogue-layout">{children}</div>
    {createPortal(<DragOverlay modifiers={[atPointer]} dropAnimation={null} style={{ pointerEvents: 'none' }}>
      {dragged && <span className="reading-drag-title">{dragged.title}</span>}
    </DragOverlay>, document.body)}
  </DndContext>;
}

export function ReadingSection({ lane, children }) {
  const destination = readingSections[lane];
  const { setNodeRef, isOver } = useDroppable({ id: destination.placement, data: { destination } });
  return <section ref={setNodeRef} className={'reading-section is-' + lane} aria-labelledby={destination.id}
    data-reading-drop={destination.placement} data-receiving={isOver || undefined}>{children}</section>;
}

const dots = <svg width="10" height="18" aria-hidden="true">{[3,8,13].map(y => (
  <path key={y} d={'M1 ' + y + 'h2m3 0h2'} stroke="currentColor" strokeWidth="2" />
))}</svg>;

function Grip({ source, count, drop }) {
  const [menu, show] = useState(false);
  const { lane, item, index } = source;
  const step = offset => {
    show(false);
    drop(source, readingSections.next, index + offset);
  };
  if (lane !== 'next' || count < 2) return <span className="reading-grip" aria-hidden="true">{dots}</span>;
  return <div className="reading-grip">
    <button type="button" aria-expanded={menu} aria-label={'Reorder ' + item.title}
      onClick={() => show(!menu)}>{dots}</button>
    {menu && <div>
      {index > 0 && <button type="button" onClick={() => step(-1)}>Up</button>}
      {index < count - 1 && <button type="button" onClick={() => step(1)}>Down</button>}
    </div>}
  </div>;
}

export function ReadingRow({ item, lane, index, count, fading, children, drop }) {
  const source = { item, lane, index };
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: item.id, data: source, disabled: item.book });
  const queued = lane === 'next';
  const { setNodeRef: setTarget, isOver, active } = useDroppable({
    id: item.id, disabled: !queued, data: { destination: readingSections.next, index }
  });
  const rowRef = useCombinedRefs(setNodeRef, setTarget);
  const start = event => {
    const handle = event.target.closest('.reading-grip');
    if (!handle && (event.pointerType !== 'mouse' || event.target.closest('button, details, .reading-cover'))) return;
    if (event.target.closest('.reading-grip div')) return;
    listeners?.onPointerDown(event);
  };
  const after = active?.data.current.lane === 'next' && active.data.current.index < index;
  return <li ref={rowRef} className="reading-row"
    data-fading={fading || undefined} data-dragging={isDragging || undefined}
    data-reading-drop={queued ? item.id : undefined} data-insert={isOver ? after ? 'after' : 'before' : undefined}
    onPointerDown={item.book ? undefined : start}
    onDragStart={event => { if (!item.book) event.preventDefault(); }}>
    {!item.book && <Grip source={source} count={count} drop={drop} />}
    {children}
  </li>;
}
