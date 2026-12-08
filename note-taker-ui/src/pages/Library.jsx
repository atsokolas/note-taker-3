import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import LibraryMain from '../components/library/LibraryMain';
import LibraryContext from '../components/library/LibraryContext';
import MoveToFolderModal from '../components/library/MoveToFolderModal';
import { moveArticleToFolder, setArticleEvergreen, setArticlePlacement } from '../api/articles';
import { moveFolder, setFolderAsFeed } from '../api/folders';
import { createQuestion } from '../api/questions';
import { createWikiPage, listWikiPages } from '../api/wiki';
import { buildWikiCreatePayload } from '../utils/wikiCreate';
import { wikiReadPath } from '../utils/wikiFeatureFlags';
import { forgetLetGo, readLetGo, rememberLetGo } from './letGoReceipt';
import { promiseLedger } from './kairosModel';
import { listReturnQueue } from '../api/returnQueue';
import useFolders from '../hooks/useFolders';
import useLibraryArticles from '../hooks/useLibraryArticles';
import useArticleDetail from '../hooks/useArticleDetail';
import useLibraryRoom from '../hooks/useLibraryRoom';
import LibraryConceptModal from '../components/library/LibraryConceptModal';
import LibraryNotebookModal from '../components/library/LibraryNotebookModal';
import LibraryQuestionModal from '../components/library/LibraryQuestionModal';
import ReferencePullIn from '../components/references/ReferencePullIn';
import { getConnectionsForItem } from '../api/connections';
import { deleteHighlight } from '../api/highlights';
import api from '../api';
import { clearNotebookCache, quoteIntoNote } from '../api/notebook';
import { getAuthHeaders } from '../hooks/useAuthHeaders';
import { chatWithAgent } from '../api/agent';
import { startLibraryFilingSuggestions } from '../api/library';
import { useSystemStatusControls, useSystemStatusSnapshot } from '../system/SystemStatusContext';
import { normalizeSystemReceipt } from '../system/systemStatusModel';
import { EditorialSideRailCollapsible } from '../components/think/EditorialSideRail';
import { filterLibraryBrowseItems } from '../utils/cruftSuppression';
import { getLibrarySourceDetail } from '../api/libraryRelevance';
import { sourceRowKey } from '../components/library/librarySourceIdentity';
import { buildLibrarianSelectionPrompt, buildLibraryThinkHref } from '../utils/libraryThinkSeam';
import { librarySubject } from '../components/library/libraryColumnModel';
import { isImboxArticle, mergeArticles, placementOf } from './placementModel';
import { isProceduralShelf } from './readingDriftModel';
import { useAgentRail, useNoeisAgentSurface } from '../agent/AgentRailContext';
import { takeFirstPaint } from '../motion/columnMotion';
import LibraryCollection from '../components/library/LibraryCollection';
import LibraryReadingRoom from '../components/library/LibraryReadingRoom';
import { WriterShelf } from '../components/library/Writers';
import LibraryPasteLink from '../components/library/LibraryPasteLink';
import { buildArticlePassageHref, libraryReturnLink } from '../utils/sourceRoutes';
import LibraryShelfNav from '../components/library/LibraryShelfNav';
import LibraryActions from '../components/library/LibraryActions';
import ScreenWord from '../components/library/ScreenWord';
import useDocumentTitle from '../hooks/useDocumentTitle';
import '../styles/library-column.css';
import '../styles/reader-editorial.css';
import '../styles/library-collection.css';

const SOURCE_TYPES = new Set(['article', 'highlight', 'note']);

// Folder contract: GET `/folders` -> [{ _id, name, createdAt, updatedAt }].
// Articles reference folders via `article.folder` (populated Folder) or null for unfiled.

const clearBrowseSelectionParams = (params) => {
  params.delete('sourceType');
  params.delete('sourceId');
  params.delete('parentId');
  return params;
};

const Library = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const scope = searchParams.get('scope') || 'all';
  const folderId = searchParams.get('folderId') || '';
  const topicId = searchParams.get('topic') || '';
  const shelfFolderId = scope === 'feed' ? topicId : folderId;
  const requestedArticleId = searchParams.get('articleId') || '';
  const requestedHighlightId = searchParams.get('highlightId') || '';
  const shouldOpenReferencePullIn = searchParams.get('pull') === '1';
  const articleQuery = searchParams.get('aq') || '';
  const showSuppressedItems = searchParams.get('showSuppressed') === '1';
  const highlightQuery = searchParams.get('hq') || '';
  const highlightView = searchParams.get('highlightView') || 'concept';
  const sourceView = ['recent', 'active', 'needs_review', 'unconnected']
    .includes(searchParams.get('sourceView'))
    ? searchParams.get('sourceView')
    : 'recent';
  const browseSourceType = SOURCE_TYPES.has(searchParams.get('sourceType'))
    ? searchParams.get('sourceType')
    : '';
  const browseSourceId = String(searchParams.get('sourceId') || '').trim();
  const browseParentId = String(searchParams.get('parentId') || '').trim();
  const selectedSourceKey = browseSourceType && browseSourceId
    ? sourceRowKey({
      type: browseSourceType,
      id: browseSourceId,
      parentId: browseParentId
    })
    : '';
  const selectedArticleId = requestedArticleId;
  const [collectionRevision, setCollectionRevision] = useState(0);
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [articleToMove, setArticleToMove] = useState(null);
  const [moveError, setMoveError] = useState('');
  const [moving, setMoving] = useState(false);
  const [conceptModal, setConceptModal] = useState({ open: false, highlight: null });
  const [notebookModal, setNotebookModal] = useState({ open: false, highlight: null });
  const [questionModal, setQuestionModal] = useState({ open: false, highlight: null });
  const [activeHighlightId, setActiveHighlightId] = useState('');
  const [openedSentenceText, setOpenedSentenceText] = useState('');
  const [sourceContextOpen, setSourceContextOpen] = useState(Boolean(requestedHighlightId));
  const [articleGraphConnections, setArticleGraphConnections] = useState({ outgoing: [], incoming: [] });
  const [sourceDetailState, setSourceDetailState] = useState({
    source: null,
    loading: false,
    error: ''
  });
  const [organizeLaunching, setOrganizeLaunching] = useState(false);
  const [filingLaunching, setFilingLaunching] = useState(false);
  /* Kept pages and beliefs for the canon, or null until they have been read.
     Null travels all the way to the shelf so it can stay silent rather than
     announce an empty canon it has not looked at. */
  const [keptPages, setKeptPages] = useState(null);
  /* The last thing let go of, while the way back is still open. */
  const [letGo, setLetGo] = useState(() => readLetGo());
  /* The folder something just landed in, for a quarter of a second. Filing is
     the one move whose destination is off-screen from where you made it, so
     the cabinet says where the thing went rather than leaving you to look. */
  const [landedFolderId, setLandedFolderId] = useState('');
  /* A drawer the cabinet refused to move, in the cabinet's own words. Rides
     the same status line as a shelf the cabinet could not read — both are the
     cabinet saying what happened to it. */
  const [moveFolderError, setMoveFolderError] = useState('');
  const systemStatus = useSystemStatusControls();
  const systemStatusSnapshot = useSystemStatusSnapshot();

  // The room projection belongs to Library, not merely its index. Keep it
  // alive while a source is open so shelves and counts do not disappear and
  // the legacy full-corpus loaders do not return behind the reader.
  const collectionView = scope !== 'highlights' && sourceView === 'recent';
  const roomProjectionEnabled = scope !== 'highlights';
  const collectionSort = ['oldest', 'title'].includes(searchParams.get('sort')) ? searchParams.get('sort') : 'recent';
  const libraryRoom = useLibraryRoom({
    view: sourceView,
    showSuppressed: showSuppressedItems,
    enabled: roomProjectionEnabled,
    includeSources: !collectionView
  });
  const legacyFolders = useFolders({ enabled: !roomProjectionEnabled || Boolean(libraryRoom.error) });
  const folders = roomProjectionEnabled && !libraryRoom.error
    ? libraryRoom.folders
    : legacyFolders.folders;
  const foldersLoading = roomProjectionEnabled && !libraryRoom.error
    ? libraryRoom.loading
    : legacyFolders.loading;
  const foldersError = roomProjectionEnabled && !libraryRoom.error
    ? ''
    : legacyFolders.error;
  const {
    articles,
    allArticles,
    loading: articlesLoading,
    error: articlesError,
    resolved: articlesResolved,
    refresh: refreshArticles,
    setAllArticles
  } = useLibraryArticles({
    scope,
    folderId: shelfFolderId,
    query: articleQuery,
    sort: 'recent',
    includeSuppressed: showSuppressedItems,
    enabled: !collectionView
  });
  const {
    article: selectedArticle,
    highlights: articleHighlights,
    references,
    loading: articleLoading,
    error: articleError,
    errorKind: articleErrorKind,
    refresh: retryArticle,
    addHighlightOptimistic,
    replaceHighlight,
    removeHighlight
  } = useArticleDetail(selectedArticleId, { enabled: Boolean(selectedArticleId) });

  useEffect(() => {
    if (!requestedArticleId) setActiveHighlightId('');
  }, [requestedArticleId]);

  useEffect(() => {
    if (!selectedArticleId) return;
    if (window.navigator?.userAgent?.includes('jsdom')) return;
    window.scrollTo?.({ top: 0, left: 0, behavior: 'auto' });
  }, [selectedArticleId]);

  useEffect(() => {
    setOpenedSentenceText('');
  }, [activeHighlightId, selectedArticleId]);

  useEffect(() => {
    let cancelled = false;
    const detailArticleId = selectedArticleId
      || (browseSourceType === 'article' ? browseSourceId : '')
      || (browseSourceType === 'highlight' ? browseParentId : '');
    setSourceDetailState({
      source: null,
      loading: Boolean(detailArticleId),
      error: ''
    });
    if (!detailArticleId) return () => {
      cancelled = true;
    };

    getLibrarySourceDetail(detailArticleId)
      .then(source => {
        if (cancelled) return;
        setSourceDetailState({ source, loading: false, error: '' });
      })
      .catch(error => {
        if (cancelled) return;
        setSourceDetailState({
          source: null,
          loading: false,
          error: error?.response?.data?.error || 'Could not load source context.'
        });
      });

    return () => {
      cancelled = true;
    };
  }, [browseParentId, browseSourceId, browseSourceType, selectedArticleId]);

  useEffect(() => {
    let cancelled = false;
    setArticleGraphConnections({ outgoing: [], incoming: [] });
    if (!selectedArticleId) return () => {
      cancelled = true;
    };

    getConnectionsForItem({ itemType: 'article', itemId: selectedArticleId })
      .then((connections) => {
        if (cancelled) return;
        setArticleGraphConnections({
          outgoing: Array.isArray(connections?.outgoing) ? connections.outgoing : [],
          incoming: Array.isArray(connections?.incoming) ? connections.incoming : []
        });
      })
      .catch(() => {
        if (!cancelled) setArticleGraphConnections({ outgoing: [], incoming: [] });
      });

    return () => {
      cancelled = true;
    };
  }, [selectedArticleId]);

  useEffect(() => {
    if (!requestedHighlightId || !selectedArticleId) return;
    setActiveHighlightId(requestedHighlightId);
    setSourceContextOpen(true);
  }, [requestedHighlightId, selectedArticleId, articleHighlights]);

  const handleSelectScope = useCallback((nextScope) => {
    const params = new URLSearchParams(searchParams);
    params.set('scope', nextScope);
    params.delete('folderId');
    params.delete('topic');
    params.delete('articleId');
    params.delete('highlightId');
    params.delete('sourceView');
    clearBrowseSelectionParams(params);
    if (nextScope !== 'highlights') {
      params.delete('hq');
      params.delete('highlightView');
    } else if (!params.get('highlightView')) {
      params.set('highlightView', 'concept');
    }
    setSearchParams(params);
  }, [searchParams, setSearchParams]);

  const handleReviewFiling = useCallback(async () => {
    if (filingLaunching) return;
    setFilingLaunching(true);
    systemStatus.clearRecoverableFailure();
    systemStatus.setBackgroundWork({ label: 'Filing the library', stage: 'Thinking about folders…' });
    try {
      const result = await startLibraryFilingSuggestions();
      const receipt = result?.receipt && typeof result.receipt === 'object' ? result.receipt : null;
      const nextThreadId = String(result?.thread?.threadId || result?.thread?._id || '').trim();
      const href = nextThreadId
        ? `/think?tab=threads&threadId=${encodeURIComponent(nextThreadId)}`
        : '/think?tab=threads';
      systemStatus.setLatestReceipt(normalizeSystemReceipt(receipt, { href }) || {
        title: 'Filing suggestions ready',
        summary: receipt?.summary || 'Suggestions are ready in Think.',
        status: 'needs_review',
        href
      });
      navigate(href);
    } catch (error) {
      console.error('Failed to start library filing suggestions:', error);
      systemStatus.setRecoverableFailure({
        stage: 'Library filing',
        message: 'Could not stage filing suggestions. Try again in a moment.',
        retryable: true,
        retry: () => { handleReviewFiling(); }
      });
    } finally {
      setFilingLaunching(false);
      systemStatus.setBackgroundWork(null);
    }
  }, [filingLaunching, navigate, systemStatus]);

  const handleToggleSuppressedItems = useCallback(() => {
    const params = new URLSearchParams(searchParams);
    if (showSuppressedItems) {
      params.delete('showSuppressed');
    } else {
      params.set('showSuppressed', '1');
      params.set('scope', scope || 'all');
    }
    params.delete('articleId');
    params.delete('highlightId');
    clearBrowseSelectionParams(params);
    setSearchParams(params);
  }, [scope, searchParams, setSearchParams, showSuppressedItems]);

  const handleArticleQueryChange = useCallback((value) => {
    const nextValue = String(value || '');
    const params = new URLSearchParams(searchParams);
    if (nextValue.trim()) {
      params.set('aq', nextValue);
      if (scope === 'highlights') {
        params.set('scope', 'all');
        params.delete('hq');
        params.delete('highlightView');
      }
    } else {
      params.delete('aq');
    }
    params.delete('articleId');
    params.delete('highlightId');
    clearBrowseSelectionParams(params);
    setSearchParams(params, { replace: true });
  }, [scope, searchParams, setSearchParams]);

  const handleSelectFolder = useCallback((id) => {
    const params = new URLSearchParams(searchParams);
    const folder = folders.find(candidate => candidate._id === id);
    if (folder?.name?.trim().toLowerCase() === 'needs review') {
      params.set('scope', 'all');
      params.set('sourceView', 'needs_review');
      params.delete('folderId');
      params.delete('topic');
      params.delete('articleId');
      params.delete('highlightId');
      clearBrowseSelectionParams(params);
      setSearchParams(params);
      return;
    }
    const fromRail = (libraryRoom.feedTopics || []).some((topic) => topic.id === id);
    if (folder?.asFeed || fromRail) {
      params.set('scope', 'feed');
      params.set('topic', id);
      params.delete('folderId');
      params.delete('sourceView');
      params.delete('articleId');
      params.delete('highlightId');
      clearBrowseSelectionParams(params);
      setSearchParams(params);
      return;
    }
    params.set('scope', 'folder');
    params.set('folderId', id);
    params.delete('topic');
    params.delete('sourceView');
    params.delete('articleId');
    params.delete('highlightId');
    clearBrowseSelectionParams(params);
    setSearchParams(params);
  }, [folders, libraryRoom.feedTopics, searchParams, setSearchParams]);

  const handleSelectArticle = useCallback((id, options = {}) => {
    const nextId = String(id || '').trim();
    const highlightId = String(options?.highlightId || '').trim();
    const params = new URLSearchParams(searchParams);
    if (nextId) {
      params.set('articleId', nextId);
    } else {
      params.delete('articleId');
    }
    if (highlightId) {
      params.set('highlightId', highlightId);
      setSourceContextOpen(true);
    } else {
      params.delete('highlightId');
    }
    clearBrowseSelectionParams(params);
    if (options.thought) params.set('thought', '1'); else params.delete('thought');
    if (options.searchMissing) params.set('searchMissing', '1'); else params.delete('searchMissing');
    const passageHref = options.anchor ? buildArticlePassageHref({ articleId: nextId, anchor: options.anchor }) : '';
    navigate({ pathname: '/library', search: params.toString(), hash: passageHref.includes('#') ? passageHref.slice(passageHref.indexOf('#')) : '' });
  }, [searchParams, navigate]);

  const handleOpenSource = useCallback((source) => {
    const type = String(source?.type || 'article').trim();
    const id = String(source?.id || '').trim();
    const parentId = String(source?.parentId || '').trim();
    if (type === 'note' && id) {
      navigate(`/think?tab=notebook&entryId=${encodeURIComponent(id)}`);
      return;
    }
    if (type === 'highlight' && id && parentId) {
      handleSelectArticle(parentId, { highlightId: id });
      return;
    }
    if (id) handleSelectArticle(id);
  }, [handleSelectArticle, navigate]);


  const openMoveModal = useCallback((article) => {
    setArticleToMove(article);
    setMoveError('');
    setMoveModalOpen(true);
  }, []);

  const closeMoveModal = useCallback(() => {
    setMoveModalOpen(false);
    setArticleToMove(null);
    setMoving(false);
  }, []);

  const handleMoveArticle = useCallback(async (nextFolderId) => {
    if (!articleToMove) return;
    setMoving(true);
    setMoveError('');
    const previous = allArticles;
    const nextFolder = nextFolderId
      ? folders.find(folder => folder._id === nextFolderId) || { _id: nextFolderId, name: 'Folder' }
      : null;
    setAllArticles(prevArticles =>
      prevArticles.map(article =>
        article._id === articleToMove._id ? { ...article, folder: nextFolder } : article
      )
    );
    try {
      const updated = await moveArticleToFolder(articleToMove._id, nextFolderId);
      setCollectionRevision(revision => revision + 1);
      if (updated) {
        setAllArticles(prevArticles =>
          prevArticles.map(article =>
            article._id === articleToMove._id ? updated : article
          )
        );
      }
      closeMoveModal();
      // Only a landing that actually happened flashes.
      if (nextFolderId) {
        setLandedFolderId(nextFolderId);
        window.setTimeout(() => setLandedFolderId(''), 250);
      }
      if (scope === 'folder' && nextFolderId !== folderId && selectedArticleId === articleToMove._id) {
        handleSelectArticle('');
      }
      if (scope === 'unfiled' && nextFolderId && selectedArticleId === articleToMove._id) {
        handleSelectArticle('');
      }
    } catch (err) {
      setMoveError(err.response?.data?.error || 'Failed to move article.');
      setAllArticles(previous);
      setMoving(false);
    }
  }, [allArticles, articleToMove, closeMoveModal, folderId, folders, handleSelectArticle, scope, selectedArticleId, setAllArticles]);

  /* A piece let go over a drawer: file it there. The modal's twin without
     the modal — same optimistic folder, same landing flash, same revert —
     except failure goes to the shared status contract rather than a form
     that was never opened. */
  const handleFileArticle = useCallback(async (articleId, folderId) => {
    const id = String(articleId || '').trim();
    const target = String(folderId || '').trim();
    if (!id || !target) return;
    systemStatus.clearRecoverableFailure();
    const previous = allArticles;
    const nextFolder = folders.find(folder => String(folder._id) === target)
      || { _id: target, name: 'Folder' };
    setAllArticles(prevArticles =>
      prevArticles.map(article =>
        String(article._id) === id ? { ...article, folder: nextFolder } : article
      )
    );
    try {
      const updated = await moveArticleToFolder(id, target);
      setCollectionRevision(revision => revision + 1);
      if (updated) {
        setAllArticles(prevArticles =>
          prevArticles.map(article =>
            String(article._id) === id ? updated : article
          )
        );
      }
      // Only a landing that actually happened flashes.
      setLandedFolderId(target);
      window.setTimeout(() => setLandedFolderId(''), 250);
    } catch (err) {
      setAllArticles(previous);
      systemStatus.setRecoverableFailure({
        stage: 'Library',
        message: err.response?.data?.error || err?.message || 'That did not save.',
        retryable: true,
        retry: () => { handleFileArticle(id, target); }
      });
    }
  }, [allArticles, folders, setAllArticles, systemStatus]);

  const handleHighlightClick = useCallback((highlight) => {
    setActiveHighlightId(highlight._id);
  }, []);

  const handleDeleteHighlight = useCallback(async (highlight) => {
    if (!highlight?._id || !selectedArticleId) return;
    if (!window.confirm('Delete this highlight?')) return;
    await deleteHighlight({
      articleId: selectedArticleId,
      highlightId: highlight._id
    });
    removeHighlight(highlight._id);
    if (String(activeHighlightId) === String(highlight._id)) {
      setActiveHighlightId('');
    }
  }, [activeHighlightId, removeHighlight, selectedArticleId]);

  useEffect(() => {
    if (!shouldOpenReferencePullIn) return;
    setSourceContextOpen(true);
    if (!selectedArticleId) return;
    const params = new URLSearchParams(searchParams);
    params.delete('pull');
    setSearchParams(params, { replace: true });
  }, [searchParams, selectedArticleId, setSearchParams, shouldOpenReferencePullIn]);

  const handleOrganizeLibrary = useCallback(async () => {
    if (organizeLaunching) return;
    setOrganizeLaunching(true);
    try {
      const result = await chatWithAgent({
        message: 'Clean up library structure and stage a reviewable organization plan.',
        persistThread: true,
        threadTitle: 'Library cleanup',
        context: {
          type: 'workspace',
          id: 'library',
          title: 'Library'
        }
      });
      const nextThreadId = String(result?.thread?.threadId || '').trim();
      navigate(nextThreadId
        ? `/think?tab=threads&threadId=${encodeURIComponent(nextThreadId)}`
        : '/think?tab=threads');
    } catch (error) {
      console.error('Failed to start library cleanup thread:', error);
    } finally {
      setOrganizeLaunching(false);
    }
  }, [navigate, organizeLaunching]);

  const createId = useCallback(() => {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return `block-${Math.random().toString(36).slice(2, 9)}-${Date.now()}`;
  }, []);

  const handleAddConcept = useCallback(async (highlight, conceptName) => {
    const response = await api.post(`/api/concepts/${encodeURIComponent(conceptName)}/add-highlight`, {
      highlightId: highlight._id
    }, getAuthHeaders());
    setConceptModal({ open: false, highlight: null });
    navigate(buildLibraryThinkHref({
      type: 'concept',
      id: response?.data?._id,
      name: conceptName
    }));
  }, [navigate]);

  const handleAddQuestion = useCallback(async (highlight, conceptName, text) => {
    const created = await createQuestion({
      text,
      conceptName,
      blocks: [
        { id: createId(), type: 'paragraph', text },
        { id: createId(), type: 'highlight-ref', highlightId: highlight._id, text: highlight.text || '' }
      ],
      linkedHighlightIds: [highlight._id]
    });
    if (created?._id) {
      await api.post(`/api/questions/${created._id}/add-highlight`, { highlightId: highlight._id }, getAuthHeaders());
    }
    setQuestionModal({ open: false, highlight: null });
    navigate(buildLibraryThinkHref({ type: 'question', id: created?._id }));
  }, [createId, navigate]);

  const handleAttachQuestion = useCallback(async (highlight, questionId) => {
    await api.post(`/api/questions/${questionId}/add-highlight`, { highlightId: highlight._id }, getAuthHeaders());
    setQuestionModal({ open: false, highlight: null });
    navigate(buildLibraryThinkHref({ type: 'question', id: questionId }));
  }, [navigate]);

  const handleSendToNotebook = useCallback(async (highlight, entryId) => {
    const quoted = await quoteIntoNote(entryId, highlight._id || highlight.id);
    clearNotebookCache();
    setNotebookModal({ open: false, highlight: null });
    const notebookId = String(quoted?._id || entryId || '').trim();
    if (notebookId) {
      navigate(`/think?tab=notebook&entryId=${encodeURIComponent(notebookId)}`);
    }
  }, [navigate]);

  const fallbackCounts = useMemo(() => {
    const counts = {};
    allArticles.forEach(article => {
      const id = article.folder?._id || 'unfiled';
      counts[id] = (counts[id] || 0) + 1;
    });
    return counts;
  }, [allArticles]);

  const countsFromFolders = useMemo(() => {
    const counts = {};
    folders.forEach(folder => {
      if (typeof folder.articleCount === 'number') {
        counts[folder._id] = folder.articleCount;
      }
    });
    return counts;
  }, [folders]);

  const folderCounts = useMemo(
    () => ({ ...fallbackCounts, ...countsFromFolders }),
    [fallbackCounts, countsFromFolders]
  );
  const reviewFolder = useMemo(
    () => folders.find(folder => folder.name?.trim().toLowerCase() === 'needs review'),
    [folders]
  );
  const reviewBacklogCount = reviewFolder
    ? folderCounts[reviewFolder._id]
    : undefined;
  const reviewBacklogHref = reviewFolder
    ? `/library?scope=folder&folderId=${encodeURIComponent(reviewFolder._id)}`
    : '';

  const projectedShelfCounts = roomProjectionEnabled && !libraryRoom.error && !libraryRoom.loading
    ? libraryRoom.shelfCounts
    : null;
  const libraryTotalsReady = roomProjectionEnabled && !libraryRoom.error
    ? !libraryRoom.loading
    : articlesResolved;
  const unfiledCount = libraryTotalsReady
    ? projectedShelfCounts?.unfiledArticles ?? folderCounts.unfiled ?? 0
    : undefined;
  const corpusTotal = useMemo(() => {
    if (!libraryTotalsReady) return undefined;
    if (projectedShelfCounts) return projectedShelfCounts.articles || 0;
    if (showSuppressedItems) return allArticles.length;
    return filterLibraryBrowseItems(allArticles).length;
  }, [allArticles, libraryTotalsReady, projectedShelfCounts, showSuppressedItems]);
  const rawCorpusTotal = useMemo(() => {
    if (!libraryTotalsReady) return undefined;
    return projectedShelfCounts?.rawArticles ?? allArticles.length;
  }, [allArticles.length, libraryTotalsReady, projectedShelfCounts]);
  const suppressedCount = useMemo(() => {
    if (projectedShelfCounts) return projectedShelfCounts.suppressedArticles || 0;
    if (showSuppressedItems) return 0;
    return Math.max(0, allArticles.length - filterLibraryBrowseItems(allArticles).length);
  }, [allArticles, projectedShelfCounts, showSuppressedItems]);
  const folderOptions = useMemo(() => {
    const options = [{ value: 'unfiled', label: 'Unfiled' }];
    folders.forEach(folder => {
      options.push({ value: folder._id, label: folder.name });
    });
    return options;
  }, [folders]);
  const articleOptions = useMemo(
    () => allArticles.map(article => ({ value: article._id, label: article.title || 'Untitled article' })),
    [allArticles]
  );

  const handleHighlightQueryChange = useCallback((value) => {
    const params = new URLSearchParams(searchParams);
    if (value) {
      params.set('scope', 'highlights');
      params.set('hq', value);
      if (!params.get('highlightView')) {
        params.set('highlightView', 'concept');
      }
    } else {
      params.delete('hq');
    }
    setSearchParams(params);
  }, [searchParams, setSearchParams]);

  const retainHighlightInLibraryHistory = useCallback((highlight) => {
    const highlightId = String(highlight?._id || '').trim();
    if (!highlightId) return;
    const params = new URLSearchParams(searchParams);
    const articleId = String(selectedArticleId || highlight?.articleId || '').trim();
    if (articleId) params.set('articleId', articleId);
    params.set('highlightId', highlightId);
    setSearchParams(params, { replace: true });
    setActiveHighlightId(highlightId);
    setSourceContextOpen(true);
  }, [searchParams, selectedArticleId, setSearchParams]);

  const handleOpenConceptModal = useCallback((highlight) => {
    retainHighlightInLibraryHistory(highlight);
    setConceptModal({ open: true, highlight });
  }, [retainHighlightInLibraryHistory]);

  const handleOpenNotebookModal = useCallback((highlight) => {
    retainHighlightInLibraryHistory(highlight);
    setNotebookModal({ open: true, highlight });
  }, [retainHighlightInLibraryHistory]);

  const handlePassageWiki = useCallback(async (highlight) => {
    const highlightId = String(highlight._id || highlight.id || '');
    const articleId = String(selectedArticleId || '');
    const text = String(highlight.text || '').trim();
    if (!highlightId || !articleId || !text) return;
    const payload = buildWikiCreatePayload({
      type: 'highlight',
      objectId: highlightId,
      text,
      source: { type: 'highlight', objectId: highlightId, articleId, title: selectedArticle?.title, text }
    });
    const page = await createWikiPage({
      ...payload,
      body: {
        type: 'doc',
        content: [{
          type: 'pullquote',
          attrs: { attribution: selectedArticle?.title || '' },
          content: text.split(/\n+/).filter(line => line.trim()).map(line => ({
            type: 'paragraph',
            content: [{ type: 'text', text: line }]
          }))
        }]
      }
    });
    const pageId = page?._id || page?.id;
    if (!pageId) throw new Error('Wiki returned no draft.');
    navigate(wikiReadPath(pageId));
  }, [navigate, selectedArticleId, selectedArticle?.title]);

  const handleOpenQuestionModal = useCallback((highlight) => {
    retainHighlightInLibraryHistory(highlight);
    setQuestionModal({ open: true, highlight });
  }, [retainHighlightInLibraryHistory]);

  /* Asking about a passage goes to the rail — the one agent on this page.
     It used to open a second panel below the article with its own textarea, so
     selecting a sentence produced a fourth input on a screen that already had
     three, while the rail sat beside it saying it had nothing to retrieve. The
     rail already owns the durable conversation and receives the article's
     exact context from the active Library surface. */
  const { ask: askRail } = useAgentRail();

  /* Keeping a source for life. The reader owns this one — no agent sets it —
     and the reader's own list has to reflect it without a refetch, because the
     control settles the moment it is pressed. */
  const handleToggleEvergreen = useCallback(async (articleId, evergreen) => {
    const before = allArticles.find(item => String(item._id) === String(articleId));
    const saved = await setArticleEvergreen(articleId, evergreen);
      setCollectionRevision(revision => revision + 1);
    const next = Boolean(saved?.evergreen ?? evergreen);
    setAllArticles(current => current.map(item => (
      String(item._id) === String(articleId) ? { ...item, evergreen: next, evergreenAt: saved?.evergreenAt ?? item.evergreenAt } : item
    )));
    libraryRoom.adjustShelfCount?.('keptArticles', next ? 1 : -1);
    libraryRoom.refresh?.();
    /* Letting go of a vow leaves a receipt rather than a dialog. Keeping
       something again clears it — the shelf should not narrate a decision the
       reader has already taken back. */
    if (!next) {
      const receipt = { id: String(articleId), title: before?.title || '', at: new Date().toISOString() };
      rememberLetGo(receipt);
      setLetGo(readLetGo());
    } else {
      forgetLetGo();
      setLetGo(null);
    }
    return saved;
  }, [allArticles, libraryRoom, setAllArticles]);

  const handleUndoLetGo = useCallback(async (receipt) => {
    if (!receipt?.id) return;
    await handleToggleEvergreen(receipt.id, true);
  }, [handleToggleEvergreen]);

  const handleTogglePlacement = useCallback(async (articleId, placement) => {
    const known = mergeArticles(
      allArticles,
      libraryRoom.piles?.later,
      libraryRoom.piles?.setAside,
      selectedArticle ? [selectedArticle] : []
    );
    const previousArticle = known.find((item) => String(item._id || item.id) === String(articleId)) || {};
    const previous = placementOf(previousArticle);
    const saved = await setArticlePlacement(articleId, placement);
    setCollectionRevision(revision => revision + 1);
    const next = saved?.placement || placement;
    const stamp = Object.prototype.hasOwnProperty.call(saved || {}, 'placementAt')
      ? saved.placementAt
      : (next === 'stream' ? null : new Date().toISOString());
    const updated = {
      ...previousArticle,
      _id: articleId,
      placement: next,
      placementAt: stamp,
      placementReason: saved?.placementReason ?? ''
    };
    setAllArticles((current) => {
      const found = current.some((item) => String(item._id) === String(articleId));
      if (!found) return current.concat(updated);
      return current.map((item) => (String(item._id) === String(articleId) ? { ...item, ...updated } : item));
    });
    libraryRoom.upsertPileArticle?.(updated, next);
    const wasImbox = isImboxArticle(previousArticle);
    const homeIsImbox = isImboxArticle({ ...updated, placement: 'stream' });
    if (wasImbox && next !== 'stream') libraryRoom.adjustShelfCount?.('articles', -1);
    if (!wasImbox && next === 'stream' && homeIsImbox) libraryRoom.adjustShelfCount?.('articles', 1);
    if (previous === 'later') libraryRoom.adjustShelfCount?.('laterArticles', -1);
    if (next === 'later') libraryRoom.adjustShelfCount?.('laterArticles', 1);
    if (previous === 'setAside') libraryRoom.adjustShelfCount?.('setAsideArticles', -1);
    if (next === 'setAside') libraryRoom.adjustShelfCount?.('setAsideArticles', 1);
    libraryRoom.refresh?.();
    return saved;
  }, [allArticles, libraryRoom, selectedArticle, setAllArticles]);

  const handleMoveFolder = useCallback(async (folderId, parentFolderId) => {
    const id = String(folderId || '').trim();
    if (!id) return;
    setMoveFolderError('');
    try {
      const saved = await moveFolder(id, parentFolderId || null);
      await Promise.all([libraryRoom.refresh?.(), legacyFolders.refresh?.(), refreshArticles?.({ force: true })]);
      // Only a landing that actually happened flashes — the drawer it landed in.
      const landed = saved?.parentFolderId ? String(saved.parentFolderId) : id;
      setLandedFolderId(landed);
      window.setTimeout(() => setLandedFolderId(''), 250);
    } catch (err) {
      setMoveFolderError(err.response?.data?.error || err?.message || 'That did not save.');
    }
  }, [legacyFolders, libraryRoom, refreshArticles]);

  const handleLinkSaved = useCallback(() => {
    setCollectionRevision(revision => revision + 1);
    libraryRoom.refresh?.();
  }, [libraryRoom]);

  const handleScreenFolder = useCallback(async (asFeed) => {
    const id = String(shelfFolderId || '').trim();
    if (!id) return;
    const saved = await setFolderAsFeed(id, asFeed);
    await Promise.all([libraryRoom.refresh?.(), refreshArticles?.({ force: true })]);
    const params = new URLSearchParams(searchParams);
    if (saved?.asFeed) {
      params.set('scope', 'feed');
      params.set('topic', id);
      params.delete('folderId');
    } else {
      params.set('scope', 'all');
      params.delete('topic');
      params.delete('folderId');
    }
    params.delete('articleId');
    params.delete('highlightId');
    clearBrowseSelectionParams(params);
    setSearchParams(params);
    return saved;
  }, [libraryRoom, refreshArticles, searchParams, setSearchParams, shelfFolderId]);

  /* A passage asked about from the browser extension arrives on its
     highlight with ?ask=1, and the Partner opens already asking. Once.
     In the reader, asking happens in the margin instead. */
  const askedFromExtension = searchParams.get('ask') === '1';
  useEffect(() => {
    if (!askedFromExtension) return;
    const highlight = (articleHighlights || []).find(item => String(item?._id) === requestedHighlightId);
    if (!highlight) return;
    const prompt = buildLibrarianSelectionPrompt(highlight);
    if (prompt) {
      retainHighlightInLibraryHistory(highlight);
      askRail?.(prompt, { origin: 'Asked of this passage' });
    }
    const params = new URLSearchParams(searchParams);
    params.delete('ask');
    setSearchParams(params, { replace: true });
  }, [askedFromExtension, articleHighlights, askRail, requestedHighlightId, retainHighlightInLibraryHistory, searchParams, setSearchParams]);

  const selectedFolderName = useMemo(() => {
    if (scope !== 'folder' && scope !== 'feed') return '';
    const folder = folders.find(item => item._id === shelfFolderId);
    return folder ? folder.name : '';
  }, [folders, scope, shelfFolderId]);


  const isReadingView = Boolean(selectedArticleId);
  const readerReturn = libraryReturnLink(location.state, selectedArticleId);
  const articleHighlightCount = Array.isArray(articleHighlights) ? articleHighlights.length : 0;
  const articleReferenceCount = (
    (Array.isArray(references?.notebookBlocks) ? references.notebookBlocks.length : 0)
    + (Array.isArray(references?.collections) ? references.collections.length : 0)
  );
  const exactBrowseSource = sourceDetailState.source?.source || sourceDetailState.source || null;
  const exactSourceTitle = String(selectedArticle?.title || exactBrowseSource?.title || '').trim();
  const exactSourceType = selectedArticleId ? 'article' : (browseSourceType || (shelfFolderId ? 'folder' : 'library_workspace'));
  const exactSourceId = selectedArticleId || browseSourceId || shelfFolderId || 'library';

  /* The Library owns source identity; the persistent shell owns the room. A
     selected highlight or imported note must not collapse back to a generic
     Library context merely because it has not opened the full article reader. */
  const librarySurfaceDescriptor = {
    room: 'library',
    objectType: exactSourceType,
    objectId: exactSourceId,
    title: exactSourceTitle || selectedFolderName || 'Library',
    orientation: exactSourceId === 'library'
      ? 'Where this came from, and where you’ve used it.'
      : 'Where this came from, and where you’ve used it.'
  };

  const screenableFolder = useMemo(() => {
    if (!['folder', 'feed'].includes(scope) || !shelfFolderId) return null;
    const folder = folders.find((item) => item._id === shelfFolderId);
    if (!folder || isProceduralShelf(folder.name)) return null;
    return folder;
  }, [shelfFolderId, folders, scope]);
  /* The canon is the only shelf that reaches outside the article store, so it
     is the only one that fetches — and only while it is the shelf on screen. */
  useEffect(() => {
    if (scope !== 'kept') return undefined;
    let cancelled = false;
    setKeptPages(null);
    /* Only the kept, and only the fields a shelf row renders. Asking for the
       whole corpus and filtering in the browser was a full scan the server
       has an index to avoid — it hung for forty-five seconds on a real one.
       summary rides along so this is still cheap against a server that has
       not learned `projection=canon` yet: the canon then renders sources
       alone and stays quiet about the total, rather than hanging. */
    listWikiPages({ evergreen: 1, projection: 'canon', summary: 1, limit: 200 })
      .then((pages) => {
        if (cancelled) return;
        setKeptPages((Array.isArray(pages) ? pages : []).filter(page => page?.evergreen));
      })
      .catch(() => {
        // A shelf we could not read is not an empty shelf, so it keeps saying
        // nothing rather than reporting a canon of none.
        if (!cancelled) setKeptPages(null);
      });
    return () => { cancelled = true; };
  }, [scope]);

  const pileArticles = useMemo(
    () => mergeArticles(allArticles, libraryRoom.piles?.later, libraryRoom.piles?.setAside),
    [allArticles, libraryRoom.piles]
  );
  /* Pending promises, for the ledger at the foot of the Later pile. Read
     once beside everything else and derived against the articles at hand;
     a ledger we could not read is an absent ledger, and the paper still
     prints what is due. */
  const [promiseEntries, setPromiseEntries] = useState([]);
  useEffect(() => {
    let cancelled = false;
    /* Resolved a tick out, so even a stub that answers nothing degrades to
       an absent ledger instead of throwing inside the effect. */
    Promise.resolve().then(() => listReturnQueue({ filter: 'all' }))
      .then((rows) => { if (!cancelled) setPromiseEntries(Array.isArray(rows) ? rows : []); })
      .catch(() => { if (!cancelled) setPromiseEntries([]); });
    return () => { cancelled = true; };
  }, []);
  const ledger = useMemo(() => {
    const byId = new Map(
      (Array.isArray(allArticles) ? allArticles : [])
        .map((article) => [String(article?._id || ''), article])
        .filter(([id]) => id)
    );
    return promiseLedger(promiseEntries, byId);
  }, [promiseEntries, allArticles]);
  useDocumentTitle(selectedArticle?.title, 'Library');
  const columnEntering = useMemo(() => takeFirstPaint('library-shelf'), []);

  /* One persistent agent, narrowed to the same exact source as the room. The
     page no longer mounts a second Librarian identity beside it. */
  useNoeisAgentSurface(
    'agent-surface.library',
    librarySurfaceDescriptor,
    {
      subject: openedSentenceText || librarySubject({
        article: exactSourceId !== 'library' ? { title: exactSourceTitle || selectedFolderName } : null,
        count: 0
      }),
      lines: exactSourceId === 'library'
        ? []
        : [
          articleHighlightCount
            ? { id: 'highlights', text: `${articleHighlightCount} saved highlight${articleHighlightCount === 1 ? '' : 's'}.` }
            : null,
          articleReferenceCount
            ? { id: 'references', text: `Used in ${articleReferenceCount} note${articleReferenceCount === 1 ? '' : 's'} or collection${articleReferenceCount === 1 ? '' : 's'}.` }
            : null
        ].filter(Boolean)
    }
  );


  const mainPanel = (
    <LibraryMain
      selectedArticleId={selectedArticleId}
      selectedArticle={selectedArticle}
      articleHighlights={articleHighlights}
      focusedHighlightId={activeHighlightId}
      articleGraphConnections={articleGraphConnections}
      articleLoading={articleLoading}
      articleError={articleError}
      articleErrorKind={articleErrorKind}
      articles={articles}
      articlesLoading={articlesLoading}
      articlesError={articlesError}
      scope={scope}
      selectedFolderName={selectedFolderName}
      onSelectArticle={handleSelectArticle}
      onRetryArticle={retryArticle}
      onOpenSource={handleOpenSource}
      onMoveArticle={openMoveModal}
      onHighlightOptimistic={addHighlightOptimistic}
      onHighlightReplace={replaceHighlight}
      onHighlightRemove={removeHighlight}
      onOpenConcept={handleOpenConceptModal}
      onOpenQuestion={handleOpenQuestionModal}
      onQuotePassage={handleOpenNotebookModal}
      onDraftPassage={handlePassageWiki}
      onToggleEvergreen={handleToggleEvergreen}
      onTogglePlacement={handleTogglePlacement}
      onOpenedSentence={setOpenedSentenceText}
      folderOptions={folderOptions}
      articleOptions={articleOptions}
      articleQuery={articleQuery}
      suppressedVisible={showSuppressedItems}
      externalQuery={highlightQuery}
      highlightView={highlightView}
      onArticleQueryChange={handleArticleQueryChange}
      onQueryChange={handleHighlightQueryChange}
      allArticles={allArticles}
      corpusTotal={corpusTotal}
      rawCorpusTotal={rawCorpusTotal}
      suppressedCount={suppressedCount}
      latestReceipt={systemStatusSnapshot.latestReceipt}
      sourceView={sourceView}
      selectedSourceKey={selectedSourceKey}
      sourceDetail={sourceDetailState.source}
      sourceDetailLoading={sourceDetailState.loading}
      sourceDetailError={sourceDetailState.error}
      relevanceState={roomProjectionEnabled ? libraryRoom : null}
      pileArticles={pileArticles}
      ledger={ledger}
      reviewBacklogCount={reviewBacklogCount}
      reviewBacklogHref={reviewBacklogHref}
    />
  );

  const readingContext = isReadingView && selectedArticle ? (
    <div className="section-stack library-context-stack library-context-stack--reading">
      {/* This is source work, not another agent. The persistent shell rail is
          the only place that asks and proposes; this fold keeps the exact
          highlights, references, and connection actions with the article. */}
      <EditorialSideRailCollapsible
        title="Continue with this source"
        className="library-reading-rail__secondary"
        testId="library-reading-secondary-rail"
        defaultOpen={sourceContextOpen || Boolean(activeHighlightId)}
      >
        <ReferencePullIn
          targetType="article"
          targetId={selectedArticleId}
          targetTitle={selectedArticle?.title || 'Source'}
          mode="reference-source"
          className="library-context-stack__reference-pull-in"
        />
        <LibraryContext
          selectedArticleId={selectedArticleId}
          articleHighlights={articleHighlights}
          articleLoading={articleLoading}
          references={references}
          referencesLoading={articleLoading}
          referencesError={articleError}
          activeHighlightId={activeHighlightId}
          onHighlightClick={handleHighlightClick}
          onAddConcept={handleOpenConceptModal}
          onAddNotebook={handleOpenNotebookModal}
          onAddQuestion={handleOpenQuestionModal}
          onDeleteHighlight={handleDeleteHighlight}
        />
      </EditorialSideRailCollapsible>
    </div>
  ) : null;

  const shelf = (
    <LibraryShelfNav
      landedFolderId={landedFolderId}
      folders={folders}
      folderCounts={folderCounts}
      foldersLoading={foldersLoading}
      foldersError={moveFolderError || foldersError}
      scope={scope}
      folderId={shelfFolderId}
      sourceView={sourceView}
      unfiledCount={unfiledCount}
      feedTopics={libraryRoom.feedTopics}
      onSelectScope={handleSelectScope}
      onSelectFolder={handleSelectFolder}
      onMoveFolder={handleMoveFolder}
      onFileArticle={handleFileArticle}
      onReviewFiling={handleReviewFiling}
      filingLaunching={filingLaunching}
      className={columnEntering ? 'wfp-anim wfp-anim--1' : ''}
    />
  );
  const catalogue = collectionView && !isReadingView;

  return (
    <div className={`library-page-shell ${isReadingView ? 'is-reading' : 'is-browse'}${catalogue ? ' is-catalogue' : ''}`}>
      {catalogue ? null : shelf}
      <div className="library-page-shell__column">
        {isReadingView && (!readerReturn || !selectedArticle) ? <div className="library-page-shell__column-head">
          {readerReturn ? (
            <Link className="library-reader__back" to={readerReturn.to} state={readerReturn.state}>← {readerReturn.label}</Link>
          ) : (
            <button type="button" className="library-reader__back" onClick={() => handleSelectArticle('')}>← Back to Library</button>
          )}
        </div> : null}
        <div className={`library-reader ${!isReadingView ? 'is-shelf' : ''}`} data-testid="library-main">
          {collectionView ? <LibraryCollection
            shelves={catalogue ? shelf : null}
            readingRoom={catalogue && scope === 'all' && !articleQuery ? <LibraryReadingRoom onOpen={handleSelectArticle} /> : null}
            writers={catalogue && scope === 'all' && !articleQuery ? <WriterShelf /> : null}
            capture={catalogue && ['all', 'later', 'folder'].includes(scope) ? (
              <LibraryPasteLink
                key={folderId || scope} folders={folders} folderId={scope === 'folder' ? folderId : ''}
                onOpen={handleSelectArticle} onSaved={handleLinkSaved}
                onShowNightstand={scope === 'later' ? null : () => handleSelectScope('later')}
              >{scope === 'later' ? <Link className="library-paste-link__more" to="/library/save">Save from your phone too</Link> : null}</LibraryPasteLink>
            ) : null}
            scope={scope} folderId={shelfFolderId} folderName={selectedFolderName} revision={collectionRevision}
            query={articleQuery} sort={collectionSort} onQueryChange={handleArticleQueryChange}
            onSortChange={value => { const params = new URLSearchParams(searchParams); params.set('sort', value); setSearchParams(params); }}
            showSuppressed={showSuppressedItems} selectedArticleId={selectedArticleId}
            onSelectArticle={handleSelectArticle} onPlace={handleTogglePlacement} onMove={openMoveModal}
            keptPages={keptPages} letGo={letGo} onUndoLetGo={handleUndoLetGo}
            tools={<LibraryActions organizeLaunching={organizeLaunching} showSuppressedItems={showSuppressedItems}
              onOrganize={handleOrganizeLibrary} onToggleSuppressed={handleToggleSuppressedItems} />}
          /> : null}
          {!isReadingView && screenableFolder ? <div className="library-folder-screen">
            <ScreenWord asFeed={Boolean(screenableFolder.asFeed)} sentence={screenableFolder.name} onScreen={handleScreenFolder} />
          </div> : null}
          {isReadingView || !collectionView ? mainPanel : null}
          {readingContext}
        </div>
      </div>
      <MoveToFolderModal
        open={moveModalOpen}
        folders={folders}
        currentFolderId={articleToMove?.folder?._id || ''}
        onClose={closeMoveModal}
        onMove={handleMoveArticle}
        loading={moving}
        error={moveError}
      />
      {conceptModal.open && (
        <LibraryConceptModal
          open={conceptModal.open}
          highlight={conceptModal.highlight}
          onClose={() => setConceptModal({ open: false, highlight: null })}
          onSelect={handleAddConcept}
        />
      )}
      {notebookModal.open && (
        <LibraryNotebookModal
          open={notebookModal.open}
          highlight={notebookModal.highlight}
          onClose={() => setNotebookModal({ open: false, highlight: null })}
          onSend={handleSendToNotebook}
        />
      )}
      {questionModal.open && (
        <LibraryQuestionModal
          open={questionModal.open}
          highlight={questionModal.highlight}
          onClose={() => setQuestionModal({ open: false, highlight: null })}
          onCreate={handleAddQuestion}
          onAttach={handleAttachQuestion}
        />
      )}
    </div>
  );
};

export default Library;
