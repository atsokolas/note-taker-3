import { readFileSync } from 'fs';
import path from 'path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TopBar from './TopBar';
import { getMastheadNavItems, getPrimaryNavItems } from '../navigation/appNavigation';

describe('TopBar help menu', () => {
  it('prepares just the destination under the pointer or keyboard focus', () => {
    const prepare = jest.fn();
    render(
      <MemoryRouter>
        <TopBar primaryNav={getPrimaryNavItems()} routeLocation={{ pathname: '/library' }} prepareRoom={prepare} />
      </MemoryRouter>
    );
    fireEvent.pointerEnter(screen.getByRole('link', { name: 'Library' }));
    expect(prepare).not.toHaveBeenCalled();
    fireEvent.pointerEnter(screen.getByRole('link', { name: 'Books' }));
    fireEvent.focus(screen.getByRole('link', { name: 'Think' }));
    expect(prepare.mock.calls).toEqual([['/books'], ['/think']]);
  });

  it('renders search as a command palette trigger instead of an inline input', () => {
    const onSearchOpen = jest.fn();
    render(
      <MemoryRouter>
        <TopBar searchMode="field" onSearchOpen={onSearchOpen} />
      </MemoryRouter>
    );

    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open command palette' }));
    expect(onSearchOpen).toHaveBeenCalledTimes(1);
  });

  it('wears the current theme as a swatch that opens the theme menu', () => {
    const onOpen = jest.fn();
    render(
      <MemoryRouter>
        <TopBar theme={{ id: 'dracula', label: 'Dracula', onOpen }} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Theme: Dracula' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('opens command palette from the icon search affordance', () => {
    const onSearchOpen = jest.fn();
    render(
      <MemoryRouter>
        <TopBar searchMode="icon" onSearchOpen={onSearchOpen} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open command palette' }));
    expect(onSearchOpen).toHaveBeenCalledTimes(1);
  });

  it('dismisses the room switcher on Escape, outside clicks and navigation', () => {
    render(<MemoryRouter><TopBar primaryNav={[{ label: 'Library', to: '/library' }]} /></MemoryRouter>);
    const trigger = screen.getByRole('button', { name: 'Rooms' });
    const link = screen.getByRole('link', { name: 'Library' });
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    link.focus();
    fireEvent.keyDown(link, { key: 'Escape' });
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    fireEvent.click(link);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('links the brand home', () => {
    render(
      <MemoryRouter>
        <TopBar />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: 'Noeis home' })).toHaveAttribute('href', '/');
  });

  it('renders Connections and Settings as direct top-bar links', () => {
    render(
      <MemoryRouter>
        <TopBar
          utilityNav={[
            {
              label: 'Connections',
              to: '/connections#sources',
              match: (location) => location.pathname.startsWith('/connections')
            },
            {
              label: 'Settings',
              to: '/settings',
              match: (location) => location.pathname.startsWith('/settings')
            }
          ]}
        />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: 'Connections' })).toHaveAttribute('href', '/connections#sources');
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
  });

  /* The suggestion the shortcut needed: hold G and the masthead you are
     already reading says which letter each room answers to. It is printed
     inside the room's own link, so the hint cannot end up beside the wrong
     name, and it is hidden from screen readers because it is a legend for a
     key press — the ? overlay is where the same list is read aloud. */
  it('prints each room\u2019s go-to letter inside the room\u2019s own link', () => {
    render(
      <MemoryRouter>
        <TopBar primaryNav={getMastheadNavItems()} />
      </MemoryRouter>
    );

    [['Home', 'H'], ['Library', 'L'], ['Think', 'T'], ['Wiki', 'W'], ['Editions', 'E'], ['Forum', 'F'], ['Judgment', 'J'], ['Work', 'O']].forEach(([room, key]) => {
      const legend = screen.getByRole('link', { name: room }).querySelector('.topbar__primary-key');
      expect(legend).toHaveTextContent(key);
      expect(legend).toHaveAttribute('aria-hidden', 'true');
    });
  });

  it('says nothing beside a room the chord cannot reach', () => {
    render(
      <MemoryRouter>
        <TopBar primaryNav={[{ label: 'Nowhere', to: '/nowhere' }]} />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: 'Nowhere' }).querySelector('.topbar__primary-key')).toBeNull();
  });

  it('does not render More when secondary navigation is empty', () => {
    render(
      <MemoryRouter>
        <TopBar secondaryNav={[]} />
      </MemoryRouter>
    );

    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });

  it('does not render the ambiguous reference handoff in the top bar', () => {
    render(
      <MemoryRouter>
        <TopBar />
      </MemoryRouter>
    );

    expect(screen.queryByRole('button', { name: 'Reference…' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Reference/i })).toBeNull();
  });

  it('opens the more menu in a portal with secondary navigation links', () => {
    render(
      <MemoryRouter>
        <TopBar
          secondaryNav={[
            {
              label: 'Help',
              to: '/how-to-use',
              match: (location) => location.pathname.startsWith('/how-to-use')
            }
          ]}
        />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByTestId('topbar-more-button'));

    const menu = screen.getByTestId('topbar-more-menu');
    expect(menu).toHaveClass('topbar__menu-popover--portal');
    expect(within(menu).getByRole('menuitem', { name: 'Help' })).toBeInTheDocument();
  });

  it('renders each registered room as a direct link with no duplicate in More', () => {
    const rooms = getPrimaryNavItems();
    render(
      <MemoryRouter initialEntries={['/think']}>
        <TopBar
          primaryNav={rooms}
          secondaryNav={[{ label: 'Help', to: '/how-to-use' }]}
        />
      </MemoryRouter>
    );

    const nav = within(screen.getByRole('navigation', { name: 'Primary navigation' }));
    rooms.forEach(({ label, to }) => expect(nav.getByRole('link', { name: label })).toHaveAttribute('href', to));
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(items.map(item => item.textContent)).toEqual(['Help']);
  });

  it('uses the shell-owned location when browser history restores a room', () => {
    const primaryNav = [
      { label: 'Library', to: '/library', match: (location) => location.pathname.startsWith('/library') },
      { label: 'Think', to: '/think', match: (location) => location.pathname.startsWith('/think') },
      { label: 'Wiki', to: '/wiki', match: (location) => location.pathname.startsWith('/wiki') },
      { label: 'Judgment', to: '/judgment', match: (location) => location.pathname.startsWith('/judgment') }
    ];
    const { rerender } = render(
      <MemoryRouter initialEntries={['/judgment']}>
        <TopBar primaryNav={primaryNav} routeLocation={{ pathname: '/judgment' }} />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: 'Judgment' })).toHaveClass('is-active');
    expect(screen.getByRole('link', { name: 'Library' })).not.toHaveClass('is-active');

    rerender(
      <MemoryRouter initialEntries={['/judgment']}>
        <TopBar primaryNav={primaryNav} routeLocation={{ pathname: '/library' }} />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: 'Library' })).toHaveClass('is-active');
    expect(screen.getByRole('link', { name: 'Judgment' })).not.toHaveClass('is-active');
    expect(screen.getByRole('link', { name: 'Library' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Judgment' })).not.toHaveAttribute('aria-current');
  });

  it('closes the more menu on Escape', () => {
    render(
      <MemoryRouter>
        <TopBar
          secondaryNav={[
            {
              label: 'Map',
              to: '/map',
              match: (location) => location.pathname.startsWith('/map')
            }
          ]}
        />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByTestId('topbar-more-button'));
    expect(screen.getByTestId('topbar-more-menu')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('topbar-more-menu')).toBeNull();
  });

  it('opens the account menu when account items are provided', () => {
    const onLogout = jest.fn();
    render(
      <MemoryRouter>
        <TopBar
          accountMenuItems={[
            { label: 'Log out', onClick: onLogout }
          ]}
        />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByTestId('topbar-account-button'));
    const menu = screen.getByTestId('topbar-account-menu');
    expect(menu).toHaveClass('topbar__menu-popover--portal');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Log out' }));
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('topbar-account-menu')).toBeNull();
  });

  it('does not render the account button when there are no account menu items', () => {
    render(
      <MemoryRouter>
        <TopBar accountMenuItems={[]} />
      </MemoryRouter>
    );

    expect(screen.queryByTestId('topbar-account-button')).toBeNull();
  });

  it('does not create More just to hold tour actions', () => {
    render(
      <MemoryRouter>
        <TopBar
          helpMenu={{
            onStart: () => {},
            onResume: () => {},
            onRestart: () => {},
            canResume: true,
            progress: { completed: 2, total: 5, status: 'in_progress' }
          }}
        />
      </MemoryRouter>
    );

    expect(screen.queryByTestId('topbar-tour-button')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });

  it('keeps tour actions out of More even when secondary navigation exists', () => {
    const onStart = jest.fn();
    const onResume = jest.fn();
    const onRestart = jest.fn();

    render(
      <MemoryRouter>
        <TopBar
          secondaryNav={[
            {
              label: 'Help',
              to: '/how-to-use',
              match: (location) => location.pathname.startsWith('/how-to-use')
            }
          ]}
          helpMenu={{
            onStart,
            onResume,
            onRestart,
            canResume: true,
            progress: { completed: 2, total: 5, status: 'in_progress' }
          }}
        />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByTestId('topbar-more-button'));
    expect(screen.getByRole('menuitem', { name: 'Help' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /tour/i })).toBeNull();
  });

  it('does not show tour progress in global chrome when the tour has not started or is completed', () => {
    const { unmount } = render(
      <MemoryRouter>
        <TopBar
          helpMenu={{
            onStart: () => {},
            onResume: () => {},
            onRestart: () => {},
            canResume: false,
            progress: { completed: 0, total: 5, status: 'not_started' }
          }}
        />
      </MemoryRouter>
    );
    expect(screen.queryByText('0/5')).toBeNull();

    unmount();
    render(
      <MemoryRouter>
        <TopBar
          helpMenu={{
            onStart: () => {},
            onResume: () => {},
            onRestart: () => {},
            canResume: false,
            progress: { completed: 5, total: 5, status: 'completed' }
          }}
        />
      </MemoryRouter>
    );
    expect(screen.queryByText('5/5')).toBeNull();
  });

  it('leaves the theme to Settings rather than the bar', () => {
    render(
      <MemoryRouter>
        <TopBar />
      </MemoryRouter>
    );
    expect(screen.queryByTestId('topbar-theme-toggle')).toBeNull();
  });

  it('renders the system status affordance when status props are provided', () => {
    render(
      <MemoryRouter>
        <TopBar
          systemStatus={{
            latestReceipt: { title: 'Readwise sync', summary: '47 highlights attached' }
          }}
        />
      </MemoryRouter>
    );

    expect(screen.getByTestId('system-status')).toBeInTheDocument();
    expect(screen.getByTestId('system-status-trigger')).toHaveClass('topbar__icon-button');
  });

  it('keeps the top bar header height stable with system status at mobile width', () => {
    const css = readFileSync(path.join(__dirname, 'system-status.css'), 'utf8');
    expect(css).toMatch(/height: 34px/);

    const { container } = render(
      <MemoryRouter>
        <TopBar
          onThemeChange={() => {}}
          systemStatus={{
            backgroundWork: { label: 'Syncing Readwise' }
          }}
        />
      </MemoryRouter>
    );

    const header = container.querySelector('.topbar');
    const trigger = screen.getByTestId('system-status-trigger');
    expect(trigger).toHaveClass('system-status__trigger', 'topbar__icon-button');
    expect(header).toBeInTheDocument();
    expect(header.querySelector('.topbar__content')).toBeInTheDocument();
  });

  it('passes recent receipt history props through to SystemStatus', () => {
    const onClearRecentReceipts = jest.fn();
    render(
      <MemoryRouter>
        <TopBar
          systemStatus={{
            latestReceipt: { id: 'r2', title: 'Readwise sync', summary: '47 highlights attached' },
            recentReceipts: [
              { id: 'r2', title: 'Readwise sync', summary: '47 highlights attached', href: '/connections' }
            ],
            clearRecentReceipts: onClearRecentReceipts
          }}
        />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByTestId('system-status-trigger'));
    const recentSection = screen.getByTestId('system-status-recent-activity');
    expect(within(recentSection).getByRole('link', { name: /Readwise sync/ })).toHaveAttribute('href', '/connections');
    fireEvent.click(within(recentSection).getByRole('button', { name: 'Clear all' }));
    expect(onClearRecentReceipts).toHaveBeenCalledTimes(1);
  });
});
