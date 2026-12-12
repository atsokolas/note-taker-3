import React from 'react';
import { coverArt } from '../coverArt';

const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join(' ');
const ray = (x, y, angle, from, to) => {
  const point = r => [x + r * Math.sin(angle), y + r * Math.cos(angle)].map(v => v.toFixed(1)).join(' ');
  return `M${point(from)}L${point(to)}`;
};
const sun = (x, y, r) => <g fill="var(--foil)">
  <circle cx={x} cy={y} r={r} />
  <path fill="none" stroke="var(--foil)" strokeWidth=".75"
    d={repeat(60, i => ray(x, y, i * Math.PI / 30, r + 3, r + (i % 2 ? 8 : 14)))} />
</g>;
const stars = <path fill="var(--foil)" d="M37 35l2 8 7 2-7 2-2 8-2-8-7-2 7-2zM167 9l1 6 6 1-6 2-1 6-2-6-6-2 6-1zM60 9l1 4 5 1-5 1-1 4-1-4-4-1 4-1zM144 49l1 4 4 1-4 1-1 4-1-4-4-1 4-1z" />;
const waves = <path fill="none" stroke="var(--foil)" strokeWidth="1.2"
  d={repeat(13, i => `M-16 ${85 + 5 * i}q30 -18 64 0t64 0 64 0 64 0`)} />;
const facets = repeat(7, i => {
  const x = 49 - 7 * i;
  return `M0 ${-1 - 4 * i}L${x} -29 0 ${-57 + 4 * i} ${-x} -29Z`;
});

// Cloth, foil and a second ink travel together to keep fine lines legible.
const navy = ['#142f60', '#f7ce83', '#e56444'];
const vermilion = ['#a93725', '#ffe1a4', '#152e46'];
const spruce = ['#13524e', '#f2d59a', '#ee9263'];
const plum = ['#563851', '#f8d59e', '#ed8564'];
const slate = ['#1f4358', '#ffdc92', '#da7859'];
const cobalt = ['#274292', '#ffda96', '#f48564'];
const charcoal = ['#352f36', '#ffcf80', '#b7553c'];
const marine = ['#194d62', '#f9da93', '#f4805e'];
const claret = ['#792939', '#ffdda2', '#ed8455'];
const cypress = ['#214633', '#f1d98f', '#de8461'];
const violet = ['#443472', '#ffdfad', '#eb8279'];
const umber = ['#743b23', '#ffe0a6', '#e68a4f'];

const blocks = [
  {
    words: /^(space|orbit|star|sky|skies|cosmos|planet|time|moon|universe|galaxy|galaxies|astronomy|cosmic)s?$/,
    inks: [violet, navy, claret, slate, cobalt, charcoal, spruce],
    print: ({ x, y }) => <>
      {stars}
      <circle cx="104" cy="71" r={36 + 18 * y} fill="var(--accent)" />
      <path stroke="var(--cloth)" d={repeat(23, i => `M${105 + i * 2} 19v104`)} />
      <g transform={`rotate(${-45 + 90 * x} 104 71)`} fill="none" stroke="var(--foil)">
        {[22, 29, 40, 60].map(r => <ellipse key={r} cx="104" cy="71" rx={85 + 10 * y} ry={r} />)}
        <circle cx="24" cy="86" r="7" fill="var(--foil)" />
        <circle cx="177" cy="34" r="5" fill="var(--foil)" />
      </g>
    </>
  },
  {
    words: /^(seeing|look|looking|vision|light|watch|watching|mind|sight|attention|perception|thinking|thought|psychology)s?$/,
    inks: [vermilion, navy, spruce, umber, plum, claret, cobalt],
    print: ({ x, y }) => <>
      <path stroke="var(--foil)" strokeWidth="1.2" d={repeat(92, i => ray(103, 72, Math.PI * i / 46, 26, i % 2 ? 69 : 60))} />
      <path fill="var(--foil)" stroke="var(--accent)" strokeWidth="4" d="M12 72Q103 -11 194 72Q103 155 12 72Z" />
      <g transform={`translate(${(x - .5) * 36} 0) rotate(${y * 75 - 30} 103 72)`}>
        <circle fill="var(--accent)" cx="103" cy="72" r="36" />
        <path stroke="var(--foil)" d={repeat(48, i => ray(103, 72, Math.PI * i / 24, 23, i % 2 ? 32 : 35))} />
        <circle fill="var(--cloth)" cx="103" cy="72" r={12 + y * 10} />
        <circle fill="var(--foil)" cx="111" cy="64" r="6" />
      </g>
    </>
  },
  {
    words: /^(mountain|climb|climbing|highland|peak|earth|hill|rock|ice|snow|summit|glacier|alpine|valley|wilderness)s?$/,
    inks: [spruce, claret, slate, violet, cypress, cobalt, umber],
    print: ({ x, y }) => <>
      {sun(118 + x * 45, 34 + y * 19, 16 + y * 10)}
      <path fill="var(--accent)" d="M0 99 36 58 72 96 104 120H0zM120 108 169 63 205 96V134Z" />
      <path fill="var(--foil)" d="M-5 149 84 18 134 90 152 70 210 146Z" />
      <path fill="var(--cloth)" d="M84 20 78 64 68 86 78 77 40 141 180 149 151 70 130 103 133 92 108 58 109 73 99 68 102 81Z" />
      <path fill="none" stroke="var(--foil)" strokeWidth="1.4" d={repeat(12, i => `M${73 + i * 2} ${90 + i * 3}l27 42 -4 5M${154 + i * 2} ${81 + i * 4}l-38 60`)} />
      <path fill="var(--cloth)" d="M0 100q21 4 68 22t132 -23v50H0Z" />
      <path fill="none" stroke="var(--foil)" d={repeat(7, i => `M0 ${100 + i * 4}q21 4 68 22t132 -23`)} />
    </>
  },
  {
    words: /^(field|garden|gardening|plant|leaf|leaves|nature|tree|wood|forest|seed|flower|botany|root|grass|wild|rose)s?$/,
    inks: [claret, cobalt, umber, marine, cypress, plum, spruce],
    print: ({ x, y }) => <>
      {stars}
      {[0, 1].map(side => <g key={side} transform={side ? 'translate(206 0) scale(-1 1)' : undefined}>
        <path stroke="var(--foil)" fill="none" strokeWidth="2" d="M110 147Q48 109 66 25" />
        {Array.from({ length: 6 }, (_, i) => <g key={i} transform={`translate(${64 + i * i * .86} ${32 + i * 17}) rotate(${-i * 6 + 24 * x - 12}) scale(${.77 + y * .28})`}>
          <path fill="var(--foil)" d="M0 12Q-26 10 -25 -16Q-4 -11 0 12M0 8Q1 -15 16 -22Q21 -5 0 8" />
          <path stroke="var(--cloth)" d="M-1 12L-20 -10M0 8L13 -15" />
        </g>)}
      </g>)}
      <path fill="var(--accent)" d="M103 119Q97 58 103 10Q110 54 103 119" />
      {[23, 43, 63, 83].map(y => <circle key={y} cx="103" cy={y} r={4 + x * 5} fill="var(--accent)" />)}
    </>
  },
  {
    words: /^(city|cities|town|house|architect|architecture|building|street|urban|room|village|bridge|neighborhood)s?$/,
    inks: [vermilion, cobalt, umber, plum, spruce, claret, slate],
    print: ({ x, y }) => <>
      {sun(29 + x * 120, 29 + y * 19, 15 + x * 9)}
      <path fill="var(--accent)" d="M8 146V88L33 71V62H72V40H118V73H149V48L166 30 184 48V97H211V146Z" />
      <path fill="var(--foil)" d="M27 132V77L45 61 64 77V119H77V48L92 26 107 48V113H119V75Q139 35 159 75V115H182V135Z" />
      <path fill="var(--cloth)" d="M45 61 64 77V135H45ZM92 26 107 48V137H92ZM139 55Q151 56 159 75V140H139ZM0 95H200V141H0Z" />
      <path fill="var(--foil)" d={repeat(7, i => `M${i * 28 + 5} 135V111a13 13 0 0 1 26 0v24h-4v-24a9 9 0 0 0-18 0v24Z`)} />
      <path stroke="var(--foil)" d={repeat(6, i => `M0 ${136 + i * 2}H200`)} />
    </>
  },
  {
    words: /^(skin|body|bodies|touch|memory|memories|human|brain|health|sense|life|lives|heart|medicine|gene|biology|evolution)s?$/,
    inks: [cobalt, claret, slate, plum, cypress, violet, umber],
    print: ({ x, y }) => <>
      <circle cx="102" cy="71" r="54" fill="var(--accent)" />
      <g transform={`rotate(${x * 180} 102 71)`} fill="none" stroke="var(--foil)" strokeWidth="1.3">
        {Array.from({ length: 21 }, (_, i) => <ellipse key={i} cx="102" cy="71" rx={24 + 21 * y} ry="70" transform={`rotate(${i * 8} 102 71)`} />)}
      </g>
      <circle cx="102" cy="71" r="32" fill="var(--cloth)" />
      {sun(102, 71, 10 + x * 8)}
    </>
  },
  {
    words: /^(shadow|night|midnight|dark|darkness|dream|silence|black|sleep|dusk|evening|twilight)s?$/,
    inks: [navy, charcoal, violet, slate, claret, plum, cypress],
    print: ({ x, y }) => <>
      {stars}
      <g transform={`translate(${42 + x * 68} ${32 + y * 16})`}>
        <circle fill="var(--foil)" r="29" />
        <circle fill="var(--cloth)" cx={6 + y * 23} cy="-8" r="27" />
      </g>
      <path fill="var(--accent)" d="M10 147V115L138 57V25H149V57L184 86V149Z" />
      <path stroke="var(--foil)" strokeWidth="1.5" d={repeat(15, i => `M${13 + i * 9} ${116 - i * 4}v90`)} />
      <path fill="var(--cloth)" d="M69 142V105L138 70V144ZM148 138V67L210 104V143Z" />
      <path fill="none" stroke="var(--foil)" strokeWidth="1.4" d={repeat(8, i => `M${67 + i * 8} ${104 + i * 3}l69 -34`)} />
    </>
  },
  {
    words: /^(ocean|river|island|sea|boat|wave|water|coast|sail|sailing|ship|lake|tide|shore|harbor|bay)s?$/,
    inks: [cobalt, umber, navy, claret, violet, spruce, marine],
    print: ({ x, y }) => <>
      <circle cx={55 + x * 92} cy={50 + y * 25} r={33 + y * 17} fill="var(--accent)" />
      <path fill="var(--cloth)" d="M-16 85q30 -18 64 0t64 0 64 0 64 0v66H0Z" />
      {waves}
      <path fill="var(--foil)" transform={`translate(${y * 76 - 18} 0)`} d="M79 11 37 70H79ZM84 30V70H104ZM32 75H107L99 82H39Z" />
    </>
  },
  {
    words: /^(music|song|sound|voice|opera|jazz|piano|symphony|symphonies|rhythm|poem|poetry|lyric|art|language|verse|myth)s?$/,
    inks: [claret, navy, cypress, violet, umber, plum, spruce],
    print: ({ x, y }) => <>
      {stars}
      <circle cx="102" cy="71" r="52" fill="var(--accent)" />
      <circle cx="102" cy="71" r={32 + y * 14} fill="var(--cloth)" stroke="var(--foil)" />
      <path stroke="var(--foil)" strokeWidth="1.3" d={repeat(9, i => `M${78 + i * 6} 19v82m0 -${18 + Math.round(32 * (1 + Math.sin(x * 12 + i)) / 2)}h2`)} />
      <path stroke="var(--foil)" strokeWidth="4" d="M53 25H151M73 99H131" />
      {[0, 1].map(side => <g key={side} transform={side ? 'translate(204 0) scale(-1 1)' : undefined}>
        <path fill="var(--foil)" d="M102 123C39 123 32 78 52 49Q65 29 56 10Q85 22 69 54C48 98 79 109 102 109Z" />
        <path fill="none" stroke="var(--cloth)" strokeWidth="1.6" d="M64 22Q71 31 58 55C37 93 69 116 101 116" />
        <circle cx="51" cy="25" r={3 + x * 4} fill="var(--foil)" />
      </g>)}
      <path fill="var(--foil)" d="M83 120H121L131 131H73Z" />
      <path stroke="var(--foil)" strokeWidth="2" d="M68 135H136" />
    </>
  },
  {
    words: /^(history|histories|ancient|empire|republic|civilization|nation|politics|power|law|justice|democracy|philosophy|economy|economics|finance|capital|wealth|money|market|investor|investing|business)s?$/,
    inks: [cypress, navy, claret, umber, slate, plum, spruce],
    print: ({ x, y }) => <>
      {sun(x < .5 ? 34 + 60 * x : 110 + 60 * x, 26 + 16 * y, 12 + y * 8)}
      <path fill="var(--cloth)" d="M36 38L102 5L200 52H36Z" />
      <path fill="var(--foil)" d="M13 52L102 8L191 52ZM24 56H180V64H24ZM24 120H180V125H24Z" />
      <path stroke="var(--accent)" strokeWidth="3" d="M25 60H179" />
      <path fill="var(--cloth)" d="M34 47L102 15L170 47Z" />
      <path stroke="var(--foil)" strokeWidth="1.5" d={repeat(13, i => ray(102, 47, Math.PI * (0.53 + i * .078), 7, 19))} />
      <path fill="var(--foil)" d={repeat(6, i => `M${29 + i * 26} 66h16v4h-2l2 48h-16l2-48h-2Z`)} />
      <path stroke="var(--cloth)" strokeWidth="1.4" d={repeat(6, i => `M${33 + i * 26} 72v46m4 0V72m4 0v46`)} />
      <path stroke="var(--foil)" strokeWidth="2" d={repeat(4, i => `M${19 - 5 * i} ${128 + i * 4}h${166 + i * 10}`)} />
    </>
  },
  {
    words: /^(math|mathematics|number|geometry|physics|quantum|science|design|technology|invention|machine|algorithm|computer|computing|code|data|programming|software|system|engineering|intelligence|ai|logic|pattern)s?$/,
    inks: [claret, spruce, navy, vermilion, violet, cobalt, charcoal],
    print: ({ x, y }) => <>
      <path stroke="var(--foil)" d={repeat(84, i => ray(102, 71, Math.PI * i / 42, 54, 69))} />
      <g transform={`translate(102 71) rotate(${x * 90 - 45})`}>
        <path fill="var(--accent)" d="M0 0L-51 -29V29L0 58Z" />
        <path fill="var(--foil)" d="M0 0L51 -29L0 -58L-51 -29Z" />
        {[0, 120, 240].map(angle => <g key={angle} transform={`rotate(${angle})`} fill="none">
          <path stroke="var(--foil)" strokeWidth="2" d="M0 0L51 -29L0 -58L-51 -29Z" />
          <path stroke={angle ? 'var(--foil)' : 'var(--cloth)'} strokeWidth="1.3" transform={`scale(${.68 + y * .32})`} d={facets} />
        </g>)}
      </g>
    </>
  },
  {
    words: /^(map|atlas|journey|travel|traveler|voyage|road|explorer|discovery|adventure|world|place|path|route|wayfinding|north|south|east|west)s?$/,
    inks: [umber, cobalt, marine, cypress, plum, claret, charcoal],
    print: ({ x, y }) => <>
      {stars}
      <g transform={`translate(102 71) rotate(${x * 90 - 45})`}>
        <circle r="52" fill="var(--accent)" />
        <circle r="46" fill="var(--cloth)" stroke="var(--foil)" strokeWidth="2" />
        <path stroke="var(--foil)" d={repeat(96, i => ray(0, 0, i * Math.PI / 48, 54, i % 3 ? 58 : 62))} />
        {Array.from({ length: 8 }, (_, i) => <g key={i} transform={`rotate(${45 * i}) scale(${i % 2 ? .38 + .44 * y : 1})`}>
          <path fill="var(--foil)" d="M0 -70L15 -14L0 0L-15 -14Z" />
          <path fill="var(--accent)" d="M0 -64L13 -15L0 -2Z" />
        </g>)}
        <circle r="14" fill="var(--cloth)" stroke="var(--foil)" strokeWidth="2" />
        <circle r="7" fill="var(--foil)" />
      </g>
    </>
  }
];

export function bookArtwork(title) {
  const art = coverArt(title);
  const motif = blocks.find(block => art.words.some(word => block.words.test(word))) || blocks[art.hash % blocks.length];
  const [cloth, foil, accent] = motif.inks[art.hash % motif.inks.length];
  return { motif, art, cloth, foil, accent };
}

export default function BookCover({ title, author, children }) {
  const name = title?.trim().replace(/\s+/g, ' ') || 'Untitled book';
  const { motif, art, cloth, foil, accent } = bookArtwork(name);
  // Leave a long subtitle to the shelf preview and the book heading. Count
  // full-width characters twice when choosing a size for the cover.
  const label = name.length > 70 ? name.split(/:\s+|\s[—–]\s/)[0] || name : name;
  const length = label.replace(/[\p{Script=Han}\p{Script=Hangul}\p{Script=Katakana}\p{Script=Hiragana}]/gu, 'xx').length;
  const [size, lines] = length > 40 ? ['long', 5] : length > 23 ? ['medium', 4] : [undefined, 3];
  return (
    <span className="book-cover" aria-hidden="true" style={{ '--cloth': cloth, '--foil': foil, '--accent': accent }}>
      <span className="book-cover__title" dir="auto" data-length={size}
        style={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lines }}>{label}</span>
      <svg viewBox="0 0 200 142" focusable="false">
        <path d={art.flecks} stroke="var(--foil)" strokeLinecap="round" strokeWidth="1.7" opacity=".62" />
        {motif.print(art)}
      </svg>
      {author ? <span className="book-cover__author" data-author={author}
        style={author.length > 18 ? { letterSpacing: '.03em' } : undefined} /> : null}
      {children}
    </span>
  );
}
