import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useCombinedRefs } from '@dnd-kit/utilities';
import {
  DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors
} from '@dnd-kit/core';
import { orderReading } from '../../api/readingRoom';
import { readingSections } from './LibraryLinks';
import { moveReadingItem } from './ReadingMove';
import { useReading } from './readingModel';

export function useReadingActions(onOrdered) {
  const { list, failed, refresh, applyOrder } = useReading();
  const [message, say] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (change, receipt, onSaved = refresh) => {
    if (busy) return;
    setBusy(true);
    say('');
    try {
      const result = await change();
      say(receipt || result);
      onSaved();
    } catch (error) {
      say(error.response?.data?.error || 'That change didn’t save. Try again.');
      refresh();
    } finally {
      setBusy(false);
    }
  };
  const drop = ({ item, lane, index }, targetLane, to = 0) => {
    const { label, placement } = readingSections[targetLane];
    if (lane === targetLane) {
      if (index === to || lane === 'saw') return;
      const rows = list[lane].slice();
      rows.splice(to, 0, rows.splice(index, 1)[0]);
      return act(
        () => orderReading(lane, rows.map(row => row.id)),
        'Reading order saved.',
        () => {
          applyOrder(lane, rows);
          onOrdered?.();
        }
      );
    }
    if (item.book) return;
    act(async () => {
      const articleId = await moveReadingItem(item, placement);
      if (targetLane !== 'saw') {
        const id = targetLane === 'next' && item.writer ? item.writer._id : articleId;
        const ids = list[targetLane].map(row => row.id);
        ids.splice(to, 0, id);
        try {
          await orderReading(targetLane, ids);
        } catch {
          return 'Added to ' + label + '. Drag it again to set the order.';
        }
      }
      onOrdered?.();
      return 'Moved to ' + label + '.';
    });
  };
  return { list, failed, refresh, busy, message, say, act, drop };
}

// The heading, shelf shortcut and section all point to the same destination.
// Rows in both ordered lists are insertion targets. Inbox stays chronological.
function readingTarget({ active, pointerCoordinates }) {
  if (!pointerCoordinates) return [];
  const { x, y } = pointerCoordinates;
  const hit = document.elementFromPoint(x, y);
  const target = hit?.closest('[data-reading-drop]');
  if (!target || hit.closest('[data-dragging]')) return [];
  const id = target.dataset.readingDrop;
  const { lane, index, item } = active.data.current;
  if (item.book && id !== readingSections.reading.placement && target.dataset.readingLane !== 'reading') return [];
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
    if (over) drop(active.data.current, over.data.current.lane, over.data.current.index);
  };
  return <DndContext sensors={sensors} collisionDetection={readingTarget}
    onDragStart={({ active }) => setDragged(active.data.current.item)}
    onDragEnd={finish} onDragCancel={() => setDragged(null)}>
    {children}
    {createPortal(<DragOverlay modifiers={[atPointer]} dropAnimation={null} style={{ pointerEvents: 'none' }}>
      {dragged && <span className="reading-drag-title">{dragged.title}</span>}
    </DragOverlay>, document.body)}
  </DndContext>;
}

export function ReadingSection({ lane, children, className = 'reading-section' }) {
  const destination = readingSections[lane];
  const { setNodeRef, isOver } = useDroppable({ id: destination.placement, data: { lane } });
  return <section ref={setNodeRef} className={className + ' is-' + lane} aria-labelledby={destination.id}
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
    drop(source, lane, index + offset);
  };
  if (lane === 'saw' || count < 2) return <span className="reading-grip" aria-hidden="true">{dots}</span>;
  return <div className="reading-grip">
    <button type="button" aria-expanded={menu} aria-label={'Reorder ' + item.title}
      onClick={() => show(!menu)}>{dots}</button>
    {menu && <div>
      {index > 0 && <button type="button" onClick={() => step(-1)}>Up</button>}
      {index < count - 1 && <button type="button" onClick={() => step(1)}>Down</button>}
    </div>}
  </div>;
}

export function ReadingRow({ item, lane, index, count, fading, children, drop, as: Row = 'li', className = 'reading-row' }) {
  const source = { item, lane, index };
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: item.id, data: source });
  const ordered = lane !== 'saw';
  const { setNodeRef: setTarget, isOver, active } = useDroppable({
    id: item.id, disabled: !ordered, data: { lane, index }
  });
  const rowRef = useCombinedRefs(setNodeRef, setTarget);
  const start = event => {
    const handle = event.target.closest('.reading-grip');
    if (!handle && (event.pointerType !== 'mouse' || event.target.closest('button, details, .reading-cover'))) return;
    if (event.target.closest('.reading-grip div')) return;
    listeners?.onPointerDown(event);
  };
  const after = active?.data.current.lane === lane && active.data.current.index < index;
  return <Row ref={rowRef} className={className} data-reading-lane={lane}
    data-fading={fading || undefined} data-dragging={isDragging || undefined}
    data-reading-drop={ordered ? item.id : undefined} data-insert={isOver ? after ? 'after' : 'before' : undefined}
    onPointerDown={start} onDragStart={event => event.preventDefault()}>
    <Grip source={source} count={count} drop={drop} />
    {children}
  </Row>;
}
