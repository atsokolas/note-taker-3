import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { currentAccountId } from '../../../utils/browserScope';
import { NodeViewWrapper, ReactNodeViewRenderer, useEditor } from '@tiptap/react';
import { Node, mergeAttributes } from '@tiptap/core';
import { Button, buttonClass } from '../../ui';
import InsertHighlightModal from './InsertHighlightModal';
import InsertReferenceModal from './InsertReferenceModal';
import { EntryBar, HighlightRefNode, passageContent } from '../editor/writingParts';
import NotebookActions from './NotebookActions';
import EntryHistory from '../editor/EntryHistory';
import { passageSlashItems } from '../editor/slashCommands';
import { begunLine, countWords } from '../../../pages/thinkNotesModel';
import EvergreenToggle from '../../EvergreenToggle';
import EditorDraftShell from '../editor/EditorDraftShell';
import AuthoredWorkOrigin from '../AuthoredWorkOrigin';
import useSlashCommands from '../editor/useSlashCommands';
import { handleEditorStructureShortcut } from '../editor/editorShortcuts';
import { createNotebookClaimSlashItems } from './notebookClaimSlash';
import UseDistinctionHere from '../../wiki/open-sentence/UseDistinctionHere';
import SourceCorrectionReview from '../SourceCorrectionReview';
import { useSettleIntoWiki } from '../settleIntoWiki';
import { editorNodesFromDistinctionUse, eligibleDistinctions } from '../../../utils/distinctionUse';
import { exportNotebookMarkdown, getNotebookSummaries, disposeNotebookSourceCorrection, readNoteAgainstViews, requestNotebookWordingOptions, setOppositeAside } from '../../../api/notebook';
import useHighlights from '../../../hooks/useHighlights';
import useArticles from '../../../hooks/useArticles';
import useConcepts from '../../../hooks/useConcepts';
import useQuestions from '../../../hooks/useQuestions';
import { buildDocFromBlocks, ensureBlockIds, isMongoObjectId, serializeBlocksFromDoc } from '../../../utils/notebookBlocks';
import {
  applyNotebookDoc,
  deletePieceInDocument,
  focusPieceInEditor,
  groupDocPieces,
  hydrateAsidePieces,
  movePieceInDocument,
  persistableAsidePiece,
  removePieceById,
  repositionPieceByAnchors,
  pieceIndexForSelection,
  restorePieceInDocument,
  setAsidePieceInDocument
} from '../../../utils/notebookArrangement';
import { getNotebookClaimEvidence, searchNotebookClaims } from '../../../api/organize';
import { listWikiPages } from '../../../api/wiki';
import { resolveNotebookSource } from './notebookSourceModel';
import useNotebookSourceEvergreen from './useNotebookSourceEvergreen';
import NotebookArrangementRail from './NotebookArrangementRail';
import NotebookWorkbenchPanel from './NotebookWorkbenchPanel';
import NotebookOutline, { OUTLINE_DRAG } from './NotebookOutline';
import NotebookAlternativesRail, { comparesPartnerWording } from './NotebookAlternativesRail';
import useNotebookWorkbench from './useNotebookWorkbench';
import useGhostQuote, { GhostQuote } from './useGhostQuote';
import {
  NotebookWorkbenchDecorations,
  setNotebookWorkbenchDecorations,
  setSavedTrialMarkHandler
} from './notebookWorkbenchDecorations';
import { readySavedTrialMarks, savedMarksBesidePreview } from '../../../utils/notebookSavedTrialMarks';
import { dimmedWordCount, handleWriteOnKey, undoStash } from './writeOn';
import NextSentence, { ArgumentReturn, argumentContext } from './NextSentence';
import {
  citationTargetsForMaterial,
  deleteEditorBlockById,
  focusEditorTarget,
  insertAfterEditorTarget,
  privateRecoveryFile,
  replaceEditorTargetText,
  resolveEditorTarget,
  sourceNodeForMaterial,
  targetFromEditor,
  domNotebookTarget,
  rememberNotebookHighlight,
  selectionNotebookTarget,
  scopeNotebookTarget,
  notebookTargetText,
  notebookTrialText,
  notebookTrialKey,
  retargetTrials
} from '../../../utils/notebookWorkbench';
import { readTighterSupport, rescueReadTighterPhrase } from '../../../utils/notebookReadTighter';
import { notebookWritingExtensions } from '../editor/notebookWriting';
import { pencilWordCount, writeIntoDraft } from '../editor/pencilLines';
import { buildCanonicalArticlePath, buildCanonicalHighlightPath } from '../../../utils/sourceRoutes';
import '../../../styles/think-writing.css';

const AUTOSAVE_DELAY_MS = 850;
let notebookSourceReturn = null;

const notebookSourceLink = (target) => {
  const link = target.closest?.('a[href]');
  return link && (!link.target || link.target === '_self') && link.origin === window.location.origin
    && /^\/(library|articles|wiki)(?:\/|$)/.test(link.pathname) ? link : null;
};

const createId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `block-${Math.random().toString(36).slice(2, 9)}-${Date.now()}`;
};

const jsonNodeText = (node) => {
  if (!node) return '';
  if (node.type === 'text') return node.text || '';
  return (node.content || []).map(jsonNodeText).join('');
};

const ITEM_TYPES = [
  { value: 'note', label: 'Note' },
  { value: 'claim', label: 'Claim' },
  { value: 'evidence', label: 'Evidence' }
];

const EMPTY_CLAIM_CANDIDATES = [];


const ReferenceCard = ({ label, title, meta, href }) => (
  <div className="notebook-ref-card">
    <div className="notebook-ref-label">{label}</div>
    {href ? (
      <a className="notebook-ref-title" href={href}>{title}</a>
    ) : (
      <div className="notebook-ref-title">{title}</div>
    )}
    {meta ? <div className="notebook-ref-meta">{meta}</div> : null}
  </div>
);

const createReferenceNode = ({ name, label, idKey, titleKey, metaKey, buildHref }) => Node.create({
  name,
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      [idKey]: {
        default: null,
        parseHTML: element => element.getAttribute(`data-${idKey}`),
        renderHTML: attributes => (
          attributes[idKey] ? { [`data-${idKey}`]: attributes[idKey] } : {}
        )
      },
      [titleKey]: {
        default: '',
        parseHTML: element => element.getAttribute(`data-${titleKey}`) || '',
        renderHTML: attributes => (
          attributes[titleKey] ? { [`data-${titleKey}`]: attributes[titleKey] } : {}
        )
      },
      [metaKey]: {
        default: '',
        parseHTML: element => element.getAttribute(`data-${metaKey}`) || '',
        renderHTML: attributes => (
          attributes[metaKey] ? { [`data-${metaKey}`]: attributes[metaKey] } : {}
        )
      },
      blockId: {
        default: null,
        parseHTML: element => element.getAttribute('data-block-id'),
        renderHTML: attributes => (
          attributes.blockId ? { 'data-block-id': attributes.blockId } : {}
        )
      }
    };
  },
  parseHTML() {
    return [
      { tag: `div[data-${idKey}]` }
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes)];
  },
  addNodeView() {
    return ReactNodeViewRenderer(({ node }) => {
      const title = node.attrs[titleKey] || 'Untitled';
      const meta = metaKey ? node.attrs[metaKey] : '';
      const href = buildHref ? buildHref(node.attrs) : '';
      return (
        <NodeViewWrapper className="notebook-ref-node" contentEditable={false}>
          <ReferenceCard label={label} title={title} meta={meta} href={href} />
        </NodeViewWrapper>
      );
    });
  }
});

const ArticleRefNode = createReferenceNode({
  name: 'articleRef',
  label: 'Article',
  idKey: 'articleId',
  titleKey: 'articleTitle',
  metaKey: 'articleMeta',
  buildHref: (attrs) => (attrs.articleId ? buildCanonicalArticlePath(attrs.articleId) : '')
});

const ConceptRefNode = createReferenceNode({
  name: 'conceptRef',
  label: 'Concept',
  idKey: 'conceptId',
  titleKey: 'conceptName',
  metaKey: 'conceptMeta',
  buildHref: (attrs) => (attrs.conceptName ? `/think?tab=concepts&concept=${encodeURIComponent(attrs.conceptName)}` : '')
});

const QuestionRefNode = createReferenceNode({
  name: 'questionRef',
  label: 'Question',
  idKey: 'questionId',
  titleKey: 'questionText',
  metaKey: 'questionMeta',
  buildHref: (attrs) => (attrs.questionId ? `/think?tab=questions&questionId=${attrs.questionId}` : '')
});

const WikiRefNode = createReferenceNode({
  name: 'wikiRef',
  label: 'Wiki',
  idKey: 'wikiId',
  titleKey: 'wikiTitle',
  metaKey: 'wikiMeta',
  buildHref: (attrs) => (attrs.wikiId ? `/wiki/workspace?page=${encodeURIComponent(attrs.wikiId)}` : '')
});

/* "Your view from August", or "from August 2025" once the year has turned. */
const heldMonth = (iso) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString('en-US', sameYear ? { month: 'long' } : { month: 'long', year: 'numeric' });
};

/* You hold the opposite: a sentence of this note against a view you hold, in
   one line beside it. The sentence carries a faint rule in the draft. */
export const HeldOpposite = ({ line, onAside }) => {
  const month = heldMonth(line.heldSince);
  return (
    <aside className="think-opposite" aria-label="A view you hold">
      <div>
        <p>
          You hold the opposite. Your view{month ? ` from ${month}` : ''} says{' '}
          <Link to={`/judgment/${encodeURIComponent(line.pageId)}`}>“{line.view}”</Link>
        </p>
        <Button variant="quiet" onClick={onAside}>Not now</Button>
      </div>
    </aside>
  );
};

const NotebookEditor = ({
  entry,
  stage = 'idea',
  stageControl = null,
  saving,
  error,
  onSave,
  onRegisterSave,
  onDelete,
  startWriting = false,
  startPull = false,
  claimCandidates = EMPTY_CLAIM_CANDIDATES,
  titleId = undefined,
  onInvokeAgentSkill = null,
  agentContextType = 'notebook',
  agentContextId = '',
  agentContextTitle = '',
  sourceEvergreen = null,
  onSourceCorrectionSettled = null,
  activeContext = null,
  compactContext = false,
  onOpenContext = null,
  contextPortal = null,
  alternativesPortal = null,
  onAlternativesOpenChange = null,
  onFocusAlternatives = null,
  onWorkingStateChange = null,
  onRegisterPartnerTrial = null
}) => {
  const liveSourceEvergreen = useNotebookSourceEvergreen(entry);
  const resolvedSourceEvergreen = sourceEvergreen || liveSourceEvergreen;
  const more = useRef(null);
  const slashSurfaceRef = useRef(null);
  const slashKeyDownRef = useRef(() => false);
  const referenceTriggerRef = useRef(null);
  const saveTimerRef = useRef(null);
  const saveSequenceRef = useRef(0);
  const saveInFlightRef = useRef(null);
  const dirtyRef = useRef(false);
  const hydratedEntryIdRef = useRef('');
  const titleDraftRef = useRef(entry?.title || '');
  const [titleDraft, setTitleDraft] = useState(entry?.title || '');
  const [saveState, setSaveState] = useState('idle');
  const [savedAt, setSavedAt] = useState(null);
  const [agentThreadPulse, setAgentThreadPulse] = useState(false);
  const [insertMode, setInsertMode] = useState('');
  const [stageSelection, setStageSelection] = useState(false);
  const [wikiPages, setWikiPages] = useState([]);
  const [wikiPagesLoading, setWikiPagesLoading] = useState(false);
  const [savedDistinctions, setSavedDistinctions] = useState([]);
  const [panel, setPanel] = useState(null);
  const organizeOpen = panel === 'structure';
  const settlement = useSettleIntoWiki('notebook', entry?._id, entry?.settledIn);
  const restoredFromRef = useRef('');
  const partnerRevisionRef = useRef(false);
  const [entryType, setEntryType] = useState(entry?.type || 'note');
  const [entryTags, setEntryTags] = useState(entry?.tags || []);
  const [tagInput, setTagInput] = useState('');
  const [claimId, setClaimId] = useState(entry?.claimId ? String(entry.claimId) : '');
  const [claimQuery, setClaimQuery] = useState('');
  const [claimOptions, setClaimOptions] = useState([]);
  const [claimOptionsLoading, setClaimOptionsLoading] = useState(false);
  const [claimEvidenceOpen, setClaimEvidenceOpen] = useState(false);
  const [claimEvidenceItems, setClaimEvidenceItems] = useState([]);
  const [claimEvidenceLoading, setClaimEvidenceLoading] = useState(false);
  const [organizeError, setOrganizeError] = useState('');
  const [sourceCorrection, setSourceCorrection] = useState(entry?.sourceCorrection || null);
  const [workbenchView, setWorkbenchView] = useState('material');
  const [heldTarget, setHeldTarget] = useState(null);
  const [activeTrialId, setActiveTrialId] = useState('');
  const [ephemeralTrial, setEphemeralTrial] = useState(null);
  const [trialPreview, setTrialPreview] = useState('original');
  const [workbenchReceipt, setWorkbenchReceipt] = useState(null);
  const [returnTarget, setReturnTarget] = useState(null);
  const [opposite, setOpposite] = useState(null);
  const workbench = useNotebookWorkbench(entry, { onEntryChange: onWorkingStateChange });
  const workbenchLatestRef = useRef(workbench);
  workbenchLatestRef.current = workbench;
  const updateWorkbench = workbench.update;
  const flushWorkbench = workbench.flush;
  const continuityRestoredRef = useRef('');
  const navigate = useNavigate();
  const { key: historyKey } = useLocation();
  const accountId = currentAccountId();
  const openingSource = useRef(false);
  const keepingTrial = useRef(false);
  const leavingPlace = useRef(null);
  const sourceReturn = notebookSourceReturn && notebookSourceReturn.key === historyKey
    && notebookSourceReturn.accountId === accountId && notebookSourceReturn.entryId === entry?._id
    ? notebookSourceReturn : null;
  const { highlights, highlightMap, loading: highlightsLoading, error: highlightsError } = useHighlights();
  const { articles } = useArticles({ enabled: insertMode === 'article' });
  const { concepts } = useConcepts();
  const { questions } = useQuestions({ status: 'open', enabled: insertMode === 'question' });
  const applyDistinctionRef = useRef(() => {});
  const usableDistinctionsRef = useRef([]);
  const highlightLookupRef = useRef((id) => highlightMap.get(String(id)));
  const usableDistinctions = useMemo(
    () => savedDistinctions.filter((item) => item.sourceId !== String(entry?._id || '')),
    [entry?._id, savedDistinctions]
  );
  usableDistinctionsRef.current = usableDistinctions;
  const slashActionItems = useMemo(() => ([
    {
      id: 'insertHighlight',
      label: 'Insert highlight',
      description: 'Bring a saved highlight onto the page.',
      keywords: ['highlight', 'quote', 'evidence'],
      intent: 'artifact',
      artifactType: 'evidence',
      onSelect: () => setInsertMode('highlight')
    },
    {
      id: 'insertArticle',
      label: 'Insert article',
      description: 'Reference a saved article.',
      keywords: ['article', 'source', 'read'],
      intent: 'artifact',
      onSelect: () => setInsertMode('article')
    },
    {
      id: 'insertConcept',
      label: 'Insert concept',
      description: 'Link a concept into the draft.',
      keywords: ['concept', 'idea', 'topic'],
      intent: 'artifact',
      artifactType: 'concept',
      onSelect: () => setInsertMode('concept')
    },
    {
      id: 'insertQuestion',
      label: 'Insert question',
      description: 'Pull in an open question.',
      keywords: ['question', 'prompt', 'open'],
      intent: 'artifact',
      artifactType: 'question',
      onSelect: () => setInsertMode('question')
    },
    {
      id: 'useDistinction',
      label: 'Use this here',
      description: 'Keep the wording of a named distinction on this page.',
      keywords: ['use', 'distinction', 'instrument', 'definition'],
      onSelect: () => {
        const choices = usableDistinctionsRef.current;
        if (choices.length === 1) {
          applyDistinctionRef.current(choices[0]);
          return;
        }
        setInsertMode('distinction');
      }
    },
    ...createNotebookClaimSlashItems({ claimId, navigate })
  ]), [claimId, navigate]);

  useEffect(() => {
    highlightLookupRef.current = (id) => highlightMap.get(String(id));
  }, [highlightMap]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const notes = typeof getNotebookSummaries === 'function'
          ? await getNotebookSummaries()
          : [];
        if (!cancelled) {
          setSavedDistinctions(eligibleDistinctions([
            ...(Array.isArray(notes) ? notes : []),
            ...(Array.isArray(concepts) ? concepts : [])
          ]));
        }
      } catch (_ignored) {
        if (!cancelled) setSavedDistinctions([]);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [concepts, entry?._id]);

  const highlightExtension = useMemo(
    () => HighlightRefNode.configure({
      getHighlightById: (id) => highlightLookupRef.current?.(id)
    }),
    []
  );

  /* A note opens as reading, not as a cursor already in your work.
     /think opens straight into whichever note you were last in, and the body
     was a live editor on first paint — so a keystroke aimed at the page (or a
     stray one on the way to the search field) landed in the note. Editing is
     now something you ask for: click the body, or press Edit. */
  const [editingBody, setEditingBody] = useState(false);
  const [bodyHasFocus, setBodyHasFocus] = useState(false);
  const [asidePieces, setAsidePieces] = useState(() => hydrateAsidePieces(entry?.asidePieces));
  const asidePiecesRef = useRef(asidePieces);
  const writeAsidePieces = (next) => {
    const resolved = typeof next === 'function' ? next(asidePiecesRef.current) : next;
    asidePiecesRef.current = resolved;
    setAsidePieces(resolved);
  };
  const [arrangementReceipt, setArrangementReceipt] = useState(null);
  const [partnerOptionsStatus, setPartnerOptionsStatus] = useState('idle');
  const [partnerOptionsNotice, setPartnerOptionsNotice] = useState('');
  const partnerOptionsAbortRef = useRef(null);
  const partnerOptionsRequestRef = useRef(null);
  const [finishError, setFinishError] = useState('');
  const [docTick, setDocTick] = useState(0);
  const highlightedRef = useRef(null);
  const ghostKeyRef = useRef(null);
  const writeOnKeyRef = useRef(null);

  const editor = useEditor({
    // Wait for the lazy route to commit before creating a live editor view.
    immediatelyRender: false,
    editable: false,
    extensions: [
      ...notebookWritingExtensions(),
      NotebookWorkbenchDecorations,
      highlightExtension,
      ArticleRefNode,
      ConceptRefNode,
      QuestionRefNode,
      WikiRefNode
    ],
    content: entry?.blocks?.length ? buildDocFromBlocks(entry.blocks) : (entry?.content || '<p></p>'),
    editorProps: {
      attributes: {
        class: 'think-notebook-editor-body',
        'aria-label': 'Notebook page',
        'data-markdown-shortcuts': 'headings lists quotes divider code'
      },
      handleKeyDown: (view, event) => (
        writeOnKeyRef.current?.(event)
        || slashKeyDownRef.current?.(view, event)
        || ghostKeyRef.current?.(event)
        || handleEditorStructureShortcut({ editor, event, allowTitle: true })
        || false
      ),
      handleTextInput: (view, from, to, text) => {
        const before = view.state.doc.textBetween(Math.max(0, from - 1), from, '', '');
        const atBoundary = !before || /\s/.test(before);
        if (text === '@' && atBoundary) {
          referenceTriggerRef.current = { from, to: to + 1 };
          window.requestAnimationFrame?.(() => setInsertMode('article'));
        } else if (text === '[' && before === '[') {
          referenceTriggerRef.current = { from: Math.max(0, from - 1), to: to + 1 };
          window.requestAnimationFrame?.(() => setInsertMode('concept'));
        }
        return false;
      }
    }
  });

  useLayoutEffect(() => {
    if (editor) editor.setEditable(editingBody);
  }, [editor, editingBody]);

  /* Editable before the caret moves: a closed editor takes no selection, so
     focusing it would neither place the caret nor scroll to it. Quietly, since
     opening the page is not an edit to save. Tiptap lands focus a frame later,
     and its own scroll misses Think's scrolling shell, so the page is brought to
     the caret in the frame after it lands. */
  const resumeWriting = useCallback((target) => {
    editor?.setEditable(true, false);
    setEditingBody(true);
    const found = focusEditorTarget(editor, target);
    setReturnTarget(found ? target : null);
    if (!found) editor?.commands.focus('end');
    window.requestAnimationFrame(() => editor?.commands.scrollIntoView());
  }, [editor]);

  /* Opening a different note starts it closed again. Carrying the open state
     across would mean the second note you looked at was live before you had
     read a word of it. */
  useEffect(() => {
    setEditingBody(Boolean(startWriting));
    setBodyHasFocus(false);
    setHeldTarget(null);
    setActiveTrialId('');
    setEphemeralTrial(null);
    setTrialPreview('original');
    setWorkbenchView('material');
    setWorkbenchReceipt(null);
    setReturnTarget(null);
    setStageSelection(false);
    const focusFrame = startWriting && editor ? window.requestAnimationFrame(() => {
      if (startWriting === 'next') resumeWriting(workbenchLatestRef.current.state.nextTimeLine.target);
      else editor.commands.focus('start');
    }) : null;
    setSaveState('idle');
    saveSequenceRef.current += 1;
    dirtyRef.current = false;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    return () => { if (focusFrame != null) window.cancelAnimationFrame?.(focusFrame); };
  }, [entry?._id, startWriting, editor, resumeWriting]);

  const startEditingBody = (event) => {
    if (editingBody) return;
    let pos = null;
    if (editor?.view?.posAtCoords && event && Number.isFinite(event.clientX)) {
      try {
        pos = editor.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
      } catch (_err) {
        pos = null;
      }
    }
    setEditingBody(true);
    window.requestAnimationFrame?.(() => {
      if (!editor) return;
      if (Number.isInteger(pos)) {
        editor.commands.setTextSelection?.(pos);
        editor.commands.focus?.();
        return;
      }
      editor.commands?.focus?.();
    });
  };

  const ghostQuote = useGhostQuote(editor, { enabled: editingBody, createId });
  ghostKeyRef.current = ghostQuote.handleKey;

  /* A picker open is still writing — see the hook. */

  const slashCommands = useSlashCommands({
    editor,
    variant: 'full',
    containerRef: slashSurfaceRef,
    extraItems: slashActionItems,
    queryItems: (query) => passageSlashItems(highlights, query, (highlight) => handleInsertHighlightRef.current(highlight))
  });
  const handleInsertHighlightRef = useRef(null);
  useEffect(() => { handleInsertHighlightRef.current = handleInsertHighlight; });
  const wordCount = useMemo(
    () => countWords(editor?.getText?.() || '') - dimmedWordCount(editor?.state?.doc, workbench.state.dimmed) - pencilWordCount(editor?.state?.doc),
    [editor, docTick, workbench.state.dimmed] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const readExcerpt = useCallback(() => {
    const target = domNotebookTarget(editor) || selectionNotebookTarget(editor) || highlightedRef.current;
    return target && resolveEditorTarget(editor, target, { requireSameText: true }).status === 'ready'
      ? notebookTargetText(target) : targetFromEditor(editor)?.baseText || '';
  }, [editor]);

  const hasWrittenPoints = activeContext === 'outline' && workbench.state.outline.some(point => point.blockId);
  const blockIdsInDraft = useMemo(() => {
    if (!hasWrittenPoints) return undefined;
    const ids = new Set();
    editor?.state?.doc?.descendants?.(node => { if (node.attrs?.blockId) ids.add(node.attrs.blockId); });
    return ids;
  }, [editor, docTick, hasWrittenPoints]); // eslint-disable-line react-hooks/exhaustive-deps

  const changeOutline = useCallback(outline => updateWorkbench(current => ({ ...current, outline })), [updateWorkbench]);
  const goToPoint = useCallback(blockId => focusEditorTarget(editor, { blockId }), [editor]);
  const writeOutlineOut = useCallback((nodes) => {
    const written = writeIntoDraft(editor, nodes);
    if (written) setEditingBody(true);
    return written;
  }, [editor]);

  /* Pull a passage in from anywhere (⌘K): the passage picker opens on the note. */
  useEffect(() => {
    if (startPull && editor) setInsertMode('highlight');
  }, [startPull, editor]);

  useEffect(() => {
    slashKeyDownRef.current = slashCommands.onKeyDown;
  }, [slashCommands.onKeyDown]);

  useEffect(() => {
    if (!entry?._id) return;
    const incomingEntryId = String(entry._id);
    if (hydratedEntryIdRef.current === incomingEntryId) return;
    hydratedEntryIdRef.current = incomingEntryId;
    setTitleDraft(entry.title || '');
    titleDraftRef.current = entry.title || '';
    setEntryType(entry.type || 'note');
    setEntryTags(Array.isArray(entry.tags) ? entry.tags : []);
    setClaimId(entry.claimId ? String(entry.claimId) : '');
    setOrganizeError('');
    setClaimEvidenceOpen(false);
    setClaimEvidenceItems([]);
    setPanel(null);
    writeAsidePieces(hydrateAsidePieces(entry.asidePieces));
    setArrangementReceipt(null);
    if (editor) {
      const content = entry.blocks?.length ? buildDocFromBlocks(entry.blocks) : (entry.content || '<p></p>');
      editor.commands.setContent(content, false);
    }
  }, [entry, editor]);

  useEffect(() => {
    setSourceCorrection(entry?.sourceCorrection || null);
  }, [entry?._id, entry?.sourceCorrection]);

  useEffect(() => {
    if (insertMode !== 'concept') return undefined;
    let cancelled = false;
    setWikiPagesLoading(true);
    listWikiPages({ limit: 120, summary: 1, includeLowQuality: 1 })
      .then((pages) => {
        if (!cancelled) setWikiPages(Array.isArray(pages) ? pages : []);
      })
      .catch(() => {
        if (!cancelled) setWikiPages([]);
      })
      .finally(() => {
        if (!cancelled) setWikiPagesLoading(false);
      });
    return () => { cancelled = true; };
  }, [insertMode]);

  const conceptAndWikiTargets = useMemo(() => ([
    ...(concepts || []).map(item => ({ ...item, referenceKind: 'concept' })),
    ...(wikiPages || []).map(item => ({ ...item, referenceKind: 'wiki' }))
  ]), [concepts, wikiPages]);

  useEffect(() => {
    let cancelled = false;
    if (!organizeOpen || entryType !== 'evidence') {
      setClaimOptions([]);
      setClaimOptionsLoading(false);
      return;
    }
    const loadClaims = async () => {
      setClaimOptionsLoading(true);
      try {
        const claims = await searchNotebookClaims(claimQuery);
        if (cancelled) return;
        const localClaims = (claimCandidates || []).filter(item => item && String(item._id || item.id));
        const merged = new Map();
        [...localClaims, ...claims].forEach(item => {
          const key = String(item._id || item.id);
          if (!key || key === String(entry?._id)) return;
          merged.set(key, {
            _id: key,
            title: item.title || item.name || 'Untitled claim',
            tags: item.tags || []
          });
        });
        setClaimOptions(Array.from(merged.values()));
      } catch (err) {
        if (!cancelled) {
          setOrganizeError(err.response?.data?.error || 'Failed to load claim options.');
          const localClaims = (claimCandidates || []).filter(item => String(item?._id) !== String(entry?._id));
          setClaimOptions(localClaims.map(item => ({
            _id: item._id,
            title: item.title || 'Untitled claim',
            tags: item.tags || []
          })));
        }
      } finally {
        if (!cancelled) setClaimOptionsLoading(false);
      }
    };
    loadClaims();
    return () => {
      cancelled = true;
    };
  }, [organizeOpen, entryType, claimQuery, entry?._id, claimCandidates]);

  useEffect(() => {
    let cancelled = false;
    if (!organizeOpen || !claimEvidenceOpen || entryType !== 'claim' || !entry?._id || entry?.type !== 'claim') {
      setClaimEvidenceItems([]);
      setClaimEvidenceLoading(false);
      return;
    }
    const loadEvidence = async () => {
      setClaimEvidenceLoading(true);
      try {
        const data = await getNotebookClaimEvidence(entry._id);
        if (!cancelled) {
          setClaimEvidenceItems(Array.isArray(data?.evidence) ? data.evidence : []);
        }
      } catch (err) {
        if (!cancelled) {
          setOrganizeError(err.response?.data?.error || 'Failed to load evidence.');
        }
      } finally {
        if (!cancelled) setClaimEvidenceLoading(false);
      }
    };
    loadEvidence();
    return () => {
      cancelled = true;
    };
  }, [organizeOpen, claimEvidenceOpen, entryType, entry?._id, entry?.type]);

  const notebookSourceMeta = useMemo(() => resolveNotebookSource(entry), [entry]);

  const addTag = () => {
    const nextTag = tagInput.trim();
    if (!nextTag) return;
    if (entryTags.some(tag => tag.toLowerCase() === nextTag.toLowerCase())) {
      setTagInput('');
      return;
    }
    setEntryTags(prev => [...prev, nextTag]);
    scheduleSave();
    setTagInput('');
  };

  const removeTag = (tagValue) => {
    setEntryTags(prev => prev.filter(tag => tag !== tagValue));
    scheduleSave();
  };

  const buildSavePayload = useCallback(() => {
    if (!entry || !editor) return null;
    const currentDoc = editor.getJSON();
    const normalized = ensureBlockIds(currentDoc);
    if (normalized.changed) {
      editor.commands.setContent(normalized.node, false);
    }
    const blocks = serializeBlocksFromDoc(normalized.node);
    return {
      id: entry._id,
      title: titleDraftRef.current.trim(),
      content: editor.getHTML(),
      blocks,
      asidePieces: hydrateAsidePieces(asidePiecesRef.current),
      type: entryType,
      tags: entryTags,
      claimId: entryType === 'evidence' ? (claimId || null) : null,
      linkedArticleId: isMongoObjectId(entry.linkedArticleId) ? String(entry.linkedArticleId) : null
    };
  }, [claimId, editor, entry, entryTags, entryType]);

  const commitDraft = useCallback(async () => {
    // A navigation flush waits for the pending save, then includes any words
    // typed while that request was in flight. Requests cannot overtake each other.
    while (saveInFlightRef.current) await saveInFlightRef.current;
    if (!dirtyRef.current) return true;
    const payload = buildSavePayload();
    if (!payload) return false;
    if (restoredFromRef.current) payload.restoredFrom = restoredFromRef.current;
    if (partnerRevisionRef.current) payload.revisionBoundary = true;
    restoredFromRef.current = '';
    const sequence = ++saveSequenceRef.current;
    dirtyRef.current = false;
    setSaveState('saving');
    const attempt = (async () => {
      await Promise.resolve();
      try {
        await onSave(payload);
        if (payload.revisionBoundary) partnerRevisionRef.current = false;
        if (sequence === saveSequenceRef.current) {
          setSaveState(dirtyRef.current ? 'dirty' : 'saved');
          if (!dirtyRef.current) setSavedAt(new Date().toISOString());
        }
        return true;
      } catch (_saveError) {
        if (sequence === saveSequenceRef.current) {
          dirtyRef.current = true;
          setSaveState('error');
        }
        return false;
      } finally { saveInFlightRef.current = null; }
    })();
    saveInFlightRef.current = attempt;
    return attempt;
  }, [buildSavePayload, onSave]);

  const commitRef = useRef(commitDraft);
  commitRef.current = commitDraft;

  const writingPlace = useCallback(() => {
    const range = { fullRange: true };
    const target = domNotebookTarget(editor, range) || selectionNotebookTarget(editor, range) || targetFromEditor(editor);
    return target ? { target, scrollY: Math.max(0, window.scrollY || 0), updatedAt: new Date().toISOString() } : null;
  }, [editor]);

  const rememberWritingPlace = useCallback((place = writingPlace()) => {
    if (place) updateWorkbench(current => ({ ...current, continuity: place }));
    return place;
  }, [writingPlace, updateWorkbench]);

  const flushWriting = useCallback(async () => {
    do {
      if (!await commitDraft()) return false;
      if (!dirtyRef.current && !await flushWorkbench()) return false;
    } while (dirtyRef.current);
    return true;
  }, [commitDraft, flushWorkbench]);

  useEffect(() => {
    onRegisterSave?.(() => {
      rememberWritingPlace();
      return flushWriting();
    });
    return () => onRegisterSave?.(null);
  }, [flushWriting, onRegisterSave, rememberWritingPlace]);

  const followSource = async (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = notebookSourceLink(event.target);
    if (!link) return;
    event.preventDefault();
    if (openingSource.current) return;
    openingSource.current = true;
    const place = rememberWritingPlace(leavingPlace.current?.entryId === entry._id ? leavingPlace.current.place : undefined);
    leavingPlace.current = null;
    try {
      if (!(await flushWriting()) || editor?.isDestroyed) return;
      notebookSourceReturn = place && accountId ? { ...place, entryId: entry._id, key: historyKey, accountId } : null;
      navigate(link.pathname + link.search + link.hash);
    } finally {
      openingSource.current = false;
    }
  };

  useEffect(() => {
    if (!editor || !sourceReturn) return undefined;
    continuityRestoredRef.current = String(sourceReturn.entryId);
    setEditingBody(true);
    const frame = requestAnimationFrame(() => {
      if (focusEditorTarget(editor, sourceReturn.target, { selection: true })) {
        window.scrollTo({ top: sourceReturn.scrollY, behavior: 'auto' });
        editor.commands.scrollIntoView?.();
      }
      if (notebookSourceReturn === sourceReturn) notebookSourceReturn = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, sourceReturn]);

  useEffect(() => {
    const entryId = String(entry?._id || '');
    if (!editor || !entryId || sourceReturn || continuityRestoredRef.current === entryId) return undefined;
    continuityRestoredRef.current = entryId;
    const explicitIntent = [...new URLSearchParams(window.location.search).keys()]
      .some(key => !['tab', 'entryId'].includes(key));
    if (explicitIntent || (stage !== 'done' && workbench.state.nextTimeLine?.text)
      || !workbench.state.continuity?.target?.blockId) return undefined;
    const frame = window.requestAnimationFrame(() => {
      focusEditorTarget(editor, workbench.state.continuity.target);
      window.scrollTo?.({ top: workbench.state.continuity.scrollY || 0, behavior: 'auto' });
    });
    return () => window.cancelAnimationFrame?.(frame);
  }, [editor, entry?._id, workbench.state.continuity]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!editor || !returnTarget) return undefined;
    const edited = () => setReturnTarget(null);
    editor.on('update', edited);
    return () => editor.off('update', edited);
  }, [editor, returnTarget]);

  /* Read on open and when the hand leaves the page, never after an autosave,
     so the line can't appear under the caret. The server asks only about
     sentences it has not read before. */
  useEffect(() => {
    if (!entry?._id || !editor) return undefined;
    let live = true;
    const read = () => readNoteAgainstViews(entry._id).then((line) => { if (live) setOpposite(line); }).catch(() => {});
    const readSaved = () => commitRef.current().then(saved => { if (saved) read(); });
    read();
    editor.on('blur', readSaved);
    return () => { live = false; editor.off('blur', readSaved); };
  }, [editor, entry?._id]);

  const setAsideOpposite = () => {
    const key = opposite?.key;
    setOpposite(null);
    if (key) setOppositeAside(entry._id, key).catch(() => {});
  };

  const scheduleSave = useCallback(() => {
    dirtyRef.current = true;
    setSaveState('dirty');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => commitRef.current(), AUTOSAVE_DELAY_MS);
  }, []);

  useEffect(() => {
    if (!editor || !editingBody) return undefined;
    const onUpdate = () => scheduleSave();
    editor.on('update', onUpdate);
    return () => editor.off('update', onUpdate);
  }, [editingBody, editor, scheduleSave]);

  useEffect(() => {
    if (!editor) return undefined;
    let ticket = 0;
    const remember = (settled) => {
      highlightedRef.current = rememberNotebookHighlight(editor, highlightedRef.current, { settled });
    };
    const rememberLive = () => remember(false);
    const bump = () => {
      setDocTick((value) => value + 1);
      const mine = ++ticket;
      queueMicrotask(() => {
        if (mine !== ticket || editor.isDestroyed) return;
        remember(false);
        const dom = editor.view?.dom;
        const stillWriting = editor.isFocused || Boolean(dom && (document.activeElement === dom || dom.contains(document.activeElement)));
        if (!stillWriting || domNotebookTarget(editor)) return;
        window.requestAnimationFrame(() => {
          if (mine !== ticket || editor.isDestroyed) return;
          remember(true);
        });
      });
    };
    const dom = editor.view?.dom;
    editor.on('update', bump);
    editor.on('selectionUpdate', bump);
    document.addEventListener('selectionchange', rememberLive);
    // Tab moves focus before selectionchange. Snapshot the phrase on the way out.
    dom?.addEventListener('keydown', rememberLive, true);
    return () => {
      ticket += 1;
      editor.off('update', bump);
      editor.off('selectionUpdate', bump);
      document.removeEventListener('selectionchange', rememberLive);
      dom?.removeEventListener('keydown', rememberLive, true);
    };
  }, [editor]);

  const arrangementDoc = editor?.getJSON?.() || { type: 'doc', content: [] };
  const arrangementPieces = groupDocPieces(arrangementDoc);
  const nextLine = workbench.state.nextTimeLine;
  const nextPiece = nextLine.target?.blockId ? arrangementPieces.find(piece =>
    piece.nodes.some(node => node.attrs?.blockId === nextLine.target.blockId)) : null;
  const returnContext = stage !== 'done' && nextLine.text ? argumentContext(nextPiece, highlightMap) : null;
  const sameReturnSource = returnContext?.href && returnContext.href === notebookSourceMeta?.href;
  const keepSource = resolvedSourceEvergreen?.status === 'ready' ? (
    <EvergreenToggle
      className="think-notebook-editor-provenance__keep"
      evergreen={resolvedSourceEvergreen.evergreen}
      label={resolvedSourceEvergreen.evergreen ? 'Kept in Library' : 'Keep source'}
      onChange={resolvedSourceEvergreen.setEvergreen}
    />
  ) : null;
  const correctionPieces = sourceCorrection?.sourceUseId ? arrangementPieces.filter(piece =>
    piece.nodes.some(node => node.attrs?.blockId === sourceCorrection.sourceUseId || (sourceCorrection.sourceType === 'highlight' &&
      sourceCorrection.sourceObjectId && node.attrs?.highlightId === sourceCorrection.sourceObjectId))) : [];
  const currentPieceIndex = pieceIndexForSelection(
    arrangementDoc,
    editor?.state?.selection
  );

  useEffect(() => () => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
  }, []);

  const insertTriggeredReference = (node) => {
    if (!editor) return;
    const range = referenceTriggerRef.current;
    referenceTriggerRef.current = null;
    if (range && editor.chain) {
      editor.chain().focus().deleteRange(range).insertContent(node).run();
      return;
    }
    editor.commands.insertContent(node);
  };

  const handleInsertHighlight = (highlight) => {
    if (!editor) return;
    editor.chain().focus().insertContent(passageContent(highlight, { blockId: createId() })).run();
  };

  const handleInsertArticle = (article) => {
    if (!editor) return;
    insertTriggeredReference({
      type: 'articleRef',
      attrs: {
        articleId: article._id,
        articleTitle: article.title || 'Untitled article',
        articleMeta: article.source || '',
        blockId: createId()
      }
    });
  };

  const handleInsertConcept = (concept) => {
    if (!editor) return;
    insertTriggeredReference({
      type: 'conceptRef',
      attrs: {
        conceptId: concept._id || '',
        conceptName: concept.name || 'Concept',
        conceptMeta: concept.description || '',
        blockId: createId()
      }
    });
  };

  const handleInsertQuestion = (question) => {
    if (!editor) return;
    editor.commands.insertContent({
      type: 'questionRef',
      attrs: {
        questionId: question._id,
        questionText: question.text || 'Question',
        questionMeta: question.linkedTagName || question.conceptName || '',
        blockId: createId()
      }
    });
  };

  const handleInsertWiki = (page) => {
    if (!editor) return;
    insertTriggeredReference({
      type: 'wikiRef',
      attrs: {
        wikiId: page._id,
        wikiTitle: page.title || 'Untitled wiki',
        wikiMeta: page.pageType === 'repo' ? 'Repo' : page.pageType === 'company_dossier' ? 'Company' : 'Page',
        blockId: createId()
      }
    });
  };

  const applyDistinction = (record) => {
    if (!editor) return;
    startEditingBody();
    const nodes = editorNodesFromDistinctionUse(record);
    if (!nodes.length) return;
    editor.chain().focus().insertContent(nodes).run();
    setInsertMode('');
  };
  applyDistinctionRef.current = applyDistinction;

  const handleAskSelection = (selectedText) => {
    const passage = String(selectedText || '').trim();
    if (!passage || !onInvokeAgentSkill) return;
    setHeldTarget(targetFromEditor(editor));
    setAgentThreadPulse(true);
    onOpenContext?.('partner');
    window.setTimeout(() => setAgentThreadPulse(false), 720);
    onInvokeAgentSkill({
      id: `notebook-selection-${entry?._id || 'draft'}-${Date.now()}`,
      mode: 'draft',
      prompt: `Work with this exact passage from “${titleDraft || entry?.title || 'Untitled'}”:\n\n“${passage}”\n\nHelp me sharpen, challenge, or extend it. Ask a clarifying question if my intent is ambiguous.`,
      contextType: agentContextType || 'notebook',
      contextId: agentContextId || entry?._id || '',
      contextTitle: agentContextTitle || titleDraft || entry?.title || 'Notebook'
    });
  };

  const handleArrangeReveal = (pieceIndex) => {
    const wasEditing = editingBody;
    startEditingBody();
    if (wasEditing || !Number.isInteger(pieceIndex) || !editor) return;
    window.requestAnimationFrame?.(() => focusPieceInEditor(editor, pieceIndex));
  };

  const rememberArrangement = (label, operation) => {
    setArrangementReceipt({
      label,
      operation
    });
    startEditingBody();
    scheduleSave();
  };

  const handleArrangeMove = (direction, pieceIndex = currentPieceIndex) => {
    if (!editor || !Number.isInteger(pieceIndex)) return;
    const previous = editor.getJSON();
    const previousPieces = groupDocPieces(previous);
    const movedPiece = previousPieces[pieceIndex];
    const result = movePieceInDocument(previous, pieceIndex, direction);
    if (!result?.moved) return;
    applyNotebookDoc(editor, result.doc);
    focusPieceInEditor(editor, result.toIndex);
    rememberArrangement(`Undo moving “${result.label}”`, {
      type: 'move',
      pieceId: movedPiece?.nodes?.[0]?.attrs?.blockId || '',
      beforeId: previousPieces[pieceIndex - 1]?.nodes?.[0]?.attrs?.blockId || '',
      afterId: previousPieces[pieceIndex + 1]?.nodes?.[0]?.attrs?.blockId || ''
    });
  };

  const handleArrangeUndo = () => {
    if (!editor || !arrangementReceipt?.operation) return;
    const operation = arrangementReceipt.operation;
    const current = editor.getJSON();
    let nextDoc = current;
    let applied = false;
    if (operation.type === 'move') {
      const result = repositionPieceByAnchors(current, operation.pieceId, operation);
      nextDoc = result.doc;
      applied = result.moved;
    } else if (operation.type === 'set-aside') {
      const result = restorePieceInDocument(current, operation.piece);
      nextDoc = result.doc;
      applied = result.restored;
      if (applied) writeAsidePieces((items) => items.filter((item) => item.id !== operation.piece.id));
    } else if (operation.type === 'bring-back') {
      const result = removePieceById(current, operation.piece.id);
      nextDoc = result.doc;
      applied = result.deleted;
      if (applied) writeAsidePieces((items) => [...items, operation.piece]);
    }
    if (!applied) {
      setArrangementReceipt({ label: 'That passage moved again. Choose its destination to continue.', operation: null });
      return;
    }
    applyNotebookDoc(editor, nextDoc);
    setArrangementReceipt(null);
    startEditingBody();
    scheduleSave();
  };

  const handleSetAside = (pieceIndex) => {
    if (!editor) return;
    const previous = editor.getJSON();
    const { doc, aside } = setAsidePieceInDocument(previous, pieceIndex);
    if (!aside) return;
    writeAsidePieces((current) => ([...current, persistableAsidePiece(aside)]));
    applyNotebookDoc(editor, doc);
    rememberArrangement(`Undo setting aside “${aside.label}”`, {
      type: 'set-aside',
      piece: persistableAsidePiece(aside)
    });
  };

  const handleRestoreAside = (id) => {
    if (!editor) return;
    const piece = asidePiecesRef.current.find((item) => item.id === id);
    if (!piece) return;
    const restored = restorePieceInDocument(editor.getJSON(), persistableAsidePiece(piece));
    if (!restored.restored) {
      setArrangementReceipt({ label: 'Choose where this passage should return.', operation: null });
      return;
    }
    writeAsidePieces((current) => current.filter((item) => item.id !== id));
    applyNotebookDoc(editor, restored.doc);
    rememberArrangement(`Undo bringing back “${piece.label}”`, {
      type: 'bring-back',
      piece: persistableAsidePiece(piece)
    });
  };

  const handleDeletePiece = (pieceIndex) => {
    if (!editor) return;
    const pieces = groupDocPieces(editor.getJSON());
    const piece = pieces[pieceIndex];
    if (!piece) return;
    if (!window.confirm(`Delete “${piece.label}”? It will not wait in Set aside.`)) return;
    const { doc, deleted } = deletePieceInDocument(editor.getJSON(), pieceIndex);
    if (!deleted) return;
    applyNotebookDoc(editor, doc);
    setArrangementReceipt(null);
    startEditingBody();
    scheduleSave();
  };

  const targetForPiece = (pieceIndex = currentPieceIndex) => {
    const piece = arrangementPieces[pieceIndex];
    const node = piece?.nodes?.[0];
    const blockId = String(node?.attrs?.blockId || '');
    if (!blockId) return targetFromEditor(editor);
    const caret = targetFromEditor(editor);
    return { blockId, offset: caret?.blockId === blockId ? caret.offset : 0, baseText: jsonNodeText(node) };
  };

  const holdCurrentPlace = (pieceIndex = currentPieceIndex) => {
    const next = targetForPiece(pieceIndex) || targetFromEditor(editor);
    setHeldTarget(next);
    return next;
  };

  const openMaterial = (pieceIndex = currentPieceIndex) => {
    holdCurrentPlace(pieceIndex);
    setWorkbenchView('material');
    setTrialPreview('original');
    onOpenContext?.('material');
  };

  const stageMaterial = (item) => {
    const target = heldTarget || targetFromEditor(editor) || { blockId: '', offset: 0, baseText: '' };
    workbench.update(current => ({
      ...current,
      materials: [...current.materials, { ...item, id: createId(), target, createdAt: new Date().toISOString() }]
    }));
    setWorkbenchView('material');
    onOpenContext?.('material');
  };

  const removeMaterial = (id) => workbench.update(current => ({
    ...current,
    materials: current.materials.filter(item => item.id !== id)
  }));

  const insertMaterial = (material) => {
    const target = heldTarget?.blockId ? heldTarget : material.target;
    const node = sourceNodeForMaterial(material);
    const result = insertAfterEditorTarget(editor, target, node);
    if (!result.applied) {
      setWorkbenchReceipt({ type: 'error', text: 'Choose a place in the draft before inserting this source.' });
      return;
    }
    const insertedBlockId = node.attrs.blockId;
    workbench.update(current => ({
      ...current,
      materials: current.materials.map(item => item.id === material.id ? { ...item, insertedBlockId } : item)
    }));
    setWorkbenchReceipt({
      type: 'insert',
      text: 'Passage added here. Its source came with it.',
      insertedBlockId,
      materialId: material.id
    });
    scheduleSave();
    focusEditorTarget(editor, target);
  };

  const undoWorkbenchReceipt = () => {
    if (workbenchReceipt?.type === 'insert' && deleteEditorBlockById(editor, workbenchReceipt.insertedBlockId)) {
      workbench.update(current => ({
        ...current,
        materials: current.materials.map(item => item.id === workbenchReceipt.materialId ? { ...item, insertedBlockId: '' } : item)
      }));
      scheduleSave();
    } else if (workbenchReceipt?.type === 'thought' && deleteEditorBlockById(editor, workbenchReceipt.insertedBlockId)) {
      workbench.update(current => ({ ...current, looseThoughts: [...current.looseThoughts, workbenchReceipt.thought] }));
      scheduleSave();
    } else if (workbenchReceipt?.type === 'trial') {
      const target = { ...workbenchReceipt.target, baseText: workbenchReceipt.after, ...(workbenchReceipt.target.scope ? { rangeEnd: workbenchReceipt.target.rangeStart + workbenchReceipt.adoptedLength } : {}) };
      const undone = replaceEditorTargetText(editor, target, workbenchReceipt.before);
      if (undone.applied) scheduleSave();
      else setWorkbenchReceipt({ type: 'error', text: 'The paragraph changed again, so both versions were kept.' });
      return;
    } else if (workbenchReceipt?.type === 'stash') {
      if (!undoStash(editor, workbench, workbenchReceipt)) {
        setWorkbenchReceipt({ type: 'error', text: 'The note changed, so it’s still in your scratchpad.' });
        return;
      }
      scheduleSave();
    } else if (workbenchReceipt?.type === 'next-line') {
      workbench.update(current => ({ ...current, nextTimeLine: workbenchReceipt.previous }));
    }
    setWorkbenchReceipt(null);
  };

  const startTrial = (pieceIndex = currentPieceIndex, scope = 'paragraph', base = null, intent = 'wording') => {
    const nextTarget = scopeNotebookTarget(base || targetForPiece(pieceIndex), scope);
    if (!nextTarget?.blockId) return;
    const trialShape = { target: nextTarget, intent };
    const existing = workbench.state.trials.find(item => notebookTrialKey(item) === notebookTrialKey(trialShape));
    if (!existing && workbench.state.trials.length >= 40) {
      setWorkbenchReceipt({ type: 'error', text: 'This note holds 40 alternatives. Discard an unused one to make room.' });
      return;
    }
    const trial = existing || {
      id: createId(),
      target: nextTarget,
      alternative: '',
      origin: 'human',
      ...(intent === 'tighter' ? { intent: 'tighter' } : {}),
      updatedAt: new Date().toISOString()
    };
    setHeldTarget(nextTarget);
    setEphemeralTrial(existing ? null : trial);
    setActiveTrialId(trial.id);
    setWorkbenchView('trial');
    onFocusAlternatives?.();
    setTrialPreview('original');
    if (!alternativesPortal) onOpenContext?.('material');
  };

  const startTrialFromSelection = () => {
    const live = selectionNotebookTarget(editor);
    const remembered = highlightedRef.current;
    const rememberedReady = remembered
      && resolveEditorTarget(editor, remembered, { requireSameText: true }).status === 'ready';
    const selected = (!editor.isFocused && rememberedReady ? remembered : null) || live;
    if (!selected) {
      setWorkbenchReceipt({ type: 'error', text: 'Highlight a word, phrase, or paragraph to try other wording.' });
      return;
    }
    startTrial(currentPieceIndex, selected.scope || 'paragraph', selected);
  };

  const startReadTighter = (pieceIndex = currentPieceIndex) => {
    const piece = arrangementPieces[pieceIndex];
    const support = readTighterSupport(piece);
    if (!support.supported) {
      setWorkbenchReceipt({ type: 'error', text: `${support.reason} Try another wording instead.` });
      return;
    }
    startTrial(pieceIndex, 'paragraph', null, 'tighter');
  };

  const requestPartnerOptions = async () => {
    if (!entry?._id || !activeTrial || activeTrial.intent === 'tighter') return;
    if (activeTrialResolution.status !== 'ready') return;
    const target = { ...activeTrial.target };
    const requestId = createId();
    partnerOptionsRequestRef.current = { requestId, target };
    setPartnerOptionsNotice('');
    setPartnerOptionsStatus('loading');
    partnerOptionsAbortRef.current?.abort?.();
    const controller = new AbortController();
    partnerOptionsAbortRef.current = controller;
    try {
      const data = await requestNotebookWordingOptions(entry._id, { target, requestId }, { signal: controller.signal });
      if (partnerOptionsRequestRef.current?.requestId !== requestId) return;
      const captured = partnerOptionsRequestRef.current?.target;
      const stillCurrent = resolveEditorTarget(editor, captured, { requireSameText: true });
      if (stillCurrent.status !== 'ready' || notebookTrialKey({ target: captured }) !== notebookTrialKey({ target })) {
        setPartnerOptionsNotice('This passage changed before Partner answered. Your alternatives are still here.');
        setPartnerOptionsStatus('idle');
        return;
      }
      const options = Array.isArray(data?.options) ? data.options : [];
      if (!options.length) {
        setPartnerOptionsNotice('Partner had no distinct options for this passage.');
        setPartnerOptionsStatus('idle');
        return;
      }
      const normalize = (value) => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
      const originalKey = normalize(notebookTargetText(target));
      const existing = new Set(
        workbench.state.trials
          .filter((item) => notebookTrialKey(item) === notebookTrialKey(activeTrial))
          .map((item) => normalize(item.alternative))
      );
      const created = [];
      options.forEach((option) => {
        const wording = String(option?.wording || '').trim();
        const explanation = String(option?.explanation || '').trim();
        const key = normalize(wording);
        if (!wording || !explanation || key === originalKey || existing.has(key)) return;
        if (workbench.state.trials.length + created.length >= 40) return;
        existing.add(key);
        created.push({
          id: createId(),
          target,
          alternative: wording,
          origin: 'partner',
          partnerExplanation: explanation,
          updatedAt: new Date().toISOString()
        });
      });
      if (!created.length) {
        setPartnerOptionsNotice('Partner had nothing new to suggest.');
        setPartnerOptionsStatus('idle');
        return;
      }
      workbench.update((current) => ({ ...current, trials: [...current.trials, ...created] }));
      setActiveTrialId(created[0].id);
      setEphemeralTrial(null);
      setTrialPreview('trial');
      setPartnerOptionsStatus('idle');
    } catch (error) {
      if (controller.signal.aborted) return;
      setPartnerOptionsNotice(error?.response?.data?.error || 'Partner could not suggest options right now.');
      setPartnerOptionsStatus('idle');
    }
  };

  const rescueTighterPhrase = (phrase) => {
    if (!activeTrial || activeTrial.intent !== 'tighter') return;
    const original = notebookTargetText(activeTrial.target);
    const next = rescueReadTighterPhrase(original, activeTrial.alternative, phrase);
    changeTrial(next);
    setTrialPreview('trial');
  };

  useEffect(() => {
    if (!onRegisterPartnerTrial) return undefined;
    onRegisterPartnerTrial((alternative) => {
      const workbenchState = workbenchLatestRef.current;
      const nextTarget = heldTarget?.blockId ? heldTarget : targetFromEditor(editor);
      const wording = String(alternative || '').trim();
      if (!nextTarget?.blockId || !wording || workbenchState.state.trials.length >= 40) return false;

      const tighterOpen = workbenchView === 'trial' && (workbenchState.state.trials.find(item => item.id === activeTrialId)?.intent === 'tighter' || ephemeralTrial?.intent === 'tighter');
      if (tighterOpen) {
        const current = workbenchState.state.trials.find(item => item.id === activeTrialId) || ephemeralTrial;
        if (current?.intent === 'tighter') {
          const next = { ...current, alternative: wording, origin: 'partner', updatedAt: new Date().toISOString() };
          setEphemeralTrial(next);
          workbenchState.update(state => ({
            ...state,
            trials: [...state.trials.filter(item => item.id !== next.id), next]
          }));
          setTrialPreview('trial');
          onFocusAlternatives?.();
          return true;
        }
      }

      const trial = {
        id: createId(),
        target: nextTarget,
        alternative: wording,
        origin: 'partner',
        updatedAt: new Date().toISOString()
      };
      updateWorkbench(current => ({
        ...current,
        trials: [...current.trials, trial]
      }));
      setActiveTrialId(trial.id);
      setEphemeralTrial(null);
      setWorkbenchView('trial');
      onFocusAlternatives?.();
      setTrialPreview('original');
      if (!alternativesPortal) onOpenContext?.('material');
      return true;
    });
    return () => onRegisterPartnerTrial(null);
  }, [activeTrialId, alternativesPortal, editor, ephemeralTrial, heldTarget, onFocusAlternatives, onOpenContext, onRegisterPartnerTrial, updateWorkbench, workbench.state.trials.length, workbenchView]);

  const holdThoughtFromPiece = (pieceIndex = currentPieceIndex) => {
    holdCurrentPlace(pieceIndex);
    setWorkbenchView('material');
    onOpenContext?.('scratchpad');
  };

  const activeTrial = workbench.state.trials.find(item => item.id === activeTrialId) || ephemeralTrial;
  const activeTrialResolution = activeTrial
    ? resolveEditorTarget(editor, activeTrial.target, { requireSameText: true })
    : { status: 'missing' };
  const activeTargetResolution = resolveEditorTarget(editor, heldTarget);
  const trialBlockId = activeTrial?.target.blockId;

  useEffect(() => { if (activeContext) setTrialPreview('original'); }, [activeContext]);

  useEffect(() => {
    if (!alternativesPortal || workbenchView !== 'trial' || window.innerWidth > 760) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const found = resolveEditorTarget(editor, { blockId: trialBlockId });
      if (found.status !== 'missing') editor?.view?.nodeDOM(found.pos)?.scrollIntoView?.({ block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [alternativesPortal, workbenchView, trialBlockId, editor]);

  const changeTrial = (alternative) => {
    const next = { ...activeTrial, alternative, updatedAt: new Date().toISOString() };
    setEphemeralTrial(next);
    workbench.update(current => ({
      ...current,
      trials: [...current.trials.filter(item => item.id !== next.id), next]
    }));
  };

  const discardTrial = () => {
    workbench.update(current => ({ ...current, trials: current.trials.filter(item => item.id !== activeTrialId) }));
    setEphemeralTrial(null);
    setActiveTrialId('');
    setTrialPreview('original');
    setWorkbenchView('material');
  };

  const useTrial = async () => {
    if (!activeTrial?.alternative?.trim() || keepingTrial.current) return;
    const trigger = document.activeElement;
    const partner = activeTrial.origin === 'partner';
    if (partner) {
      keepingTrial.current = true;
      try {
        if (!(await commitDraft())) return;
      } finally { keepingTrial.current = false; }
    }
    const result = replaceEditorTargetText(editor, activeTrial.target, activeTrial.alternative);
    if (!result.applied) return;
    if (partner) partnerRevisionRef.current = true;
    workbench.update(current => ({
      ...current,
      trials: retargetTrials(current.trials, notebookTrialKey(activeTrial), activeTrial.alternative, item => (item.id === activeTrial.id ? notebookTargetText(activeTrial.target) : item.alternative))
    }));
    setWorkbenchReceipt({
      type: 'trial',
      text: 'This wording is now in the draft.',
      target: activeTrial.target,
      before: notebookTargetText(activeTrial.target),
      after: notebookTrialText(activeTrial.target, activeTrial.alternative),
      adoptedLength: activeTrial.alternative.length,
      partner
    });
    setActiveTrialId('');
    setEphemeralTrial(null);
    setTrialPreview('original');
    setWorkbenchView('material');
    scheduleSave();
    if (partner && trigger === document.activeElement) {
      focusEditorTarget(editor, { blockId: activeTrial.target.blockId, offset: (activeTrial.target.rangeStart || 0) + activeTrial.alternative.length });
    }
  };

  const reviewTrial = () => {
    if (!activeTrial || !activeTrialResolution.currentText) return;
    const next = {
      ...activeTrial,
      target: scopeNotebookTarget({ ...activeTrial.target, baseText: activeTrialResolution.currentText }, activeTrial.target.scope || 'paragraph'),
      updatedAt: new Date().toISOString()
    };
    setEphemeralTrial(next);
    workbench.update(current => ({
      ...current,
      trials: [...current.trials.filter(item => item.id !== next.id), next]
    }));
  };

  const holdThought = (value) => {
    const thoughtText = String(value || '').trim();
    if (!thoughtText) return;
    const target = heldTarget || targetFromEditor(editor) || { blockId: '', offset: 0, baseText: '' };
    workbench.update(current => ({
      ...current,
      looseThoughts: [...current.looseThoughts, { id: createId(), text: thoughtText, target, createdAt: new Date().toISOString() }]
    }));
  };

  const insertThought = (thought) => {
    const blockId = `thought-${thought.id}`;
    const result = insertAfterEditorTarget(editor, thought.target, {
      type: 'paragraph', attrs: { blockId }, content: [{ type: 'text', text: thought.text }]
    });
    if (!result.applied) {
      setWorkbenchReceipt({ type: 'error', text: 'That sentence moved. Choose another place; the thought is still safe here.' });
      return;
    }
    workbench.update(current => ({ ...current, looseThoughts: current.looseThoughts.filter(item => item.id !== thought.id) }));
    setWorkbenchReceipt({ type: 'thought', text: 'Thought moved into the draft.', thought, insertedBlockId: blockId });
    scheduleSave();
  };

  /* The next sentence is kept where the caret last was; an empty line clears it. */
  const saveNextLine = (line) => {
    const previous = workbench.state.nextTimeLine;
    const text = String(line || '').trim();
    const nowhere = { blockId: '', offset: 0, baseText: '' };
    workbench.update(current => ({
      ...current,
      nextTimeLine: text
        ? { text, target: targetFromEditor(editor) || heldTarget || nowhere, updatedAt: new Date().toISOString() }
        : { text: '', target: nowhere, updatedAt: null }
    }));
    setWorkbenchReceipt({ type: 'next-line', text: text ? 'It will be waiting at this spot next time.' : 'Next sentence cleared.', previous });
    scheduleSave();
  };

  const alternativesVisible = Boolean(workbenchView === 'trial' && activeTrial);
  const previewBlockId = workbenchView === 'trial' && trialPreview === 'trial' && activeTrialResolution.status === 'ready'
    && !comparesPartnerWording(activeTrial, activeTrialResolution.status)
    ? activeTrial?.target?.blockId || ''
    : '';
  const savedTrialMarks = useMemo(() => {
    if (!editor) return [];
    return savedMarksBesidePreview(readySavedTrialMarks(editor, workbench.state.trials), previewBlockId);
    // docTick is the editor transaction clock. The document itself is not React state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docTick, editor, previewBlockId, workbench.state.trials]);
  writeOnKeyRef.current = (event) => handleWriteOnKey(editor, event, {
    workbench, savedMarks: savedTrialMarks, createId, onReceipt: setWorkbenchReceipt, onChange: scheduleSave
  });

  const openSavedAlternatives = useCallback((trialId) => {
    const trial = workbench.state.trials.find((item) => item.id === trialId);
    if (!trial) return;
    if (resolveEditorTarget(editor, trial.target, { requireSameText: true }).status !== 'ready') return;
    setHeldTarget(trial.target);
    setActiveTrialId(trial.id);
    setEphemeralTrial(null);
    setTrialPreview('original');
    setWorkbenchView('trial');
    onFocusAlternatives?.();
  }, [editor, onFocusAlternatives, workbench.state.trials]);

  useEffect(() => {
    setSavedTrialMarkHandler(openSavedAlternatives);
    return () => setSavedTrialMarkHandler(null);
  }, [openSavedAlternatives]);

  useEffect(() => {
    const showingPreview = Boolean(previewBlockId);
    const bracketTarget = showingPreview ? null : workbenchView === 'trial' ? activeTrial?.target : activeContext === 'material' ? heldTarget : null;
    setNotebookWorkbenchDecorations(editor, {
      targetBlockId: bracketTarget?.blockId || '',
      targetRange: bracketTarget?.scope ? { rangeStart: bracketTarget.rangeStart, rangeEnd: bracketTarget.rangeEnd } : null,
      preview: showingPreview
        ? { blockId: activeTrial?.target?.blockId, text: notebookTrialText(activeTrial?.target, activeTrial?.alternative), ...(activeTrial.target.scope ? { rangeStart: activeTrial.target.rangeStart, rangeEnd: activeTrial.target.rangeStart + activeTrial.alternative.length } : {}) }
        : null,
      savedMarks: savedTrialMarks,
      dimmed: workbench.state.dimmed,
      returnTarget,
      opposite
    });
  }, [activeContext, activeTrial, editor, heldTarget, opposite, previewBlockId, returnTarget, savedTrialMarks, workbench.state.dimmed, workbenchView]);
  useEffect(() => { onAlternativesOpenChange?.(alternativesVisible); }, [alternativesVisible, onAlternativesOpenChange]);
  useEffect(() => () => onAlternativesOpenChange?.(false), [onAlternativesOpenChange]);
  useEffect(() => () => partnerOptionsAbortRef.current?.abort?.(), []);

  const closeAlternatives = () => {
    partnerOptionsAbortRef.current?.abort?.();
    setPartnerOptionsStatus('idle');
    setPartnerOptionsNotice('');
    setTrialPreview('original');
    setWorkbenchView('material');
    focusEditorTarget(editor, activeTrial?.target);
  };
  const chooseAlternative = (trial) => {
    setActiveTrialId(trial.id);
    setEphemeralTrial(null);
    setTrialPreview('trial');
  };
  const addAlternative = (wording = '') => {
    if (workbench.state.trials.length >= 40) { setWorkbenchReceipt({ type: 'error', text: 'This note holds 40 alternatives. Discard an unused one to make room.' }); return; }
    const alternative = String(wording || '').trim();
    if (!alternative) return;
    const trial = { id: createId(), target: activeTrial.target, alternative, origin: 'human', updatedAt: new Date().toISOString() };
    workbench.update(current => ({ ...current, trials: [...current.trials, trial] }));
    setActiveTrialId(trial.id);
    setEphemeralTrial(null);
    setTrialPreview('trial');
  };

  const handleRecoveryExport = () => {
    const file = privateRecoveryFile({
      entry: { ...entry, title: titleDraftRef.current },
      canonical: editor?.getJSON?.(),
      workingState: workbench.state,
      asidePieces: asidePiecesRef.current
    });
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${titleDraftRef.current || 'notebook-note'}-private-recovery.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExport = async () => {
    if (!entry?._id) return;
    setFinishError('');
    dirtyRef.current = true;
    const saved = await commitDraft();
    if (!saved) {
      setFinishError('Could not save this draft, so export did not start.');
      return;
    }
    try {
      const data = await exportNotebookMarkdown(entry._id);
      const blob = data instanceof Blob ? data : new Blob([data], { type: 'text/markdown;charset=utf-8' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${entry.title || 'notebook-entry'}.md`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (_err) {
      setFinishError('Could not export this note.');
    }
  };

  /* An earlier version comes back through the ordinary save, marked as a
     restore so the history can say so. */
  const restoreRevision = async ({ id, snapshot }) => {
    if (!editor || !(await commitDraft())) return false;
    titleDraftRef.current = snapshot.title || '';
    setTitleDraft(titleDraftRef.current);
    editor.commands.setContent(buildDocFromBlocks(snapshot.blocks || []), false);
    restoredFromRef.current = id;
    dirtyRef.current = true;
    return commitDraft();
  };

  const openHistory = async () => {
    if (await commitDraft()) setPanel('history');
  };

  const closePanel = () => {
    setPanel(null);
    more.current?.focus({ preventScroll: true });
  };

  const outlineTrigger = (
    <button type="button" data-context-trigger="outline" onClick={() => { holdCurrentPlace(); onOpenContext?.('outline'); }}>Outline</button>
  );

  if (!entry) {
    return (
      <div className="think-notebook-editor think-notebook-editor--empty">
        <p className="muted small">Select a note to start editing.</p>
      </div>
    );
  }

  return (
    <div className="think-notebook-editor" onClickCapture={followSource}
      onPointerDownCapture={event => {
        leavingPlace.current = notebookSourceLink(event.target) ? { entryId: entry._id, place: writingPlace() } : null;
      }}
      onKeyDownCapture={event => {
        if (event.key === 'Tab' && editor?.view.dom.contains(event.target)) leavingPlace.current = { entryId: entry._id, place: writingPlace() };
      }}
    >
      <div className="think-notebook-editor-header">
        <EntryBar
          kind={entryType || 'note'}
          saveState={saving || ['saving', 'dirty'].includes(saveState) || ['saving', 'dirty'].includes(workbench.saveState)
            ? 'saving'
            : saveState === 'error' || workbench.saveState === 'error' ? 'error' : 'saved'}
          savedAt={savedAt || entry.updatedAt}
          onSave={commitDraft}
          triggerRef={more}
          shortcut={compactContext && onOpenContext && outlineTrigger}
        >
          <NotebookActions
            entry={entry}
            onWording={() => (selectionNotebookTarget(editor) || (!editor?.isFocused && highlightedRef.current) ? startTrialFromSelection() : startTrial())}
            onStructure={() => setPanel('structure')}
            onHistory={openHistory}
            settlement={settlement}
            onSettle={() => settlement.settle(commitDraft)}
            onExport={handleExport}
            onDownload={handleRecoveryExport}
            onDelete={onDelete}
            readExcerpt={readExcerpt}
          >
            {!activeContext && onOpenContext && (
              <>
                <button type="button" data-context-trigger="scratchpad" onClick={() => { holdCurrentPlace(); onOpenContext('scratchpad'); }}>Scratchpad</button>
                <button type="button" data-context-trigger="material" onClick={() => openMaterial()}>Material</button>
                {!compactContext && outlineTrigger}
              </>
            )}
          </NotebookActions>
        </EntryBar>
        <div className="think-notebook-title-block">
          <h1 className="sr-only" id={titleId}>{titleDraft || entry?.title || 'Untitled notebook page'}</h1>
          <span className="think-notebook-title-kicker">Document title</span>
          {/* A textarea, because a title is a sentence and an <input> cannot
              wrap one: a long title ran off the end of the field and the rest
              of it was simply not visible. It grows to its own content and
              still behaves like a single-line field — Enter moves on to the
              body rather than putting a newline in the title. */}
          <textarea
            rows={1}
            aria-label="Note title"
            className="think-notebook-title-input"
            value={titleDraft}
            onFocus={() => setEditingBody(true)}
            onChange={(event) => {
              titleDraftRef.current = event.target.value;
              setTitleDraft(event.target.value);
              scheduleSave();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                editor?.commands.focus('start');
              }
            }}
            ref={(node) => {
              if (!node) return;
              node.style.height = 'auto';
              node.style.height = `${node.scrollHeight}px`;
            }}
            placeholder="Title"
          />
          <p className="think-notebook-title-meta">{begunLine(entry.createdAt, wordCount)}</p>
          {stageControl}
          {settlement.lines}
        </div>
        {returnContext ? <ArgumentReturn line={nextLine} context={returnContext} sourceAction={sameReturnSource && keepSource}
          onResume={() => resumeWriting(nextLine.target)} /> : null}
        {panel === 'history' ? (
          <EntryHistory kind="note" entryId={String(entry._id)} onRestore={restoreRevision} onClose={closePanel} />
        ) : null}
        {notebookSourceMeta && !sameReturnSource && (
          <div className={`think-notebook-editor-provenance think-notebook-editor-provenance--${notebookSourceMeta.kind}`}>
            <span className="think-notebook-editor-provenance__eyebrow">
              {notebookSourceMeta.eyebrow}
            </span>
            <div className="think-notebook-editor-provenance__body">
              <div>
                <a href={notebookSourceMeta.href}>
                  {notebookSourceMeta.kind === 'library'
                    ? `Return to ${notebookSourceMeta.label}`
                    : notebookSourceMeta.label}
                </a>
                {notebookSourceMeta.kind !== 'edition' ? <p>
                  {notebookSourceMeta.kind === 'library' ? (
                    'This started from a highlight. Open it any time; you won’t lose your place.'
                  ) : (
                    <>
                      {notebookSourceMeta.draftTemplateLabel
                        ? `${notebookSourceMeta.draftTemplateLabel} spun out from the concept. `
                        : ''}
                      {notebookSourceMeta.importedAt ? ` Started here on ${notebookSourceMeta.importedAt}.` : ''}
                    </>
                  )}
                </p> : null}
              </div>
              {notebookSourceMeta.kind === 'concept' ? (
                <a className={buttonClass('quiet', 'think-notebook-editor-provenance__link')} href={notebookSourceMeta.href}>
                  {notebookSourceMeta.action}
                </a>
              ) : keepSource}
            </div>
          </div>
        )}
        <SourceCorrectionReview
          preview={sourceCorrection}
          keepReason
          draftPassages={correctionPieces.length ? <ul className="source-correction-review__passages" aria-label="Draft passages beside this source">
            {correctionPieces.map(piece => <li key={piece.startIndex}><button type="button" onClick={() => {
              setEditingBody(true);
              window.requestAnimationFrame(() => focusPieceInEditor(editor, piece.pieceIndex));
            }}>{piece.label}</button></li>)}
          </ul> : null}
          onDispose={(decision) => disposeNotebookSourceCorrection(entry._id, decision)}
          onSettled={(result) => {
            if (result?.sourceCorrection) setSourceCorrection(result.sourceCorrection);
            onSourceCorrectionSettled?.(result);
          }}
        />
      </div>
      {insertMode === 'distinction' && usableDistinctions.length ? (
        <UseDistinctionHere distinctions={usableDistinctions} startOpen onUse={applyDistinction} />
      ) : null}
      {error && <p className="status-message error-message">{error}</p>}
      {workbench.error && <p className="status-message error-message">{workbench.error} <Button variant="quiet" onClick={workbench.flush}>Retry nearby material</Button></p>}
      {finishError && <p className="status-message error-message">{finishError}</p>}
      {workbenchReceipt ? (
        <p className={`notebook-workbench-receipt is-${workbenchReceipt.type}`} role="status">
          {workbenchReceipt.partner && saveState === 'saved' ? 'Wording kept.' : workbenchReceipt.text}
          {['insert', 'thought', 'trial', 'stash', 'next-line'].includes(workbenchReceipt.type) ? <Button variant="quiet" onClick={undoWorkbenchReceipt}>Undo</Button> : null}
          {workbenchReceipt.partner ? <Button variant="quiet" onClick={openHistory}>Open version history</Button> : null}
        </p>
      ) : null}
      {organizeOpen && (
        <section className="notebook-organize-panel" aria-label="Structure" onKeyDown={event => {
          if (event.key === 'Escape') { event.stopPropagation(); closePanel(); }
        }}>
          <div className="notebook-organize-inline">
            <span>Structure</span>
            <Button variant="quiet" onClick={closePanel}>Done</Button>
          </div>
          <div className="notebook-organize-row">
            <label htmlFor="notebook-type-select" className="notebook-organize-label">Type</label>
            <select
              autoFocus
              id="notebook-type-select"
              className="notebook-organize-select"
              value={entryType}
              onChange={(event) => {
                const next = event.target.value;
                setEntryType(next);
                if (next !== 'evidence') setClaimId('');
                setOrganizeError('');
                scheduleSave();
              }}
            >
              {ITEM_TYPES.map(option => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>

          <div className="notebook-organize-row">
            <span className="notebook-organize-label">Tags</span>
            <div className="notebook-organize-tags">
              {entryTags.map(tag => (
                <button
                  type="button"
                  key={`${entry?._id}-${tag}`}
                  className="notebook-tag-chip"
                  onClick={() => removeTag(tag)}
                  title="Remove tag"
                >
                  {tag} ×
                </button>
              ))}
            </div>
            <div className="notebook-tag-input-row">
              <input
                type="text"
                value={tagInput}
                onChange={(event) => setTagInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    addTag();
                  }
                }}
                placeholder="Add tag"
              />
              <Button variant="quiet" onClick={addTag}>Add tag</Button>
            </div>
          </div>

          {entryType === 'evidence' && (
            <div className="notebook-organize-row">
              <span className="notebook-organize-label">Link claim</span>
              <input
                type="text"
                value={claimQuery}
                onChange={(event) => setClaimQuery(event.target.value)}
                placeholder="Search claims"
              />
              <select
                className="notebook-organize-select"
                value={claimId}
                onChange={(event) => { setClaimId(event.target.value); scheduleSave(); }}
              >
                <option value="">Select claim</option>
                {claimOptions.map(option => (
                  <option key={option._id} value={option._id}>
                    {option.title || 'Untitled claim'}
                  </option>
                ))}
              </select>
              {claimOptionsLoading && <p className="muted small">Loading claim options…</p>}
            </div>
          )}

          {entryType === 'claim' && (
            <div className="notebook-organize-row">
              <div className="notebook-organize-inline">
                <span className="notebook-organize-label">Evidence</span>
                <Button variant="quiet" onClick={() => setClaimEvidenceOpen(prev => !prev)}>
                  {claimEvidenceOpen ? 'Hide' : 'Show'}
                </Button>
              </div>
              {entry?.type !== 'claim' && (
                <p className="muted small">Save this note as Claim to load linked evidence.</p>
              )}
              {entry?.type === 'claim' && claimEvidenceOpen && (
                <div className="notebook-organize-evidence-list">
                  {claimEvidenceLoading && <p className="muted small">Loading evidence…</p>}
                  {!claimEvidenceLoading && claimEvidenceItems.length === 0 && (
                    <p className="muted small">No evidence linked yet.</p>
                  )}
                  {!claimEvidenceLoading && claimEvidenceItems.map(item => (
                    <div key={item._id} className="notebook-organize-evidence-item">
                      <div className="notebook-organize-evidence-title">{item.title || 'Untitled note'}</div>
                      <div className="muted small">{new Date(item.updatedAt || item.createdAt).toLocaleString()}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {organizeError && <p className="status-message error-message">{organizeError}</p>}
        </section>
      )}
      {/* Clicking the note is the other way in, because that is what a reader
          reaches for. Reading it does nothing at all. */}
      <div
        className={`think-notebook-editor__body${editingBody ? ' is-editing' : ''}${agentThreadPulse ? ' is-connecting-agent' : ''}`}
        tabIndex={editingBody ? -1 : 0}
        aria-label={editingBody ? undefined : 'Writing'}
        onClick={startEditingBody}
        // A point carried over from the outline opens the page for writing, so it can land.
        onDragEnter={(event) => { if (!editingBody && event.dataTransfer?.types?.includes(OUTLINE_DRAG)) setEditingBody(true); }}
        onFocus={(event) => {
          setBodyHasFocus(true);
          if (!editingBody && event.target === event.currentTarget) startEditingBody();
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setBodyHasFocus(false);
            rememberWritingPlace();
            commitDraft();
          }
        }}
      >
      {opposite ? <HeldOpposite line={opposite} onAside={setAsideOpposite} /> : null}
      <EditorDraftShell
        editor={editor}
        surfaceRef={slashSurfaceRef}
        toolbarVariant="full"
        toolbarClassName="think-notebook-editor-formatting"
        helperCopy="Type / for commands. Use arrows to choose and Enter to apply."
        hideBlockControls
        slashCommands={slashCommands}
        contextualToolbar
        onTryWording={startTrialFromSelection}
        onAskSelection={onInvokeAgentSkill ? handleAskSelection : null}
      />
      <NotebookArrangementRail
        editor={editor}
        followSelection={bodyHasFocus}
        pieces={arrangementPieces}
        currentPieceIndex={currentPieceIndex}
        asidePieces={asidePieces}
        receipt={arrangementReceipt}
        enabled={Boolean(editor)}
        onReveal={handleArrangeReveal}
        onMove={handleArrangeMove}
        onUndo={handleArrangeUndo}
        onSetAside={handleSetAside}
        onTryWording={startTrial}
        onReadTighter={startReadTighter}
        onHoldThought={holdThoughtFromPiece}
        onRestore={handleRestoreAside}
        onDeletePiece={handleDeletePiece}
      />
      <GhostQuote ghost={ghostQuote.ghost} onQuote={ghostQuote.quote} />
      </div>
      {stage !== 'done' ? <NextSentence line={workbench.state.nextTimeLine?.text || ''} onSave={saveNextLine} /> : null}
      <AuthoredWorkOrigin importMeta={entry.importMeta} sourceBlocks={entry.blocks} />
      {alternativesPortal && alternativesVisible ? createPortal(
        <NotebookAlternativesRail
          trial={activeTrial}
          trials={workbench.state.trials.filter(item => notebookTrialKey(item) === notebookTrialKey(activeTrial))}
          preview={trialPreview}
          status={activeTrialResolution.status}
          onChoose={chooseAlternative}
          onChange={changeTrial}
          onPreview={setTrialPreview}
          onAdd={addAlternative}
          onKeep={useTrial}
          onClose={closeAlternatives}
          onDiscard={discardTrial}
          onReview={reviewTrial}
          onRescue={rescueTighterPhrase}
          partnerOptionsStatus={partnerOptionsStatus}
          partnerOptionsNotice={partnerOptionsNotice}
          onRequestPartnerOptions={requestPartnerOptions}
          onAsk={() => {
            const words = notebookTargetText(activeTrial.target);
            const tighter = activeTrial.intent === 'tighter';
            onInvokeAgentSkill?.({
              id: `notebook-${tighter ? 'tighter' : 'wording'}-${entry._id}-${Date.now()}`,
              mode: 'draft',
              contextType: agentContextType,
              contextId: agentContextId || entry._id,
              contextTitle: agentContextTitle || titleDraft,
              prompt: tighter
                ? `Propose one tighter read of this paragraph. Remove only phrasing I could cut without changing meaning. Return the full revised paragraph only — no commentary:\n\n${words}`
                : `Help me try another way to say this, preserving my meaning and voice: ${words}`
            });
            onOpenContext?.('partner');
          }}
        />, alternativesPortal
      ) : null}
      {contextPortal && activeContext === 'outline' ? createPortal(
        <NotebookOutline
          key={entry._id}
          points={workbench.state.outline}
          written={blockIdsInDraft}
          createId={createId}
          onChange={changeOutline}
          onWriteOut={writeOutlineOut}
          onGoTo={goToPoint}
        />,
        contextPortal
      ) : contextPortal ? createPortal(
        <NotebookWorkbenchPanel
          key={entry._id}
          onOpenTrial={(trial) => { onFocusAlternatives?.(); setHeldTarget(trial.target); setActiveTrialId(trial.id); setEphemeralTrial(null); setTrialPreview('original'); setWorkbenchView('trial'); }}
          mode={alternativesPortal ? activeContext : workbenchView}
          splitDrawer={Boolean(alternativesPortal)}
          workingState={workbench.state}
          targetStatus={activeTargetResolution.status}
          citationTargets={(item) => citationTargetsForMaterial(editor?.getJSON?.(), item)}
          asidePieces={asidePieces}
          activeTrial={activeTrial}
          trialStatus={activeTrialResolution.status}
          thoughtTarget={heldTarget}
          onChooseSource={(mode) => {
            holdCurrentPlace();
            setStageSelection(true);
            setInsertMode(mode);
          }}
          onInsertMaterial={insertMaterial}
          onRemoveMaterial={removeMaterial}
          onGoToMaterial={(blockId) => focusEditorTarget(editor, { blockId })}
          onJot={holdThought}
          onInsertThought={insertThought}
          onGoToThought={(item) => focusEditorTarget(editor, item.target)}
          onDiscardThought={(id) => workbench.update(current => ({ ...current, looseThoughts: current.looseThoughts.filter(item => item.id !== id) }))}
          onRestoreAside={handleRestoreAside}
          onChangeTrial={changeTrial}
          onPreviewTrial={setTrialPreview}
          onKeepOriginal={() => { setTrialPreview('original'); setWorkbenchView('material'); }}
          onUseTrial={useTrial}
          onReviewTrial={reviewTrial}
          onDiscardTrial={discardTrial}
        />,
        contextPortal
      ) : null}
      <InsertHighlightModal
        open={insertMode === 'highlight'}
        highlights={highlights}
        loading={highlightsLoading}
        error={highlightsError}
        onClose={() => {
          referenceTriggerRef.current = null;
          setStageSelection(false);
          setInsertMode('');
        }}
        onSelect={(highlight) => {
          if (stageSelection) {
            stageMaterial({
              kind: 'highlight',
              title: highlight.articleTitle || 'Saved passage',
              text: highlight.text || '',
              sourceId: String(highlight._id || ''),
              highlightId: String(highlight._id || ''),
              articleId: String(highlight.articleId || ''),
              sourcePath: highlight.articleId
                ? buildCanonicalHighlightPath({ articleId: highlight.articleId, highlightId: highlight._id })
                : ''
            });
          } else handleInsertHighlight(highlight);
          setStageSelection(false);
          setInsertMode('');
        }}
      />
      <InsertReferenceModal
        open={insertMode === 'article'}
        title="Insert Article"
        subtitle="Search by title."
        items={articles}
        getLabel={(item) => item.title || 'Untitled article'}
        getMeta={(item) => item.source || ''}
        placeholder="Search articles..."
        onClose={() => {
          referenceTriggerRef.current = null;
          setStageSelection(false);
          setInsertMode('');
        }}
        onSelect={(item) => {
          if (stageSelection) {
            stageMaterial({
              kind: 'article',
              title: item.title || 'Untitled article',
              text: '',
              sourceId: String(item._id || ''),
              articleId: String(item._id || ''),
              sourcePath: item._id ? buildCanonicalArticlePath(item._id) : ''
            });
          } else handleInsertArticle(item);
          setStageSelection(false);
          setInsertMode('');
        }}
      />
      <InsertReferenceModal
        open={insertMode === 'concept'}
        title="Link Concept or Wiki"
        subtitle={wikiPagesLoading ? 'Opening your living wikis…' : 'Search your concepts and pages.'}
        items={conceptAndWikiTargets}
        getLabel={(item) => item.referenceKind === 'wiki' ? item.title || 'Untitled wiki' : item.name || 'Concept'}
        getMeta={(item) => item.referenceKind === 'wiki' ? `Wiki · ${item.pageType || 'general'}` : `Concept · ${item.description || 'working idea'}`}
        placeholder="Search concepts and wikis..."
        onClose={() => {
          referenceTriggerRef.current = null;
          setInsertMode('');
        }}
        onSelect={(item) => {
          if (item.referenceKind === 'wiki') handleInsertWiki(item);
          else handleInsertConcept(item);
          setInsertMode('');
        }}
      />
      <InsertReferenceModal
        open={insertMode === 'question'}
        title="Insert Question"
        subtitle="Search open questions."
        items={questions}
        getLabel={(item) => item.text || 'Question'}
        getMeta={(item) => item.linkedTagName || item.conceptName || ''}
        placeholder="Search questions..."
        onClose={() => setInsertMode('')}
        onSelect={(item) => {
          handleInsertQuestion(item);
          setInsertMode('');
        }}
      />
    </div>
  );
};

export default NotebookEditor;
