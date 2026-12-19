import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import TourProvider from './TourProvider';
import TourManager from './TourManager';
import { TourButton } from './TourContext';

jest.mock('react-router-dom', () => {
  const { TextDecoder, TextEncoder } = require('node:util');
  global.TextDecoder = TextDecoder;
  global.TextEncoder = TextEncoder;
  return jest.requireActual('react-router');
});

function Room() {
  const { pathname, search, hash } = useLocation();
  return <><span>{pathname + search + hash}</span><TourButton /></>;
}

function setup(props = {}) {
  render(<MemoryRouter initialEntries={['/library?articleId=one']}>
    <TourProvider>
      <TourManager theme="omarchy" backdrop="road/base" {...props} />
      <Room />
    </TourProvider>
  </MemoryRouter>);
}

const click = name => fireEvent.click(screen.getByRole('button', { name }));

it('only starts on request, explores each live room and returns to the same article', async () => {
  setup();
  expect(screen.queryByRole('complementary')).toBeNull();
  click('Take a tour');
  expect(await screen.findByText('/')).toBeVisible();
  click('Next · Library →');
  expect(await screen.findByText('/library')).toBeVisible();
  click('Next · Think →');
  expect(await screen.findByText('/think')).toBeVisible();
  click('← Back');
  expect(await screen.findByText('/library')).toBeVisible();
  click('Next · Think →');
  click('Next · Agents →');
  expect(await screen.findByText('/connections#agents')).toBeVisible();
  for (const room of ['Editions', 'Books', 'Wiki', 'Judgment', 'Work', 'Museum', 'Home']) {
    click('Next · ' + room + ' →');
    expect(await screen.findByText(room === 'Home' ? '/' : '/' + room.toLowerCase())).toBeVisible();
  }
  click('Finish tour');
  expect(await screen.findByText('/library?articleId=one')).toBeVisible();
  expect(screen.queryByRole('complementary')).toBeNull();
});

it('opens the existing theme and wall pickers and offers both agent connection paths', () => {
  const onTheme = jest.fn();
  const onWall = jest.fn();
  setup({ onTheme, onWall });
  click('Take a tour');
  click(/Choose theme.*Omarchy/);
  click(/Change wall.*Winding road/);
  expect(onTheme).toHaveBeenCalledTimes(1);
  expect(onWall).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('Tour map'));
  const map = screen.getByRole('navigation', { name: 'Jump to a stop' });
  fireEvent.click(within(map).getByRole('button', { name: 'Agents' }));
  expect(screen.getByText('Copy address')).toBeVisible();
  click('By instructions');
  expect(screen.getByText('Connect an agent')).toBeVisible();
  expect(screen.getByText(/Check that the codes match before you approve/)).toBeVisible();
  click('Another question ↻');
  expect(screen.getByText(/forgotten/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Copy question' })).toBeEnabled();
});

it('Escape closes the map before ending the tour, and End tour is always available', async () => {
  setup();
  click('Take a tour');
  fireEvent.click(screen.getByText('Tour map'));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.getByRole('complementary')).toBeVisible();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(await screen.findByText('/library?articleId=one')).toBeVisible();
  click('Take a tour');
  click('End tour ×');
  expect(await screen.findByText('/library?articleId=one')).toBeVisible();
});
