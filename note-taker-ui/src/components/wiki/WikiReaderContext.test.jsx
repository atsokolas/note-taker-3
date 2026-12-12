import React from 'react';
import { render, screen } from '@testing-library/react';
import WikiReaderContext from './WikiReaderContext';

test.each([[0, 'No sources added.'], [1, '1 source added.'], [2, '2 sources added.']])(
  'review counts %i new sources', (count, message) => {
    const sourceRefs = Array.from({ length: count }, (_, index) => ({ id: String(index) }));
    render(<WikiReaderContext page={{}} candidate={{ sourceRefs }} panel={{ type: 'review' }} />);
    expect(screen.getByText(message, { exact: false })).toBeInTheDocument();
  }
);
