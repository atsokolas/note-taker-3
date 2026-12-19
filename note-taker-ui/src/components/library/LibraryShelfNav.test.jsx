import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import {
  clearSentenceHandoff,
  handOffSentence
} from '../../motion/columnMotion';
import LibraryShelfNav from './LibraryShelfNav';

const FOLDERS = ['Investing', 'Macro', 'Biology'].map((name, index) => ({ _id: `f${index}`, name }));

const setViewport = (narrow) => {
  window.matchMedia = () => ({
    matches: narrow,
    addEventListener() {},
    removeEventListener() {}
  });
};

const renderNav = (props = {}) => render(
  <LibraryShelfNav
    folders={FOLDERS}
    scope="all"
    unfiledCount={6}
    onReviewFiling={() => {}}
    {...props}
  />
);

describe('LibraryShelfNav', () => {
  const realMatchMedia = window.matchMedia;
  afterEach(() => { window.matchMedia = realMatchMedia; });

  describe('on the desktop rail', () => {
    beforeEach(() => setViewport(false));

    it('is one faint list: the ways of moving, the shelves, and the filing', () => {
      renderNav();
      expect(screen.getByRole('button', { name: 'All sources' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Unfiled 6' })).toBeInTheDocument();
      expect(screen.queryByRole('searchbox', { name: 'Search library' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Investing' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Review filing' })).toBeInTheDocument();
      // Nothing is folded away where the reading was never displaced.
      expect(screen.queryByRole('button', { name: /shelves$/ })).not.toBeInTheDocument();
    });

    it('links to both Reading sections under Reading from another shelf', () => {
      renderNav({ scope: 'kept' });
      const reading = screen.getByRole('button', { name: 'Reading' }).closest('li');
      const links = within(reading).getAllByRole('link');
      expect(links.map(link => [link.textContent, link.getAttribute('href')])).toEqual([
        ['Up next', '/library#up-next'], ['Inbox', '/library#inbox']
      ]);
      expect(screen.getByRole('button', { name: 'Kept' })).toHaveAttribute('aria-current', 'true');
    });

    it('marks just the selected link when returning to a Reading section', () => {
      const router = require('react-router-dom');
      const location = jest.spyOn(router, 'useLocation').mockReturnValue({ hash: '#inbox' });
      try {
        renderNav({ scope: 'reading' });
        expect(screen.getByRole('link', { name: 'Inbox' })).toHaveAttribute('aria-current', 'location');
        expect(screen.getByRole('link', { name: 'Up next' })).not.toHaveAttribute('aria-current');
        expect(screen.getByRole('button', { name: 'Reading' })).not.toHaveAttribute('aria-current');
      } finally {
        location.mockRestore();
      }
    });

    it('keeps every existing shelf in the cabinet, even for a large library', () => {
      const manyFolders = Array.from({ length: 32 }, (_, index) => ({
        _id: `folder-${index}`,
        name: `Shelf ${String(index + 1).padStart(2, '0')}`
      }));
      renderNav({ folders: manyFolders });

      expect(screen.getAllByRole('button', { name: /^Shelf / })).toHaveLength(32);
      expect(screen.getByRole('button', { name: 'Shelf 32' })).toBeInTheDocument();
    });

    /* Still the calm door, in its new place. Needs Review is a queue the
       product keeps rather than a drawer the reader filled, so it leaves the
       cabinet and becomes one mono line under it — filed among their own
       folders it read as one of theirs. The backlog still never shouts. */
    it('makes Needs Review the calm door to triage instead of shouting the backlog', () => {
      const onSelectFolder = jest.fn();
      renderNav({
        folders: [{ _id: 'review', name: 'Needs Review' }],
        folderCounts: { review: 149 },
        sourceView: 'needs_review',
        onSelectFolder
      });

      const review = screen.getByRole('button', { name: 'Needs Review' });
      expect(review).toHaveAttribute('aria-current', 'true');
      expect(review.closest('.library-shelf__procedural')).not.toBeNull();
      expect(review.closest('.library-shelf__folders')).toBeNull();
      expect(screen.queryByText('149')).not.toBeInTheDocument();
      fireEvent.click(review);
      expect(onSelectFolder).toHaveBeenCalledWith('review');
    });

    it('states whether the cabinet is still loading or failed to load', () => {
      const { rerender } = renderNav({ folders: [], foldersLoading: true });
      expect(screen.getByRole('status')).toHaveTextContent('Loading shelves');

      rerender(
        <LibraryShelfNav
          folders={[]}
          foldersError="Failed to load folders."
          scope="all"
          unfiledCount={6}
          onReviewFiling={() => {}}
        />
      );
      expect(screen.getByRole('alert')).toHaveTextContent('Failed to load folders.');
      expect(screen.queryByText('No shelves yet.')).not.toBeInTheDocument();
    });
  });

  describe('on a phone', () => {
    beforeEach(() => setViewport(true));

    it('puts all shelves behind a disclosure named for the active shelf', () => {
      const { container } = renderNav();
      const summary = container.querySelector('summary');
      expect(summary).toHaveTextContent('All sources');
      expect(summary.parentElement.open).toBe(false);
      fireEvent.click(summary);
      expect(summary.parentElement.open).toBe(true);
      expect(screen.getByRole('button', { name: 'Passages' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Investing' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Review filing' })).toBeInTheDocument();
      fireEvent.click(summary);
      expect(summary.parentElement.open).toBe(false);
    });

    it('closes the phone menu after choosing a Reading section', () => {
      const { container } = renderNav({ scope: 'folder', folderId: 'f1' });
      const summary = container.querySelector('summary');
      fireEvent.click(summary);
      fireEvent.click(screen.getByRole('link', { name: 'Inbox' }));
      expect(summary.parentElement.open).toBe(false);
    });

    it('names the active folder while the shelf is closed', () => {
      const { container } = renderNav({ scope: 'folder', folderId: 'f1' });
      const summary = container.querySelector('summary');
      expect(summary).toHaveTextContent('Macro');
      expect(summary.parentElement.open).toBe(false);
      fireEvent.click(summary);
      expect(screen.getByRole('button', { name: 'Macro' })).toHaveAttribute('aria-current', 'true');
    });

    it('says nothing about a cabinet that has no shelves in it', () => {
      renderNav({ folders: [] });
      expect(screen.queryByRole('button', { name: /shelves$/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Shelves' })).not.toBeInTheDocument();
      expect(screen.queryByText('No shelves yet.')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Review filing' })).toBeInTheDocument();
    });

    it('offers no filing to review when nothing is unfiled', () => {
      renderNav({ folders: [], unfiledCount: 0 });
      expect(screen.queryByRole('button', { name: 'Review filing' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Ask about/ })).not.toBeInTheDocument();
    });

    it('keeps placement and Kept directly available at every width', () => {
      renderNav({});
      expect(screen.getByRole('button', { name: /^Reading/ })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Nightstand|On the desk/ })).toBeNull();
      expect(screen.getByRole('button', { name: /^Kept$/ })).toBeInTheDocument();
    });
  });

  /* Later, Set aside and Kept used to stand in the cabinet among the folders
     as well as in the strip at the head of the room, so every one of them was
     named twice on the same screen. They are not folders — they are where a
     source stands — and the strip is where they live. */
  describe('the three places', () => {
    beforeEach(() => setViewport(false));

    it('offers collection scopes only once', () => {
      renderNav({});
      const labels = [...document.querySelectorAll('.library-shelf__scopes button')].map(b => b.textContent);
      expect(labels).toEqual(['Reading', 'All sources', 'Kept', 'For now', 'Underneath', 'Read by agents', 'Unfiled6', 'Passages']);
    });

    it('leaves the cabinet to the shelves and the ways of narrowing', () => {
      renderNav({});
      expect(screen.getByRole('button', { name: 'All sources' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Unfiled 6' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Passages' })).toBeInTheDocument();
    });

    it('keeps counts silent until the Library has actually answered', () => {
      renderNav({ count: undefined, unfiledCount: undefined });

      expect(screen.getByRole('button', { name: 'All sources' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Unfiled' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /All sources 0/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Unfiled 0/ })).not.toBeInTheDocument();
    });
  });

  describe('screened topics', () => {
    beforeEach(() => setViewport(false));

    it('prints the folder name in living ink under All sources, never the word Feed', () => {
      const onSelectFolder = jest.fn();
      renderNav({
        feedTopics: [{ id: 'news', name: 'Newsletters' }],
        onSelectFolder
      });
      const labels = [...document.querySelectorAll('.library-shelf__scopes button')].map(b => b.textContent);
      expect(labels.slice(0,2)).toEqual(['Reading', 'All sources']);
      expect(labels).toContain('Newsletters');
      expect(screen.queryByText(/^Feed/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Newsletters' }));
      expect(onSelectFolder).toHaveBeenCalledWith('news');
    });

    it('is silent when nothing is screened', () => {
      renderNav({ feedTopics: [] });
      expect(screen.queryByRole('button', { name: 'Newsletters' })).not.toBeInTheDocument();
      expect(screen.queryByText(/Feed \(0\)/)).not.toBeInTheDocument();
    });

    it('flies the screened name onto the rail', () => {
      const origin = {
        getBoundingClientRect: () => ({ top: 20, left: 40, width: 120, height: 20 })
      };
      jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
        top: 80, left: 12, width: 160, height: 22, right: 172, bottom: 102
      });
      HTMLElement.prototype.animate = jest.fn(() => ({ finished: Promise.resolve() }));
      handOffSentence('Newsletters', origin);
      renderNav({ feedTopics: [{ id: 'news', name: 'Newsletters' }] });
      const label = screen.getByRole('button', { name: 'Newsletters' }).querySelector('span');
      expect(label.animate).toHaveBeenCalledTimes(1);
      clearSentenceHandoff();
      delete HTMLElement.prototype.animate;
      jest.restoreAllMocks();
    });
  });
});

describe('screened topics on a narrow viewport', () => {
  const realMatchMedia = window.matchMedia;
  afterEach(() => { window.matchMedia = realMatchMedia; });

  const TOPICS = [
    { id: 't1', name: 'Costco' },
    { id: 't2', name: 'Macro' }
  ];

  it('carries screened topics in the mobile shelf picker', () => {
    setViewport(true);
    const { container } = renderNav({ feedTopics: TOPICS });
    fireEvent.click(container.querySelector('summary'));

    expect(screen.getByRole('button', { name: /Costco/ })).toBeInTheDocument();
    expect(within(container.querySelector('.library-shelf__scopes')).getByRole('button', { name: 'Macro' })).toBeInTheDocument();
  });

  it('keeps carrying them on a wide viewport, where they always worked', () => {
    setViewport(false);
    renderNav({ feedTopics: TOPICS });

    expect(screen.getByRole('button', { name: /Costco/ })).toBeInTheDocument();
  });

  it('adds nothing to the strip when no folder is screened', () => {
    setViewport(true);
    renderNav({ feedTopics: [] });

    expect(screen.queryByRole('button', { name: /Costco/ })).toBeNull();
  });

  it('ignores a topic with nothing to name it, rather than printing a blank door', () => {
    setViewport(true);
    renderNav({ feedTopics: [{ id: 't1', name: '' }, { id: '', name: 'Nameless' }] });

    expect(screen.queryByRole('button', { name: /Nameless/ })).toBeNull();
  });
});

/* The cabinet is a tree. */
describe('the cabinet', () => {
  const nested = [
    { _id: 'investing', name: 'Investing' },
    { _id: 'costco', name: 'Costco', parentFolderId: 'investing', asFeed: true },
    { _id: 'macro', name: 'Macro' }
  ];

  it('hangs a folder inside the drawer it belongs to', () => {
    renderNav({ folders: nested, folderCounts: { costco: 5, macro: 2 } });
    const costco = screen.getByRole('button', { name: /Costco/ }).closest('li');
    expect(costco).toHaveStyle('--depth: 1');
  });

  const branchNamed = (name) => [...document.querySelectorAll('.library-shelf__branch')]
    .find(row => row.querySelector('.room-shelf__item')?.textContent.includes(name));

  it('rolls counts up the tree', () => {
    renderNav({ folders: nested, folderCounts: { investing: 2, costco: 5 } });
    // Investing holds two of its own and five in Costco.
    expect(branchNamed('Investing')).toHaveTextContent('7');
  });

  it('does not glow a parent because a child is screened', () => {
    renderNav({ folders: nested, folderCounts: {} });
    expect(branchNamed('Costco')).toHaveClass('is-living');
    expect(branchNamed('Investing')).not.toHaveClass('is-living');
  });

  it('folds a drawer away and brings it back', () => {
    renderNav({ folders: nested, folderCounts: {} });
    expect(screen.getByRole('button', { name: /Costco/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Fold Investing' }));
    expect(screen.queryByRole('button', { name: /Costco/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Unfold Investing' }));
    expect(screen.getByRole('button', { name: /Costco/ })).toBeInTheDocument();
  });

  it('opens showing everything it holds, rather than making you hunt', () => {
    renderNav({ folders: nested, folderCounts: {} });
    expect(screen.getByRole('button', { name: /Costco/ })).toBeInTheDocument();
  });

  it('offers a disclosure only where there is something to disclose', () => {
    renderNav({ folders: nested, folderCounts: {} });
    expect(screen.queryByRole('button', { name: /Fold Macro/ })).toBeNull();
  });
});

/* Drawers move by dragging one onto another. */
describe('moving drawers in the cabinet', () => {
  const nested = [
    { _id: 'investing', name: 'Investing' },
    { _id: 'costco', name: 'Costco', parentFolderId: 'investing' },
    { _id: 'macro', name: 'Macro' }
  ];

  beforeEach(() => setViewport(false));
  afterEach(() => { window.matchMedia = undefined; });

  /* The disclosure wears its own button role, so role queries see two
     buttons per openable drawer. Read the row, the way the cabinet tests do. */
  const branchOf = (name) => [...document.querySelectorAll('.library-shelf__branch')]
    .find(row => row.querySelector('.room-shelf__item')?.textContent.includes(name));

  it('nests a drawer dropped onto another drawer, and inks the landing', () => {
    const onMoveFolder = jest.fn();
    renderNav({ folders: nested, onMoveFolder });
    fireEvent.dragStart(branchOf('Macro'));
    fireEvent.dragOver(branchOf('Investing'));
    expect(branchOf('Investing').classList.contains('is-drop-target')).toBe(true);
    fireEvent.drop(branchOf('Investing'));
    expect(onMoveFolder).toHaveBeenCalledWith('macro', 'investing');
  });

  it('refuses a drawer dropped inside one of its own drawers, without asking the server', () => {
    const onMoveFolder = jest.fn();
    renderNav({ folders: nested, onMoveFolder });
    fireEvent.dragStart(branchOf('Investing'));
    fireEvent.dragOver(branchOf('Costco'));
    expect(branchOf('Costco').classList.contains('is-drop-target')).toBe(false);
    fireEvent.drop(branchOf('Costco'));
    expect(onMoveFolder).not.toHaveBeenCalled();
  });

  it('returns a drawer to the top when dropped on the cabinet itself', () => {
    const onMoveFolder = jest.fn();
    const { container } = renderNav({ folders: nested, onMoveFolder });
    fireEvent.dragStart(branchOf('Costco'));
    const list = container.querySelector('.library-shelf__folders');
    fireEvent.dragOver(list);
    fireEvent.drop(list);
    expect(onMoveFolder).toHaveBeenCalledWith('costco', null);
  });

  it('rows only navigate when nothing can move them', () => {
    renderNav({ folders: nested });
    expect(branchOf('Macro').getAttribute('draggable')).toBe('false');
  });
});

/* Drawers move from the keyboard the way outlines do. */
describe('moving drawers without a pointer', () => {
  /* Named to stay in visible order: the cabinet sorts drawers by name. */
  const flat = [
    { _id: 'f0', name: 'Alpha shelf' },
    { _id: 'f1', name: 'Beta shelf' },
    { _id: 'f2', name: 'Gamma shelf' }
  ];
  const deep = [
    { _id: 'a', name: 'Aye' },
    { _id: 'b', name: 'Bee', parentFolderId: 'a' },
    { _id: 'c', name: 'Cee', parentFolderId: 'b' }
  ];

  beforeEach(() => setViewport(false));
  afterEach(() => { window.matchMedia = undefined; });

  const branchOf = (name) => [...document.querySelectorAll('.library-shelf__branch')]
    .find(row => row.querySelector('.room-shelf__item')?.textContent.includes(name));
  const press = (name, key, init = {}) => {
    const button = branchOf(name).querySelector('.room-shelf__item');
    return fireEvent.keyDown(button, { key, altKey: true, ...init });
  };

  it('nests under the drawer above, and holds history navigation', () => {
    const onMoveFolder = jest.fn();
    renderNav({ folders: flat, onMoveFolder });
    /* Alt+Right is history-forward: handled means the browser stays put. */
    expect(press('Beta shelf', 'ArrowRight')).toBe(false);
    expect(onMoveFolder).toHaveBeenCalledWith('f1', 'f0');
  });

  it('the first row has nothing above it, so Alt+Right is silence', () => {
    const onMoveFolder = jest.fn();
    renderNav({ folders: flat, onMoveFolder });
    press('Alpha shelf', 'ArrowRight');
    expect(onMoveFolder).not.toHaveBeenCalled();
  });

  it('lifts one level toward the top, all the way home from one deep', () => {
    const onMoveFolder = jest.fn();
    renderNav({ folders: deep, onMoveFolder });
    press('Cee', 'ArrowLeft');
    expect(onMoveFolder).toHaveBeenCalledWith('c', 'a');
  });

  it('returns a child to the top', () => {
    const onMoveFolder = jest.fn();
    renderNav({
      folders: [
        { _id: 'investing', name: 'Investing' },
        { _id: 'costco', name: 'Costco', parentFolderId: 'investing' }
      ],
      onMoveFolder
    });
    press('Costco', 'ArrowLeft');
    expect(onMoveFolder).toHaveBeenCalledWith('costco', null);
  });

  it('a top drawer is already home, so Alt+Left is silence', () => {
    const onMoveFolder = jest.fn();
    renderNav({ folders: flat, onMoveFolder });
    press('Beta shelf', 'ArrowLeft');
    expect(onMoveFolder).not.toHaveBeenCalled();
  });

  it('bare arrows and bare modifiers keep navigating', () => {
    const onMoveFolder = jest.fn();
    const onSelectFolder = jest.fn();
    renderNav({ folders: flat, onMoveFolder, onSelectFolder });
    const button = branchOf('Beta shelf').querySelector('.room-shelf__item');
    fireEvent.keyDown(button, { key: 'ArrowRight' });
    fireEvent.keyDown(button, { key: 'Enter' });
    expect(onMoveFolder).not.toHaveBeenCalled();
  });
});

/* A piece dropped onto a drawer files it there. */
describe('filing pieces from the cabinet', () => {
  const nested = [
    { _id: 'investing', name: 'Investing' },
    { _id: 'macro', name: 'Macro' }
  ];
  const piece = () => ({
    dataTransfer: {
      types: ['application/x-noeis-article-id'],
      getData: () => 'a9',
      setData: () => {},
      dropEffect: ''
    }
  });

  beforeEach(() => setViewport(false));
  afterEach(() => { window.matchMedia = undefined; });

  const branchOf = (name) => [...document.querySelectorAll('.library-shelf__branch')]
    .find(row => row.querySelector('.room-shelf__item')?.textContent.includes(name));

  it.each([['Reading', 'reading'], ['Up next', 'later'], ['Inbox', 'inbox']])('accepts article drops on %s', (name, placement) => {
    const onPlaceArticle = jest.fn();
    renderNav({ onPlaceArticle });
    const destination = screen.getByRole(name === 'Reading' ? 'button' : 'link', { name });
    fireEvent.dragOver(destination, piece());
    expect(destination).toHaveAttribute('data-receiving');
    fireEvent.drop(destination, piece());
    expect(onPlaceArticle).toHaveBeenCalledWith('a9', placement);
    expect(destination).not.toHaveAttribute('data-receiving');
  });

  it('files a piece dropped onto a drawer, and inks the landing', () => {
    const onFileArticle = jest.fn();
    renderNav({ folders: nested, onFileArticle });
    fireEvent.dragOver(branchOf('Investing'), piece());
    expect(branchOf('Investing').classList.contains('is-drop-target')).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('file it here');
    fireEvent.drop(branchOf('Investing'), piece());
    expect(onFileArticle).toHaveBeenCalledWith('a9', 'investing');
  });

  it('a drawer dragged over its own cabinet still nests rather than filing', () => {
    const onMoveFolder = jest.fn();
    const onFileArticle = jest.fn();
    renderNav({ folders: nested, onMoveFolder, onFileArticle });
    fireEvent.dragStart(branchOf('Macro'));
    fireEvent.dragOver(branchOf('Investing'));
    fireEvent.drop(branchOf('Investing'));
    expect(onMoveFolder).toHaveBeenCalledWith('macro', 'investing');
    expect(onFileArticle).not.toHaveBeenCalled();
  });

  it('a piece let go where no drawer is does nothing', () => {
    const onFileArticle = jest.fn();
    const { container } = renderNav({ folders: nested, onFileArticle });
    const list = container.querySelector('.library-shelf__folders');
    fireEvent.dragOver(list, piece());
    fireEvent.drop(list, piece());
    expect(onFileArticle).not.toHaveBeenCalled();
  });

  it('without a filing verb the cabinet answers no piece', () => {
    renderNav({ folders: nested });
    fireEvent.dragOver(branchOf('Investing'), piece());
    expect(branchOf('Investing').classList.contains('is-drop-target')).toBe(false);
  });
});
