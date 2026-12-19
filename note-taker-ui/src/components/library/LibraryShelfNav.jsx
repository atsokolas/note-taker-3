import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { readingSections, readingShortcuts } from './LibraryLinks';
import {
  RoomShelf,
  RoomShelfButton,
  RoomShelfList,
  RoomShelfMeta,
  RoomShelfSection,
  roomShelfItemClass
} from '../collection/RoomShelf';
import { flySentenceInto } from '../../motion/columnMotion';
import { SHELVES } from './libraryColumnModel';
import { buildFolderTree, flattenFolderTree, folderCountPhrase, isFolderDescendant } from '../../pages/folderTreeModel';
import { isProceduralShelf } from '../../pages/readingDriftModel';
import { carriesArticleDrag, carriesReadingArticle, DROP_KINDS, dropIntent, readArticleDragId } from '../../pages/dragGrammar';

// The same shelf navigation is open beside the catalogue and folds on narrow screens.
const NARROW_SHELF = '(max-width: 900px)';

/* Drawers move by dragging one onto another. The dragged drawer is named by
   state rather than the drag payload, the way the notebook tree names its
   dragged entry — the payload only exists so a foreign drag surface allows
   the gesture at all. */
const FOLDER_DRAG_KEY = 'application/x-noeis-folder-id';

const useNarrowShelf = () => {
  const read = () => (
    typeof window !== 'undefined'
      ? Boolean(window.matchMedia?.(NARROW_SHELF)?.matches)
      : false
  );
  const [narrow, setNarrow] = useState(read);

  useEffect(() => {
    const query = window.matchMedia?.(NARROW_SHELF);
    if (!query) return undefined;
    const handleChange = () => setNarrow(Boolean(query.matches));
    handleChange();
    query.addEventListener?.('change', handleChange);
    return () => query.removeEventListener?.('change', handleChange);
  }, []);

  return narrow;
};

const FeedTopic = ({ topic, active, onSelect }) => {
  const labelRef = useRef(null);
  useLayoutEffect(() => {
    flySentenceInto(labelRef.current, topic.name);
  }, [topic.name]);
  return (
    <li className="library-shelf__feed">
      <RoomShelfButton active={active} onClick={() => onSelect?.(topic.id)}>
        <span ref={labelRef}>{topic.name}</span>
      </RoomShelfButton>
    </li>
  );
};

const LibraryShelfNav = ({
  count,
  folders = [],
  folderCounts = {},
  foldersLoading = false,
  foldersError = '',
  scope = 'all',
  folderId = '',
  sourceView = 'recent',
  unfiledCount,
  feedTopics = [],
  query,
  onQueryChange,
  onSelectScope,
  onSelectFolder,
  onReviewFiling,
  /* A drawer dropped onto another drawer nests inside it; dropped on the
     cabinet itself it returns to the top. Absent, rows only navigate — a
     cabinet that cannot move is still a cabinet. */
  onMoveFolder,
  /* A piece dropped onto a drawer files it there. The grammar's other half:
     drawers move by pointer state, pieces travel on the gesture itself, so
     the cabinet reads both without either row knowing the other. */
  onFileArticle,
  onPlaceArticle,
  /* The folder something just landed in, for 250ms. */
  landedFolderId = '',
  filingLaunching = false,
  className = ''
}) => {
  const narrow = useNarrowShelf();
  const [draggedId, setDraggedId] = useState('');
  const [dropTargetId, setDropTargetId] = useState('');
  /* Which drawers are shut. Folded rather than opened, so a cabinet opens
     showing everything it holds — a tree that starts closed makes the reader
     hunt for what they already own. */
  const [folded, setFolded] = useState(() => new Set());
  const toggleFold = (id) => setFolded((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const clearDragState = () => {
    setDraggedId('');
    setDropTargetId('');
  };

  /* A drawer cannot land inside itself or inside one of its own drawers. The
     target simply does not ink, so the refusal reads as geometry rather than
     an error after the fact; the server walks the same chain and fails
     closed, so this is courtesy, not authority. */
  const canNestIn = (targetId) => {
    if (!onMoveFolder || !draggedId || !targetId) return false;
    return !isFolderDescendant(folders, draggedId, targetId);
  };

  const handleBranchDragStart = (id) => (event) => {
    if (!onMoveFolder) return;
    if (event?.dataTransfer?.setData) {
      event.dataTransfer.setData(FOLDER_DRAG_KEY, id);
      event.dataTransfer.effectAllowed = 'move';
    }
    setDraggedId(id);
  };

  const handleBranchDragOver = (id) => (event) => {
    if (canNestIn(id)) {
      /* A row that accepts the drawer names itself; without this the cabinet
         behind it answers too and the ink lands on the wrong thing. */
      event.stopPropagation();
      event.preventDefault();
      if (event?.dataTransfer) event.dataTransfer.dropEffect = 'move';
      setDropTargetId(id);
      return;
    }
    /* A piece hovers a drawer: file it here. Folder drags were answered
       above; whatever carries a piece now is a piece. */
    if (onFileArticle && carriesArticleDrag(event)) {
      event.stopPropagation();
      event.preventDefault();
      if (event?.dataTransfer) event.dataTransfer.dropEffect = 'move';
      setDropTargetId(id);
    }
  };

  const handleBranchDragLeave = (id) => (event) => {
    const related = event?.relatedTarget;
    if (related && event.currentTarget?.contains?.(related)) return;
    setDropTargetId((prev) => (prev === id ? '' : prev));
  };

  const handleBranchDrop = (id) => (event) => {
    event.stopPropagation();
    if (canNestIn(id)) {
      event.preventDefault();
      onMoveFolder?.(draggedId, id);
      clearDragState();
      return;
    }
    /* A piece lets go over a drawer: file it. A drawer that refused above
       and a gesture carrying nothing both end here as silence. */
    const articleId = onFileArticle ? readArticleDragId(event) : '';
    clearDragState();
    if (!articleId) return;
    event.preventDefault();
    onFileArticle?.(articleId, id);
  };

  const handleCabinetDragOver = (event) => {
    if (!onMoveFolder || !draggedId) return;
    event.preventDefault();
    if (event?.dataTransfer) event.dataTransfer.dropEffect = 'move';
    setDropTargetId('root');
  };

  const handleCabinetDrop = (event) => {
    if (!onMoveFolder || !draggedId) {
      clearDragState();
      return;
    }
    event.preventDefault();
    onMoveFolder?.(draggedId, null);
    clearDragState();
  };

  /* Drawers move from the keyboard the way outlines do: Alt+Right nests
     under the drawer above, Alt+Left lifts one level toward the top.
     No mode, no target to name — the visible order above the focus already
     is the target, and it cannot be wrong: in a depth-first cabinet the row
     above can never be one of the focused row's own drawers, so a cycle is
     geometrically impossible and the server only ever confirms. Alt+Left on
     a top drawer and Alt+Right on the first row are silence. */
  const parentOf = (id) => {
    const found = (Array.isArray(folders) ? folders : [])
      .find((folder) => String(folder?._id || folder?.id || '') === String(id || ''));
    const parent = found?.parentFolderId ? String(found.parentFolderId) : '';
    return parent || null;
  };

  const handleBranchKeys = (id) => (event) => {
    if (!onMoveFolder || event.metaKey || event.ctrlKey || !event.altKey) return;
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    /* Alt+Left is history-back and Alt+Right is history-forward: letting go
       would navigate away mid-organize. */
    event.preventDefault();
    if (event.key === 'ArrowRight') {
      const flat = flattenFolderTree(cabinet);
      const index = flat.findIndex((node) => node.id === id);
      const previous = index > 0 ? flat[index - 1] : null;
      if (!previous) return;
      onMoveFolder(id, previous.id);
      return;
    }
    const parent = parentOf(id);
    if (!parent) return;
    onMoveFolder(id, parentOf(parent));
  };

  /* The cabinet is a tree, and the rows are its visible branches: a drawer
     that is folded hides what is inside it, and procedural shelves never
     appear at all. */
  const cabinet = useMemo(() => {
    const visible = (nodes, depth = 0) => nodes.flatMap(node => [
      { ...node, depth },
      ...(folded.has(node.id) ? [] : visible(node.children, depth + 1))
    ]);
    return visible(buildFolderTree(folders, folderCounts));
  }, [folded, folders, folderCounts]);

  /* Procedural shelves are machinery, not places, so they leave the cabinet
     and become one quiet line under it. Needs Review is a queue the product
     keeps, not a drawer the reader filled — filed among their own folders it
     read as one of theirs, and its backlog shouted. */
  const procedural = useMemo(
    () => (Array.isArray(folders) ? folders : []).filter(folder => isProceduralShelf(folder?.name)),
    [folders]
  );
  const topics = (Array.isArray(feedTopics) ? feedTopics : []).filter((topic) => topic?.id && topic?.name);
  const { hash } = useLocation();
  const shortcut = scope === 'reading' && readingShortcuts.find(item => '#' + item.id === hash);
  const currentShelf = scope === 'reading' ? shortcut?.label || 'Reading' : scope === 'all' ? 'All sources'
    : scope === 'folder' || scope === 'feed'
      ? folders.find(folder => folder._id === folderId)?.name || topics.find(topic => topic.id === folderId)?.name || 'Shelves'
      : SHELVES.find(([value]) => value === scope)?.[1]
        || { unfiled: 'Unfiled', highlights: 'Passages' }[scope] || 'Shelves';
  /* What the hovered drawer will do with the piece, spoken rather than
     shown — the ink already says it for eyes. A folder mid-move names
     nothing: its landing is drawn, not described. */
  const readingTarget = Object.values(readingSections).find(item => item.placement === dropTargetId);
  const articleDropIntent = readingTarget ? 'Move to ' + readingTarget.label : dropTargetId && !draggedId
    ? dropIntent({ kind: DROP_KINDS.FOLDER, targetId: dropTargetId })
    : '';
  const readingDrop = ({ placement }) => ({
    'data-reading-drop': placement,
    'data-receiving': dropTargetId === placement || undefined,
    onDragOver: event => {
      if (!onPlaceArticle || !carriesReadingArticle(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      setDropTargetId(placement);
    },
    onDragLeave: handleBranchDragLeave(placement),
    onDrop: event => {
      event.preventDefault();
      clearDragState();
      const id = readArticleDragId(event);
      if (id && dropTargetId === placement) onPlaceArticle?.(id, placement);
    }
  });
  /* The cabinet and its filing speak only when they hold something: no
     "No shelves yet", no filing to review when nothing is unfiled. */
  const hasShelves = Boolean(foldersLoading || foldersError || cabinet.length || procedural.length);
  const filing = onReviewFiling && unfiledCount > 0 ? (
    <button
      type="button"
      className="library-shelf__filing"
      onClick={onReviewFiling}
      disabled={filingLaunching}
    >
      {filingLaunching ? 'Starting…' : 'Review filing'}
    </button>
  ) : null;

  return (
    <RoomShelf
      as="nav"
      className={`library-shelf ${className}`.trim()}
      aria-label="Shelves"
      label="Shelves"
      count={count}
      search={query}
      searchLabel="Search library"
      searchPlaceholder="Search library"
      onSearchChange={onQueryChange}
    >
      <details
        className="library-shelf__disclosure"
        open={!narrow}
        onClick={event => {
          if (narrow && event.target.closest('button, a') && !event.target.closest('.library-shelf__disclose, .library-shelf__filing')) {
            event.currentTarget.open = false;
          }
        }}
      >
        <summary><span className="sr-only">Library shelf, </span>{currentShelf}</summary>
        {articleDropIntent ? <span role="status" className="sr-only">{articleDropIntent}</span> : null}
        <RoomShelfList className="library-shelf__scopes">
          <li className="library-shelf__reading">
            <RoomShelfButton {...readingDrop(readingSections.reading)} active={scope === 'reading' && !shortcut} onClick={() => onSelectScope?.('reading')}>Reading</RoomShelfButton>
            <RoomShelfList aria-label="Reading sections">
              {readingShortcuts.map(item => (
                <li key={item.id}>
                  <Link {...readingDrop(item)} to={'/library#' + item.id}
                    className={roomShelfItemClass({ nested: true, active: item === shortcut })}
                    aria-current={item === shortcut ? 'location' : undefined}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </RoomShelfList>
          </li>
          <li>
            <RoomShelfButton
              active={scope === 'all'}
              onClick={() => onSelectScope?.('all')}
            >
              <span>All sources</span>
              {Number.isFinite(count) ? <RoomShelfMeta>{count}</RoomShelfMeta> : null}
            </RoomShelfButton>
          </li>
          {SHELVES.map(([value, label]) => (
            <li key={value}><RoomShelfButton active={scope === value} onClick={() => onSelectScope?.(value)}>{label}</RoomShelfButton></li>
          ))}
          {topics.map((topic) => (
            <FeedTopic
              key={topic.id}
              topic={topic}
              active={scope === 'feed' && folderId === topic.id}
              onSelect={onSelectFolder}
            />
          ))}
          <li>
            <RoomShelfButton
              active={scope === 'unfiled'}
              onClick={() => onSelectScope?.('unfiled')}
            >
              <span>Unfiled</span>
              {Number.isFinite(unfiledCount) ? <RoomShelfMeta>{unfiledCount}</RoomShelfMeta> : null}
            </RoomShelfButton>
          </li>
          <li>
            <RoomShelfButton
              active={scope === 'highlights'}
              onClick={() => onSelectScope?.('highlights')}
            >
              <span>Passages</span>
            </RoomShelfButton>
          </li>
          {/* Books are a page of their own: each one is the desk you write at. */}
          <li><Link className={roomShelfItemClass()} to="/books">Books</Link></li>
        </RoomShelfList>

        {/* The same shelves seen from above, and bound: quiet doors, not scopes. */}
        <p className="library-shelf__map">
          <Link to="/library/map">See your reading as a map</Link>
          <Link to="/library/book">{new Date().getMonth() === 11 ? `Your ${new Date().getFullYear()} is bound. Read it` : 'Read your year as a book'}</Link>
        </p>

        {!hasShelves ? filing : null}
        {hasShelves ? (
          <RoomShelfSection
            className={`library-shelf__cabinet${dropTargetId === 'root' ? ' is-drop-target' : ''}`}
            label="Shelves"
          >
            {foldersLoading ? (
              <p className="library-shelf__status" role="status">Loading shelves…</p>
            ) : null}
            {foldersError ? (
              <p className="library-shelf__status is-error" role="alert">{foldersError}</p>
            ) : null}
            {!foldersLoading && !foldersError && cabinet.length ? (
              <RoomShelfList
                className="library-shelf__folders"
                onDragOver={handleCabinetDragOver}
                onDrop={handleCabinetDrop}
              >
                {cabinet.map(node => {
                  const active = (scope === 'folder' && folderId === node.id)
                    || (scope === 'feed' && folderId === node.id);
                  const openable = node.children.length > 0;
                  const unfolded = openable && !folded.has(node.id);
                  return (
                    <li
                      key={node.id}
                      className={[
                        'library-shelf__branch',
                        node.asFeed ? 'is-living' : '',
                        node.id === landedFolderId ? 'is-landing' : '',
                        dropTargetId === node.id ? 'is-drop-target' : ''
                      ].filter(Boolean).join(' ')}
                      style={{ '--depth': node.depth }}
                      draggable={Boolean(onMoveFolder)}
                      onDragStart={handleBranchDragStart(node.id)}
                      onDragEnd={clearDragState}
                      onDragOver={handleBranchDragOver(node.id)}
                      onDragLeave={handleBranchDragLeave(node.id)}
                      onDrop={handleBranchDrop(node.id)}
                      onKeyDown={handleBranchKeys(node.id)}
                      aria-keyshortcuts={onMoveFolder ? 'Alt+ArrowRight Alt+ArrowLeft' : undefined}
                    >
                      <RoomShelfButton
                        active={active}
                        nested
                        onClick={() => onSelectFolder?.(node.id)}
                      >
                        {/* A disclosure only where there is something to
                            disclose, and only under a cursor: at rest the tree
                            is names and numbers. */}
                        {openable ? (
                          <span
                            className="library-shelf__disclose"
                            role="button"
                            tabIndex={0}
                            aria-label={unfolded ? `Fold ${node.name}` : `Unfold ${node.name}`}
                            aria-expanded={unfolded}
                            onClick={(event) => { event.stopPropagation(); toggleFold(node.id); }}
                            onKeyDown={(event) => {
                              if (event.key !== 'Enter' && event.key !== ' ') return;
                              event.preventDefault();
                              event.stopPropagation();
                              toggleFold(node.id);
                            }}
                          >
                            {unfolded ? '▾' : '▸'}
                          </span>
                        ) : null}
                        <span>{node.name}</span>
                        {/* Counts roll up the tree; a drawer holding nothing
                            says nothing rather than nought. */}
                        {/* The number is scannable; the sentence is on the
                            tooltip, where a reader who wants to know can find
                            it. No number without a noun and a time. */}
                        {node.total > 0 ? (
                          <RoomShelfMeta title={folderCountPhrase(node)}>{node.total}</RoomShelfMeta>
                        ) : null}
                      </RoomShelfButton>
                    </li>
                  );
                })}
              </RoomShelfList>
            ) : null}
            {procedural.length ? (
              <p className="library-shelf__procedural">
                {procedural.map(folder => (
                  <button
                    key={folder._id}
                    type="button"
                    aria-current={sourceView === 'needs_review' && scope === 'all' ? 'true' : undefined}
                    onClick={() => onSelectFolder?.(folder._id)}
                  >
                    {folder.name}
                  </button>
                ))}
              </p>
            ) : null}

            {/* Filing is the cabinet's own work, so it lives with the cabinet. */}
            {filing}

          </RoomShelfSection>
        ) : null}
      </details>
    </RoomShelf>
  );
};

export default LibraryShelfNav;
