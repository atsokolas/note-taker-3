import React, { useState } from 'react';

// Wait for the first opening, then keep searches and edits across later toggles.
export default function ReaderDetails({ summary, defaultOpen = false, children, ...props }) {
  const [opened, setOpened] = useState(defaultOpen);
  return (
    <details {...props} open={defaultOpen || undefined} onToggle={() => setOpened(true)}>
      <summary>{summary}</summary>
      {defaultOpen || opened ? children : null}
    </details>
  );
}
