import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useLocation } from 'react-router-dom';
import NoeisMark from '../components/brand/NoeisMark';
import FocusMode from '../components/think/FocusMode';
import { namesAThinkObject } from '../pages/thinkNotesModel';
import SystemStatus from './SystemStatus';
import { themeById } from '../settings/themeCatalog';
import { COMMAND_KEY, goToKeyFor } from '../navigation/appNavigation';

const TopBarMenuPopover = ({
  open,
  anchorRef,
  popoverRef,
  children,
  className = '',
  testId,
  id,
  ariaLabel,
  onKeyDown
}) => {
  const [style, setStyle] = useState({});

  useLayoutEffect(() => {
    if (!open || !anchorRef.current) return undefined;

    const updatePosition = () => {
      const rect = anchorRef.current.getBoundingClientRect();
      setStyle({
        position: 'fixed',
        top: rect.bottom + 8,
        right: Math.max(8, window.innerWidth - rect.right),
        zIndex: 220
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchorRef, open]);

  if (!open) return null;

  return createPortal(
    <div
      id={id}
      ref={popoverRef}
      className={`topbar__menu-popover topbar__menu-popover--portal ${className}`.trim()}
      style={style}
      role="menu"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      data-testid={testId}
    >
      {children}
    </div>,
    document.body
  );
};

const TopBar = ({
  rightSlot,
  primaryNav = [],
  prepareRoom,
  utilityNav = [],
  secondaryNav = [],
  searchMode = 'field',
  onSearchOpen = null,
  accountMenuItems = [],
  className = '',
  systemStatus = null,
  onSystemStatusRetry = null,
  theme = null,
  routeLocation = null
}) => {
  const routerLocation = useLocation();
  const location = routeLocation || routerLocation;
  const [roomsOpen, setRoomsOpen] = useState(false);
  const roomsRef = useRef(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const moreMenuRef = useRef(null);
  const morePopoverRef = useRef(null);
  const accountMenuRef = useRef(null);
  const accountPopoverRef = useRef(null);
  const showMoreMenu = secondaryNav.length > 0 || utilityNav.length > 0;
  const showAccountMenu = accountMenuItems.length > 0;

  /* The rails are a Think idea, so the control appears only where there are
     rails to send away. */
  const onThink = String(location.pathname || '').startsWith('/think');
  const onNotebook = onThink && !namesAThinkObject(location.search) && !new URLSearchParams(location.search).get('explorationId');

  const isNavItemActive = useMemo(() => (item) => {
    if (typeof item.match === 'function') {
      return item.match(location);
    }
    return location.pathname === item.to;
  }, [location]);

  const currentRoom = primaryNav.find(isNavItemActive);
  useEffect(() => { setRoomsOpen(false); }, [location.pathname, location.search]);

  const openSearch = () => onSearchOpen?.();

  useEffect(() => {
    if (!roomsOpen && !moreOpen && !accountOpen) return undefined;
    const onPointerDown = (event) => {
      const target = event.target;
      if (!roomsRef.current?.contains(target)) setRoomsOpen(false);
      if (moreMenuRef.current?.contains(target)) return;
      if (morePopoverRef.current?.contains(target)) return;
      if (accountMenuRef.current?.contains(target)) return;
      if (accountPopoverRef.current?.contains(target)) return;
      setMoreOpen(false);
      setAccountOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        const owner = roomsOpen ? roomsRef : moreOpen ? moreMenuRef : accountMenuRef;
        owner.current?.querySelector('button')?.focus();
        setRoomsOpen(false);
        setMoreOpen(false);
        setAccountOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('focusin', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('focusin', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [roomsOpen, moreOpen, accountOpen]);

  const renderMenuItem = (item, onSelect, extraClass = '') => {
    const itemClass = `topbar__menu-item ${extraClass}`.trim();
    if (item.href) {
      return (
        <a
          key={item.label}
          className={itemClass}
          role="menuitem"
          href={item.href}
          target={item.external ? '_blank' : undefined}
          rel={item.external ? 'noopener noreferrer' : undefined}
          onClick={onSelect}
        >
          {item.label}
        </a>
      );
    }
    if (item.to) {
      return (
        <NavLink
          key={item.label}
          to={item.to}
          className={`${itemClass} ${isNavItemActive(item) ? 'is-active' : ''}`}
          role="menuitem"
          onClick={onSelect}
        >
          {item.label}
        </NavLink>
      );
    }
    return (
      <button
        key={item.label}
        type="button"
        className={itemClass}
        role="menuitem"
        onClick={() => {
          item.onClick?.();
          onSelect();
        }}
      >
        {item.label}
      </button>
    );
  };

  return (
    <header className={`topbar topbar--noeis ${className}`.trim()}>
      <div className="topbar__content">
        <div className="topbar__left">
          <NavLink to="/" end className="topbar__brand" aria-label="Noeis home">
            <NoeisMark />
            <span className="topbar__name">Noeis</span>
          </NavLink>
          {/* Notebook owns its control in the left rail. Other Think surfaces
              keep the existing bar control. */}
          {onThink && !onNotebook ? <FocusMode /> : null}
        </div>
        <nav ref={roomsRef} className="topbar__rooms" aria-label="Primary navigation">
          <button
            className="topbar__switch"
            type="button"
            aria-expanded={roomsOpen}
            aria-controls="noeis-rooms"
            onClick={() => setRoomsOpen(open => !open)}
          >
            {currentRoom?.label || 'Rooms'}
            <svg aria-hidden="true" width="12" height="8" viewBox="0 0 12 8"><path d="m1 1 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
          </button>
          <div id="noeis-rooms" className="topbar__primary-nav" data-open={roomsOpen}>
            {primaryNav.map((item) => {
              const active = isNavItemActive(item);
              const goToKey = goToKeyFor(item.to);
              const prepare = active ? undefined : () => prepareRoom?.(item.to);
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  className={`topbar__primary-link${active ? ' is-active' : ''}`}
                  onClick={() => setRoomsOpen(false)}
                  onPointerEnter={prepare}
                  onFocus={prepare}
                  aria-current={active ? 'page' : undefined}
                >
                  {item.label}
                  {goToKey ? (
                    <span className="topbar__primary-key" aria-hidden="true">{goToKey.toUpperCase()}</span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        </nav>
        {searchMode === 'field' ? (
          <div className="topbar__search-slot">
            <button
              type="button"
              className="topbar__search-wrap topbar__search-trigger"
              aria-label="Open command palette"
              title={`Search (${COMMAND_KEY}K)`}
              onClick={openSearch}
            >
              <span className="topbar__search-icon" aria-hidden="true" />
              <span className="topbar__search-trigger-label">Search</span>
              <kbd aria-hidden="true">{COMMAND_KEY}K</kbd>
            </button>
          </div>
        ) : null}
        <div className="topbar__right">
          {searchMode === 'icon' && (
            <button
              type="button"
              className="topbar__icon-button"
              aria-label="Open command palette"
              title="Search"
              onClick={openSearch}
            >
              <span aria-hidden="true">⌕</span>
            </button>
          )}
          {theme ? (
            <button
              type="button"
              className="topbar__icon-button topbar__theme"
              aria-label={`Theme: ${theme.label}`}
              title={`Theme: ${theme.label}`}
              onClick={theme.onOpen}
            >
              <span
                className="topbar__theme-glyph"
                style={{ '--theme-accent': themeById(theme.id)?.swatch.accent }}
                aria-hidden="true"
              />
            </button>
          ) : null}
          {systemStatus ? (
            <SystemStatus
              backgroundWork={systemStatus.backgroundWork}
              latestReceipt={systemStatus.latestReceipt}
              recentReceipts={systemStatus.recentReceipts}
              onClearRecentReceipts={systemStatus.clearRecentReceipts}
              recoverableFailure={systemStatus.recoverableFailure}
              onRetryFailure={onSystemStatusRetry}
            />
          ) : null}
          {utilityNav.map((item) => {
            const className = `topbar__button topbar__utility-button${isNavItemActive(item) ? ' is-active' : ''}`;
            return item.href ? (
              <a
                key={item.label}
                className={className}
                href={item.href}
                target={item.external ? '_blank' : undefined}
                rel={item.external ? 'noopener noreferrer' : undefined}
              >
                {item.label}
              </a>
            ) : item.to ? (
              <NavLink
                key={item.label}
                to={item.to}
                className={className}
              >
                {item.label}
              </NavLink>
            ) : (
              <button
                key={item.label}
                type="button"
                className={className}
                onClick={() => item.onClick?.()}
              >
                {item.label}
              </button>
            );
          })}
          {showMoreMenu && (
            <div className="topbar__menu" ref={moreMenuRef}>
              <button
                type="button"
                className={`topbar__button topbar__more-button ${moreOpen ? 'is-active' : ''}`}
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                aria-label="More"
                title="More"
                data-testid="topbar-more-button"
                onClick={() => {
                  setMoreOpen((prev) => {
                    const next = !prev;
                    if (next) setAccountOpen(false);
                    return next;
                  });
                }}
              >
                <span className="topbar__more-label">More</span>
                <svg aria-hidden="true" width="19" height="18" viewBox="0 0 19 18" fill="currentColor">
                  <circle cx="3" cy="9" r="1.6" /><circle cx="9.5" cy="9" r="1.6" /><circle cx="16" cy="9" r="1.6" />
                </svg>
              </button>
              <TopBarMenuPopover
                open={moreOpen}
                anchorRef={moreMenuRef}
                popoverRef={morePopoverRef}
                testId="topbar-more-menu"
              >
                {secondaryNav.map((item) => renderMenuItem(item, () => setMoreOpen(false)))}
                {utilityNav.map((item) => renderMenuItem(
                  item,
                  () => setMoreOpen(false),
                  'topbar__menu-item--narrow-only'
                ))}
              </TopBarMenuPopover>
            </div>
          )}
          {showAccountMenu && (
            <div className="topbar__menu" ref={accountMenuRef}>
              <button
                type="button"
                className={`topbar__icon-button ${accountOpen ? 'is-active' : ''}`}
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                aria-label="Account"
                title="Account"
                data-testid="topbar-account-button"
                onClick={() => {
                  setAccountOpen((prev) => {
                    const next = !prev;
                    if (next) {
                      setMoreOpen(false);
                    }
                    return next;
                  });
                }}
              >
                <svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.55" fill="none" aria-hidden="true">
                  <circle cx="10" cy="6" r="3.3" /><path d="M3.6 17a6.45 5.3 0 0 1 12.8 0" strokeLinecap="round" />
                </svg>
              </button>
              <TopBarMenuPopover
                open={accountOpen}
                anchorRef={accountMenuRef}
                popoverRef={accountPopoverRef}
                testId="topbar-account-menu"
              >
                {accountMenuItems.map((item) => renderMenuItem(item, () => setAccountOpen(false)))}
              </TopBarMenuPopover>
            </div>
          )}
          {rightSlot}
        </div>
      </div>
    </header>
  );
};

export default TopBar;
