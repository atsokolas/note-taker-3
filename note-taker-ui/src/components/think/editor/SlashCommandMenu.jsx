import React, { useEffect, useRef } from 'react';

const SlashCommandMenu = ({
  open = false,
  items = [],
  activeIndex = 0,
  position = { top: 0, left: 0 },
  query = '',
  onSelect = () => {}
}) => {
  const activeItemRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const node = activeItemRef.current;
    if (!node) return;
    if (typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    }
  }, [open, activeIndex, items.length]);

  if (!open) return null;

  return (
    <div
      className="think-slash-menu"
      role="menu"
      aria-label="Quick commands"
      style={{ top: position.top, left: position.left }}
    >
      {items.length === 0 ? (
        <div className="think-slash-menu__empty">
          <span className="think-slash-menu__empty-title">No commands found</span>
          <span className="think-slash-menu__empty-copy">Try a different keyword for "/{query}".</span>
        </div>
      ) : (
        <div className="think-slash-menu__items" role="presentation">
          {items.map((item, index) => {
            const isActive = index === activeIndex;
            return (
              <React.Fragment key={item.id}>
                {item.group && item.group !== items[index - 1]?.group ? <span className="think-slash-menu__group" aria-hidden="true">{item.group}</span> : null}
                <button
                  ref={isActive ? activeItemRef : undefined}
                  type="button"
                  role="menuitem"
                  title={item.passage ? undefined : item.description}
                  aria-current={isActive ? 'true' : undefined}
                  className={`think-slash-menu__item${isActive ? ' is-active' : ''}${item.passage ? ' is-passage' : ''}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onSelect(item)}
                >
                  <span className="think-slash-menu__item-label">{item.label}</span>
                  {item.passage ? <span className="think-slash-menu__item-description">{item.description}</span>
                    : item.hint ? <kbd className="think-slash-menu__item-hint">{item.hint}</kbd> : null}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default SlashCommandMenu;
