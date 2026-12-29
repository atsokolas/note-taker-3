// Keep the chosen order. Unranked arrivals follow in each list's usual order.
const arrange = (rows, saved, direction) => {
  const order = new Map((saved || []).map((key, index) => [String(key), index]));
  const rank = item => order.get(item.id) ?? order.size;
  const time = row => new Date(row.at || 0).getTime();
  rows.sort((a, b) => rank(a) - rank(b) || direction * (time(a) - time(b)) || a.id.localeCompare(b.id));
  return order.has(rows[0]?.id);
};

// One reversible edit per account. An agent may only undo its own edit.
const queueStatus = ({ version = 0, pins = [], previous = null } = {}, token = null) => ({
  version,
  pins: pins.map(String),
  canUndo: Boolean(previous && (!token || String(previous.tokenId) === String(token.id))),
  agent: previous?.agent || ''
});

const queueView = ({ next, state = {} }, token) => {
  const { version, pins, canUndo } = queueStatus(state, token);
  const pinned = new Set(pins);
  return {
    version, canUndo,
    items: next.map(({ id, title, by, minutes, left }) => ({
      id, title, by, minutes: left || minutes, pinned: pinned.has(id)
    }))
  };
};

// A writer's queue ID opens the volume. Its current article ID lets the reader skip the piece already open.
const readerQueue = ({ next, state }) => ({
  upNext: { version: state.version ?? 0 },
  next: next.map(({ id, title, by, book, page, ratio, minutes, left, writer }) => ({
    id, title, by, book, page, ratio, minutes, left,
    writer: writer && { _id: writer._id, name: writer.name, current: { articleId: writer.current.articleId } }
  }))
});

const conflict = { status: 409, error: 'Up next changed. Review the latest order and try again.' };

const changeQueue = async (User, userId, queue, edit, token) => {
  const { next, state } = queue;
  const { version, pins, canUndo } = queueStatus(state, token);
  if (edit.version !== version) return conflict;

  const current = next.map(item => item.id);
  const members = new Set(current);
  const fixed = new Set(pins.filter(id => members.has(id)));
  // Restore the stored preference, including the absence of a manual order.
  let previous = {
    ids: queue.saved, pins: [...fixed],
    agent: token ? token.label || 'Your agent' : '', tokenId: token?.id
  };
  let ids = current;

  if (edit.undo) {
    if (!canUndo) return { status: 409, error: 'There is no matching change to undo.' };
    // Keep new arrivals and never put a removed article back into the queue.
    ids = state.previous.ids.map(String).filter(id => members.has(id));
    fixed.clear();
    for (const id of state.previous.pins.map(String)) if (members.has(id)) fixed.add(id);
    previous = undefined;
  } else if (edit.pin) {
    if (token) return { status: 403, error: 'Only the reader can change pins.' };
    if (!members.has(edit.pin)) return conflict;
    if (!fixed.delete(edit.pin)) fixed.add(edit.pin);
  } else {
    if (edit.ids.some(id => !members.has(id))) return conflict;
    if (token) {
      // Fill free positions in priority order. Unmentioned items keep their relative order.
      const priority = new Set(edit.ids);
      if (edit.ids.some(id => fixed.has(id))) return { status: 409, error: 'Leave pinned items out of the order.' };
      const free = edit.ids.concat(current.filter(id => !fixed.has(id) && !priority.has(id)));
      let i = 0;
      ids = current.map(id => fixed.has(id) ? id : free[i++]);
    } else {
      if (edit.ids.length !== current.length) return conflict;
      ids = edit.ids;
    }
    if (ids.every((id, index) => current[index] === id)) return { state, ids };
  }

  const updated = { version: version + 1, pins: [...fixed], previous };
  const result = await User.updateOne({
    _id: userId, 'upNext.version': state.version ?? null
  }, { $set: { readingOrder: ids, upNext: updated } });
  if (!result.matchedCount) return conflict;
  if (edit.undo && token) {
    arrange(next, ids, 1);
    ids = next.map(item => item.id);
  }
  return { state: updated, ids };
};

module.exports = { arrange, queueStatus, queueView, readerQueue, changeQueue };
