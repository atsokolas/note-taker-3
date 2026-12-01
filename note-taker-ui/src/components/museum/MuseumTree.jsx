import React from 'react';
import { branchPath } from './museumModel';

const between = (y, a, b) => y > Math.min(a, b) && y < Math.max(a, b);

/*
 * The family tree beside the plates: a column for each room, a node level
 * with each plate, and a branch from every piece to what it led to. At rest
 * every branch is pencil. The lineage of the plate you touch is inked in,
 * and turns to your own ink where it reaches something you made.
 */
export default function MuseumTree({ pieces, lanes, ys, width, height, active, lineage }) {
  if (!width) return <svg className="museum-tree" aria-hidden="true" />;
  const left = Math.min(36, width * 0.16);
  const right = Math.min(64, width * 0.2);
  const xOf = room => (lanes.length === 1 ? width / 2 : left + lanes.indexOf(room || '') * (width - left - right) / (lanes.length - 1));
  const at = Object.fromEntries(pieces.map(piece => [piece.accession, { x: xOf(piece.room), y: ys[piece.accession] }]));
  const inked = (from, to) => active && lineage.has(from) && lineage.has(to);
  const branches = pieces.flatMap(piece => piece.ledTo.filter(to => at[to]?.y != null).map(to => {
    const from = at[piece.accession];
    const end = at[to];
    const blocked = pieces.some(other => ![piece.accession, to].includes(other.accession) && at[other.accession].x === from.x && between(at[other.accession].y, from.y, end.y));
    return { from: piece.accession, to, own: pieces.find(other => other.accession === to).own, d: branchPath(from, end, blocked) };
  }));

  return (
    <svg className="museum-tree" aria-hidden="true" width={width} height={height}>
      {lanes.map(room => (
        <g key={room || 'none'}>
          <line className="museum-tree__guide" x1={xOf(room)} x2={xOf(room)} y1={30} y2={height} />
          {room && width >= 200 ? <text className="museum-tree__room" x={xOf(room)} y={16}>{room}</text> : null}
        </g>
      ))}
      {branches.map(({ from, to, own, d }) => (inked(from, to)
        ? <path key={`${active}:${from}>${to}`} className={`museum-tree__branch is-inked${own ? ' is-own' : ''}`} d={d} pathLength="1" />
        : <path key={`${from}>${to}`} className="museum-tree__branch" d={d} />))}
      {pieces.filter(piece => at[piece.accession].y != null).map(piece => (
        <circle
          key={piece.accession}
          className={`museum-tree__node${piece.own ? ' is-own' : ''}${active && lineage.has(piece.accession) ? ' is-inked' : ''}`}
          cx={at[piece.accession].x}
          cy={at[piece.accession].y}
          r={piece.accession === active ? 7 : 5.5}
        />
      ))}
    </svg>
  );
}
