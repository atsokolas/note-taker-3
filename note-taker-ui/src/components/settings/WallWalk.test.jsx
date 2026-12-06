import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import WallWalk, { WallLabel } from './WallWalk';

const root = document.documentElement;
const walk = (backdrop = '') => {
  const handlers = { onHang: jest.fn(), onCancel: jest.fn() };
  const view = render(<WallWalk settings={{ theme: 'nord', backdrop }} {...handlers} />);
  return { ...handlers, ...view };
};
const plaque = () => screen.getByRole('dialog', { name: 'On the wall' }).querySelector('p').textContent;

describe('WallWalk', () => {
  beforeEach(() => { window.scrollTo = jest.fn(); });

  it('steps the page back and walks every sky, every painting and the plain wall, trying each on the page', () => {
    const { unmount } = walk('');
    expect(root.hasAttribute('data-walking')).toBe(true);
    expect(plaque()).toBe('Plain wallYour theme’s own ground');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(plaque()).toBe('Coast, paintedA painted sky. It follows your hour.');
    expect(root.style.getPropertyValue('--wall-day')).toBe('url("/skies/coast/base-day.webp")');
    fireEvent.click(screen.getByRole('button', { name: 'Oil' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
    expect(plaque()).toBe('Lake & mountains, oilA painted sky. It follows your hour.');
    fireEvent.click(screen.getByRole('button', { name: 'Paintings' }));
    expect(plaque()).toBe('Las MeninasDiego Velázquez, 1656');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' });
    expect(plaque()).toBe('Sunset lake, oilA painted sky. It follows your hour.');
    unmount();
    expect(root.hasAttribute('data-walking')).toBe(false);
  });

  it('hangs the one you stop at', () => {
    const { onHang } = walk('great-wave');
    expect(screen.getByRole('button', { name: 'Paintings' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hang it' }));
    expect(onHang).toHaveBeenCalledWith('hunters-in-the-snow');
  });

  it('puts the old wall back on Escape', () => {
    const { onCancel } = walk('great-wave');
    fireEvent.click(screen.getByRole('button', { name: 'Skies' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onCancel).toHaveBeenCalled();
    expect(root.style.getPropertyValue('--wall-day')).toBe('url("/walls/great-wave.webp")');
  });
});

describe('WallWalk where the window shows the desktop', () => {
  beforeEach(() => { window.scrollTo = jest.fn(); });
  afterEach(() => localStorage.clear());

  it('ends the walk at your desktop only in the Omarchy app, and starts a desktop it cannot show at the plain wall', () => {
    const { unmount } = walk('desktop');
    expect(screen.queryByRole('button', { name: 'Your desktop' })).not.toBeInTheDocument();
    expect(plaque()).toBe('Plain wallYour theme’s own ground');
    unmount();

    localStorage.setItem('omarchy-colors.v1', JSON.stringify({ background: '#1a1b26', clear: true }));
    const { onHang } = walk('');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(plaque()).toBe('Your desktopYour Omarchy background, through the window');
    expect(screen.getByRole('button', { name: 'Your desktop' })).toHaveAttribute('aria-pressed', 'true');
    expect(root.getAttribute('data-ui-wall')).toBe('desktop');
    fireEvent.click(screen.getByRole('button', { name: 'Hang it' }));
    expect(onHang).toHaveBeenCalledWith('desktop');
  });
});

describe('WallLabel', () => {
  it('names what hangs in the margin and says nothing on a plain wall', () => {
    const onOpen = jest.fn();
    const { rerender } = render(<WallLabel backdrop="ophelia" onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change what hangs on the wall. Now: Ophelia' }));
    expect(onOpen).toHaveBeenCalled();
    rerender(<WallLabel backdrop="" onOpen={onOpen} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
