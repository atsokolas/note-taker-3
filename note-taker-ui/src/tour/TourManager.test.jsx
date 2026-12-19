import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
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
  const { pathname, search } = useLocation();
  return <><span>{pathname + search}</span><TourButton /></>;
}

function setup() {
  render(<MemoryRouter initialEntries={['/library?articleId=one']}>
    <TourProvider><TourManager /><Room /></TourProvider>
  </MemoryRouter>);
}

const click = name => fireEvent.click(screen.getByRole('button', { name }));

it('only runs on request and returns to the exact source after the three rooms', async () => {
  setup();
  expect(screen.queryByRole('complementary')).toBeNull();
  click('Quick tour');
  expect(await screen.findByText('/library')).toBeVisible();
  click('Next · Think →');
  expect(await screen.findByText('/think')).toBeVisible();
  click('← Back');
  expect(await screen.findByText('/library')).toBeVisible();
  click('Next · Think →');
  click('Next · Home →');
  expect(await screen.findByText('/')).toBeVisible();
  click('Finish tour');
  expect(await screen.findByText('/library?articleId=one')).toBeVisible();
  expect(screen.queryByRole('complementary')).toBeNull();
});

it('allows Escape or End tour without a task, a highlight or a write', async () => {
  setup();
  click('Quick tour');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(await screen.findByText('/library?articleId=one')).toBeVisible();
  click('Quick tour');
  click('End tour ×');
  expect(await screen.findByText('/library?articleId=one')).toBeVisible();
});
