import React, { useCallback, useMemo } from 'react';
import { useFirstContent } from '../../navigation/firstContent';
import ArticleReader from '../ArticleReader';
import LibraryArticleList from './LibraryArticleList';
import LibraryHighlights from './LibraryHighlights';
import LibraryPiles from './LibraryPiles';
import LibrarySourceList from './LibrarySourceList';
import LibrarySourceTrace from './LibrarySourceTrace';
import { articlesById, isImboxSource, mergeArticles } from '../../pages/placementModel';
import { formatReviewTriageFrame } from '../wiki/reviewTriageModel';
import '../../styles/library-source-memory.css';

const LibraryMain = ({
  selectedArticleId,
  selectedArticle,
  initialPlace,
  articleHighlights,
  focusedHighlightId = '',
  articleGraphConnections,
  articleLoading,
  articleError,
  articleErrorKind = '',
  articles,
  articlesLoading,
  articlesError,
  scope,
  selectedFolderName,
  onSelectArticle,
  onRetryArticle = null,
  onOpenSource = null,
  onMoveArticle,
  onHighlightOptimistic,
  onHighlightReplace,
  onHighlightRemove,
  onOpenConcept,
  onOpenQuestion,
  onQuotePassage,
  onDraftPassage,
  onToggleEvergreen,
  onTogglePlacement,
  onOpenedSentence = null,
  folderOptions,
  articleOptions,
  articleQuery,
  suppressedVisible = false,
  externalQuery,
  highlightView,
  onArticleQueryChange,
  onQueryChange,
  allArticles = [],
  corpusTotal,
  rawCorpusTotal,
  suppressedCount = 0,
  latestReceipt = null,
  sourceView = 'recent',
  selectedSourceKey = '',
  sourceDetail = null,
  sourceDetailLoading = false,
  sourceDetailError = '',
  relevanceState = null,
  pileArticles = [],
  ledger = [],
  reviewBacklogCount,
  reviewBacklogHref = ''
}) => {
  useFirstContent(selectedArticleId
    ? selectedArticle?._id === selectedArticleId || articleError
    : !articlesLoading);
  const relevance = relevanceState || {
    loading: true,
    loadingMore: false,
    error: '',
    paginationError: '',
    coverage: null,
    counts: {},
    sources: [],
    nextCursor: null,
    hasMore: false,
    filteredOutCount: 0,
    loadMore: null
  };
  const isMixedBrowse = scope === 'all';
  const knownArticles = useMemo(
    () => mergeArticles(allArticles, pileArticles, selectedArticle ? [selectedArticle] : []),
    [allArticles, pileArticles, selectedArticle]
  );
  const knownById = useMemo(() => articlesById(knownArticles), [knownArticles]);
  /* N and P in the reader turn through the list the piece was opened from:
     the nightstand, a folder, a search. A piece opened from elsewhere has no
     neighbours, and the keys rest. */
  const turn = (step) => {
    const at = (articles || []).findIndex((article) => article._id === selectedArticleId);
    const id = at < 0 ? '' : articles[at + step]?._id;
    return id ? () => onSelectArticle(id) : undefined;
  };
  const searching = Boolean(String(articleQuery || '').trim());
  const imboxSources = useMemo(() => {
    const sources = Array.isArray(relevance.sources) ? relevance.sources : [];
    if (searching) return sources;
    return sources.filter((row) => isImboxSource(row.source || row, knownById));
  }, [knownById, relevance.sources, searching]);
  const handlePileDone = useCallback((articleId) => {
    onTogglePlacement?.(articleId, 'stream');
  }, [onTogglePlacement]);
  const piles = (
    <LibraryPiles
      articles={knownArticles}
      ledger={ledger}
      onSelect={onSelectArticle}
      onDone={handlePileDone}
      /* The piles' switches, keys, and drops all read this one verb. Without
         it they are a display of where things sit; with it they are where
         things are put. */
      onPlace={onTogglePlacement}
    />
  );
  const handleOpenSource = useCallback((source) => {
    if (onOpenSource) {
      onOpenSource(source);
      return;
    }
    if (source?.type === 'note') return;
    if (source?.type === 'highlight' && source.parentId) {
      onSelectArticle?.(source.parentId);
      return;
    }
    onSelectArticle?.(source?.id);
  }, [onOpenSource, onSelectArticle]);
  const viewLabel = sourceView === 'active'
    ? 'In use'
    : sourceView === 'needs_review'
      ? 'Changes to check'
      : sourceView === 'unconnected'
        ? 'Unconnected'
        : 'Recently added';
  const surfacedReviewCount = Math.min(3, imboxSources.length);
  const rawMixedReviewTotal = relevance.counts?.needs_review?.value;
  const mixedReviewTotal = rawMixedReviewTotal == null ? NaN : Number(rawMixedReviewTotal);
  const reviewTotal = Number.isFinite(reviewBacklogCount)
    ? reviewBacklogCount
    : mixedReviewTotal;
  const viewSubtitle = sourceView === 'active'
    ? 'Articles you’ve quoted in notes or pages.'
    : sourceView === 'needs_review'
      ? formatReviewTriageFrame({
        promotedCount: surfacedReviewCount,
        minorCount: Number.isFinite(reviewTotal)
          ? Math.max(0, reviewTotal - surfacedReviewCount)
          : 0
      })
      : sourceView === 'unconnected'
        ? 'Articles you haven’t used in a note or page yet.'
        : 'Newest first.';
  const relevancePending = isMixedBrowse && relevance.loading;
  const relevanceFailed = Boolean(
    isMixedBrowse
    && relevance.error
    && relevance.sources.length === 0
  );
  const sourceViewEmptyLabel = sourceView === 'active'
    ? 'Nothing here is in a note or page yet.'
    : sourceView === 'needs_review'
      ? 'Nothing to check.'
      : sourceView === 'unconnected'
        ? 'Every article is in use.'
        : 'No sources saved yet.';

  if (scope === 'highlights') {
    return (
      <div className="library-main-highlights">
        <LibraryHighlights
          folderOptions={folderOptions}
          articleOptions={articleOptions}
          externalQuery={externalQuery}
          view={highlightView}
          onQueryChange={onQueryChange}
        />
      </div>
    );
  }

  if (selectedArticleId) {
    const hasReadableArticle = Boolean(selectedArticle);
    const isInitialLoad = articleLoading && !hasReadableArticle;
    const isUnavailable = !articleLoading && !hasReadableArticle && Boolean(articleError);
    const unavailableTitle = articleErrorKind === 'missing'
      ? 'This article isn’t in your Library any more.'
      : articleErrorKind === 'unavailable'
        ? 'This belongs to another account.'
        : 'Couldn’t load.';
    const unavailableCopy = articleErrorKind === 'missing'
      ? 'It may have been deleted since this link was made.'
      : articleErrorKind === 'unavailable'
        ? 'The link is valid, but this account cannot read it.'
        : 'Couldn’t connect. Your place is kept. Try again.';

    return (
      <div className={`section-stack library-main-reading ${articleLoading ? 'is-loading' : ''} ${articleError ? 'has-error' : ''}`.trim()}>
        {hasReadableArticle && articleError && (
          <div className="library-reader-refresh" role="status">
            <span>Could not refresh. Your reading copy is still here.</span>
            {onRetryArticle ? <button type="button" onClick={onRetryArticle}>Try again</button> : null}
          </div>
        )}
        {isInitialLoad && (
          <div className="think-concept-loading" aria-hidden="true">
            <div className="skeleton skeleton-title" style={{ width: '58%', height: 22 }} />
            <div className="skeleton skeleton-text" style={{ width: '28%' }} />
            <div className="skeleton skeleton-text" style={{ width: '100%', height: 14 }} />
            <div className="skeleton skeleton-text" style={{ width: '96%', height: 14 }} />
            <div className="skeleton skeleton-text" style={{ width: '92%', height: 14 }} />
            <div className="skeleton skeleton-text" style={{ width: '89%', height: 14 }} />
            <div className="skeleton skeleton-text" style={{ width: '98%', height: 14 }} />
          </div>
        )}
        {isUnavailable && (
          <section className="library-reader-state" aria-labelledby="library-reader-state-title">
            <span className="library-reader-state__eyebrow">Source unavailable</span>
            <h1 id="library-reader-state-title">{unavailableTitle}</h1>
            <p>{unavailableCopy}</p>
            <div className="library-reader-state__actions">
              {onRetryArticle ? <button type="button" onClick={onRetryArticle}>Try again</button> : null}
              <button type="button" onClick={() => onSelectArticle?.('')}>Back to Library</button>
            </div>
          </section>
        )}
        {hasReadableArticle && (
          <ArticleReader
            article={selectedArticle}
            initialPlace={initialPlace}
            marksPending={articleLoading}
            highlights={articleHighlights}
            focusedHighlightId={focusedHighlightId}
            graphConnections={articleGraphConnections}
            onMove={() => selectedArticle && onMoveArticle(selectedArticle)}
            onHighlightOptimistic={onHighlightOptimistic}
            onHighlightReplace={onHighlightReplace}
            onHighlightRemove={onHighlightRemove}
            onToggleEvergreen={onToggleEvergreen}
            onTogglePlacement={onTogglePlacement}
            onOpenedSentence={onOpenedSentence}
            onSelectPassage={onQuotePassage ? highlightId => onSelectArticle(selectedArticleId, { highlightId }) : null}
            onQuotePassage={onQuotePassage}
            onDraftPassage={onDraftPassage}
            onNext={turn(1)}
            onPrevious={turn(-1)}
            sourceTrace={(
              <LibrarySourceTrace
                source={sourceDetail}
                loading={sourceDetailLoading}
                error={sourceDetailError}
              />
            )}
          />
        )}
      </div>
    );
  }

  if (isMixedBrowse) {
    return (
      <div
        className="library-main-browse library-composition"
        data-testid="library-composition"
        data-composition-layout="list"
      >
        <div className="library-composition__list">
          {!relevanceFailed ? (
            <LibrarySourceList
              sources={imboxSources}
              loading={relevancePending}
              loadingMore={relevance.loadingMore}
              error={articlesError}
              emptyLabel={articleQuery
                ? `No sources match "${articleQuery}".`
                : sourceViewEmptyLabel}
              query={articleQuery}
              onQueryChange={null}
              onOpenSource={handleOpenSource}
              onMoveArticle={onMoveArticle}
              onPlace={onTogglePlacement}
              articles={allArticles}
              scope={scope}
              suppressedVisible={suppressedVisible}
              corpusTotal={Number.isFinite(Number(relevance.counts?.recent?.value))
                ? Number(relevance.counts.recent.value)
                : corpusTotal}
              rawCorpusTotal={Number.isFinite(Number(relevance.counts?.recent?.value))
                ? Number(relevance.counts.recent.value)
                : rawCorpusTotal}
              suppressedCount={relevance.filteredOutCount || 0}
              latestReceipt={latestReceipt}
              coverage={relevance.coverage}
              counts={relevance.counts}
              sourceView={sourceView}
              reviewBacklogCount={reviewBacklogCount}
              reviewBacklogHref={reviewBacklogHref}
              paginationError={relevance.paginationError}
              filteredOutCount={relevance.filteredOutCount || 0}
              hasMore={relevance.hasMore}
              onLoadMore={relevance.loadMore}
              title={viewLabel}
              subtitle={viewSubtitle}
              selectedSourceKey={selectedSourceKey}
              variant="room"
            />
          ) : (
            <LibraryArticleList
              articles={articles}
              loading={articlesLoading}
              error={articlesError}
              scope={scope}
              emptyLabel={articleQuery
                ? `No articles match "${articleQuery}".`
                : 'No articles saved yet.'}
              query={articleQuery}
              onQueryChange={onArticleQueryChange}
              onSelectArticle={onSelectArticle}
              onMoveArticle={onMoveArticle}
              suppressedVisible={suppressedVisible}
              corpusTotal={corpusTotal}
              rawCorpusTotal={rawCorpusTotal}
              suppressedCount={suppressedCount}
              latestReceipt={latestReceipt}
              title="Articles · offline fallback"
              subtitle="Couldn’t load everything. Your articles are all here."
            />
          )}
        </div>
        {piles}
      </div>
    );
  }

  return (
    <div className="library-main-browse">
      <LibraryArticleList
        articles={articles}
        loading={articlesLoading}
        error={articlesError}
        scope={scope}
        emptyLabel={scope === 'unfiled'
          ? 'No unfiled articles right now.'
          : scope === 'folder'
            ? `No articles in ${selectedFolderName || 'this folder'} yet.`
            : articleQuery
              ? `No articles match "${articleQuery}".`
              : 'No articles saved yet.'}
        query={articleQuery}
        onQueryChange={onArticleQueryChange}
        onSelectArticle={onSelectArticle}
        onMoveArticle={onMoveArticle}
        suppressedVisible={suppressedVisible}
        corpusTotal={corpusTotal}
        rawCorpusTotal={rawCorpusTotal}
        suppressedCount={suppressedCount}
        latestReceipt={latestReceipt}
        title="Articles"
        subtitle="Everything you’ve saved."
      />
      {piles}
    </div>
  );
};

export default React.memo(LibraryMain);
