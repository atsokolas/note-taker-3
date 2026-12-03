import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import ThemePicker from './ThemePicker';

/* The app wears whatever is chosen, so the picker is shown it back. */
const Worn = ({ value: initial, onChoose, ...props }) => {
  const [value, setValue] = React.useState(initial);
  return <ThemePicker open value={value} onChoose={(id) => { setValue(id); onChoose(id); }} {...props} />;
};

const renderPicker = (props = {}) => {
  const handlers = { onChoose: jest.fn(), onClose: jest.fn() };
  const view = render(<Worn value="tokyo-midnight" {...handlers} {...props} />);
  return { ...handlers, ...view };
};

describe('ThemePicker', () => {
  it('lists Noeis themes, the ten community favorites and Omarchy, with the current one chosen', () => {
    renderPicker();
    expect(screen.getAllByRole('radio')).toHaveLength(15);
    expect(screen.getByRole('radio', { name: 'Tokyo Midnight' })).toHaveAttribute('aria-checked', 'true');
    ['Tokyo Night', 'Catppuccin', 'Dracula', 'Nord', 'Gruvbox Dark', 'Rosé Pine', 'Everforest', 'Monokai', 'Solarized Dark', 'Solarized Light', 'Omarchy']
      .forEach((name) => expect(screen.getByRole('radio', { name })).toBeInTheDocument());
  });

  it('narrows by scheme and by name', () => {
    renderPicker();
    fireEvent.click(screen.getByRole('button', { name: /Light/ }));
    expect(screen.getAllByRole('radio').map((node) => node.textContent)).toEqual(['Light', 'Solarized Light']);
    expect(screen.getByText('2 themes')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.change(screen.getByLabelText('Find a theme'), { target: { value: 'rosé' } });
    expect(screen.getAllByRole('radio').map((node) => node.textContent)).toEqual(['Rosé Pine']);
  });

  it('keeps a choice the moment it is made, with no button to confirm it', () => {
    const { onChoose, onClose } = renderPicker();
    expect(screen.queryByRole('button', { name: /Looks good/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Dracula' }));
    expect(onChoose).toHaveBeenCalledWith('dracula');
    expect(screen.getByRole('radio', { name: 'Dracula' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(screen.getByLabelText('Find a theme'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    expect(onChoose).toHaveBeenCalledTimes(1);
  });

  it('offers the theme it opened on back', () => {
    const { onChoose } = renderPicker();
    expect(screen.queryByRole('button', { name: /Back to/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Nord' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to Tokyo Midnight' }));
    expect(onChoose).toHaveBeenLastCalledWith('tokyo-midnight');
    expect(screen.queryByRole('button', { name: /Back to/ })).not.toBeInTheDocument();
  });

  it('clears the search before Escape closes', () => {
    const { onClose } = renderPicker();
    const search = screen.getByLabelText('Find a theme');
    fireEvent.change(search, { target: { value: 'nord' } });
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(search).toHaveValue('');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('chooses the first match when Enter is pressed in the search', () => {
    const { onChoose } = renderPicker();
    const search = screen.getByLabelText('Find a theme');
    fireEvent.change(search, { target: { value: 'gruv' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChoose).toHaveBeenCalledWith('gruvbox-dark');
  });

  it('walks the grid with the arrow keys without changing the theme', () => {
    const { onChoose } = renderPicker({ value: 'light' });
    screen.getByRole('radio', { name: 'Light' }).focus();
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Light' }), { key: 'ArrowDown' });
    expect(screen.getByRole('radio', { name: 'Tokyo Midnight' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Tokyo Midnight' }), { key: 'ArrowLeft' });
    expect(screen.getByRole('radio', { name: 'Dark' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Dark' }), { key: 'End' });
    expect(screen.getByRole('radio', { name: 'Omarchy' })).toHaveFocus();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('follows the theme it is shown, so a save that failed moves the check back', () => {
    const { rerender } = render(<ThemePicker open value="nord" onChoose={jest.fn()} />);
    expect(screen.getByRole('radio', { name: 'Nord' })).toHaveAttribute('aria-checked', 'true');
    rerender(<ThemePicker open value="tokyo-midnight" onChoose={jest.fn()} />);
    expect(screen.getByRole('radio', { name: 'Nord' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radio', { name: 'Tokyo Midnight' })).toHaveAttribute('aria-checked', 'true');
  });

  it('hangs Avlio’s walls: plain, eight landscapes and thirteen paintings', () => {
    const onBackdrop = jest.fn();
    const { rerender } = render(<ThemePicker open value="nord" onChoose={jest.fn()} onBackdrop={onBackdrop} />);
    const wall = within(screen.getByRole('region', { name: 'On the wall' }));
    expect(wall.getAllByRole('button')).toHaveLength(22);
    expect(wall.getByRole('button', { name: 'Plain' })).toHaveAttribute('aria-pressed', 'true');
    expect(wall.queryByRole('group', { name: 'Style' })).not.toBeInTheDocument();
    fireEvent.click(wall.getByRole('button', { name: 'Coast' }));
    expect(onBackdrop).toHaveBeenLastCalledWith('coast/base');

    rerender(<ThemePicker open value="nord" backdrop="coast/oil" onChoose={jest.fn()} onBackdrop={onBackdrop} />);
    expect(wall.getByRole('button', { name: 'Coast' })).toHaveAttribute('aria-pressed', 'true');
    expect(wall.getByText('Coast, oil. The light follows your hour.')).toBeInTheDocument();
    fireEvent.click(wall.getByRole('button', { name: 'Desert' }));
    expect(onBackdrop).toHaveBeenLastCalledWith('desert/oil');
    fireEvent.click(within(wall.getByRole('group', { name: 'Style' })).getByRole('button', { name: 'Woodblock' }));
    expect(onBackdrop).toHaveBeenLastCalledWith('coast/woodblock');

    rerender(<ThemePicker open value="nord" backdrop="great-wave" onChoose={jest.fn()} onBackdrop={onBackdrop} />);
    expect(wall.getByText('The Great Wave off Kanagawa, Katsushika Hokusai, 1831.')).toBeInTheDocument();
    fireEvent.click(wall.getByRole('button', { name: 'Plain' }));
    expect(onBackdrop).toHaveBeenLastCalledWith('');
  });
});
