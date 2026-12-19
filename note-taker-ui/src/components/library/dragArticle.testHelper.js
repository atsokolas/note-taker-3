import { act, fireEvent, screen, waitFor } from '@testing-library/react';

export async function dragArticle(title, destination, cancel = false) {
  const handle = screen.getByText(title).closest('[data-reading-lane]').querySelector('.reading-grip');
  const previous = document.elementFromPoint;
  document.elementFromPoint = () => screen.queryByRole('heading', { name: destination }) || screen.queryByText(destination);
  const pointer = (type, y) => Object.assign(new MouseEvent(type, {
    bubbles: true, clientX: 25, clientY: y, button: 0
  }), { isPrimary: true, pointerType: 'touch', pointerId: 1 });
  try {
    fireEvent(handle, pointer('pointerdown', 300));
    fireEvent(document, pointer('pointermove', 275));
    fireEvent(document, pointer('pointermove', 100));
    await waitFor(() => expect(document.querySelector('[data-receiving], [data-insert]')).toBeTruthy());
    // The pointer sensor suppresses clicks briefly after release.
    jest.useFakeTimers();
    await act(async () => {
      if (cancel) fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
      fireEvent(document, pointer('pointerup', 100));
      jest.runOnlyPendingTimers();
    });
  } finally {
    jest.useRealTimers();
    document.elementFromPoint = previous;
  }
}
