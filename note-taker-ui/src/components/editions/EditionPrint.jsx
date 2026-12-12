import React, { useId } from 'react';
import { coverArt } from '../coverArt';

/* A paper is a series. Its title picks the subject and a family of inks,
   then each issue changes the time of day, reflections and details. */
const scenes = {
  railway: /^(weekend|train|trains|rail|railway|transit|transport|journey|supply|logistics|industry|shipping)$/,
  observatory: /^(ai|agents?|astronomy|science|space|physics|research|technology|tech|systems?|software|computing|data|models?)$/,
  river: /^(underneath|river|field|nature|forest|gardens?|sidewalk|health|medicine|ecology|earth|climate|food|biology|wildlife)$/,
  harbor: /^(sea|boats?|sail|sailing|ports?|ocean|water|global|trade|coast|islands?|world|international|foreign|relations|geopolitics)$/,
  skyline: /^(city|cities|streets?|public|housing|urban|design|architecture|policy|politics|money|finance|financial|markets?|economy|business|capital|investing)$/,
  balloons: /^(arts?|film|poetry|theatre|music|books?|literature|reading|writing|travel|culture|painting|learning|history|ideas|education)$/,
};
// Sky, horizon, glow, paper, accent, foreground, distant ridge, near ridge.
const inks = [
  ['#163f75', '#5089ad', '#ffaf79', '#fff2ca', '#f0512c', '#0a2448', '#315484', '#193964'],
  ['#101e47', '#3a6396', '#e5a499', '#fff2bd', '#ff8051', '#091936', '#364c79', '#182e56'],
  ['#e88355', '#ffc27a', '#ffe1a3', '#fff2c9', '#f35123', '#092f3b', '#b55240', '#467263'],
  ['#13858e', '#73c4be', '#fcdcaa', '#fff4cf', '#ef4b2c', '#0c3446', '#5b91a0', '#276575'],
  ['#532f62', '#ce6872', '#ffad64', '#fff3b5', '#ef6951', '#231f43', '#914667', '#483758'],
  ['#38659a', '#99c5d0', '#fdd3a2', '#fff1ce', '#c9372d', '#153749', '#8389aa', '#366572'],
];

export const editionArtwork = (title, number) => {
  const { words, hash, flecks, x, y } = coverArt(title || 'weekend');
  const subjects = Object.keys(scenes);
  // Follow title order. In “public space”, for example, public takes
  // precedence over the astronomical sense of space.
  const topic = words.find(word => subjects.some(key => scenes[key].test(word)));
  const scene = subjects.find(key => scenes[key].test(topic)) || subjects[hash % subjects.length];
  const issue = Math.max(1, Math.floor(Number(number) || 1));
  const home = subjects.indexOf(scene);
  const tones = [home, home, (home + 1 + hash % (inks.length - 1)) % inks.length, home];
  const palette = tones[(issue - 1) % tones.length];
  // Space consecutive issues by a golden turn, without a short repeating cycle.
  const phase = Math.floor(113 * ((x + issue * (Math.sqrt(5) - 1) / 2) % 1));
  return { scene, palette, phase, flecks, x, y };
};

const Pines = ({ x, y, count, height, spacing, fill }) => (
  <g fill={fill}>
    {Array.from({ length: count }, (_, i) => (
      <path key={i} d="M0 0l-6 29 3 -3 -8 23 5 -3 -9 24 7 -3 -11 28 16 -4 1 11h4l1 -11 16 4 -11 -28 7 3 -9 -24 5 3 -8 -23 3 3z"
        transform={`translate(${x + i * spacing} ${y}) scale(${height * (0.64 + Math.cos(i * 12.1) * .36) / 100}) translate(0 -100)`} />
    ))}
  </g>
);

function NightTrain({ ink, light, accent }) {
  return (
    <>
      <g fill={ink}>
        <path d="M0 218h600v14H0z" />
        {Array.from({ length: 10 }, (_, i) => (
          <path key={i} transform={`translate(${i * 60} 230)`} d="M0 108V0h60v108h-5V36C55 -1 5 -1 5 36v72Z" />
        ))}
      </g>
      <path d="M0 222h600" stroke={light} opacity=".7" />
      <g className="edition-print__train">
        <path d="M0 218v-26H365q20 0 41 25z" fill={accent} />
        <path d="M0 197h382l10 7H0z" fill={light} />
        <path d="M0 213h400l4 4H0zM373 196h10l9 8h-11z" fill={ink} />
        {Array.from({ length: 3 }, (_, i) => (
          <g key={i} transform={`translate(${i * 122} 0)`} fill={ink}>
            <path d="M0 192h5v26H0zm16 -3h77v3H16z" />
            {Array.from({ length: 7 }, (_, j) => <rect key={j} x={10 + j * 16} y="197" width="11" height="7" rx="1" />)}
          </g>
        ))}
        <circle cx="392" cy="209" r="2.8" fill={light} />
      </g>
      <path d="M0 184h57l53 67 99 40 43 49H0zm600 9-54 15-24 31-86 51-50 50h214Z" fill={ink} />
      <Pines fill={ink} x={-8} y={215} count={9} spacing={12} height={123} />
      <Pines fill={ink} x={481} y={255} count={12} spacing={11} height={91} />
      <Pines fill={ink} x={545} y={233} count={6} spacing={10} height={115} />
    </>
  );
}

function Observatory({ light, ink, accent }) {
  return (
    <>
      <path fill={ink} d="M0 240l53 9 80 33 65 -12 102 -53 22 -28 125 -6 77 44 76 6v107H0Z" />
      <path d="M286 226l40 -42h109l84 42 -79 -19 -67 6 -49 -5Z" fill="#3b689c" />
      <g transform="translate(390 172)">
        <path fill={light} d="M-75 20v-27h24a51 51 0 0 1 102 0v27Z" />
        <path fill="#7e9ab6" d="M-25 -51Q-7 -33 -19 -8h-30q0 -27 24 -43M-6 -57A51 51 0 0 1 51 -7H6Q14 -42 -6 -57Z" />
        <path d="M-13 -57Q3 -35 -8 -8M-55 -7H54M-59 -4H55M-47 -20H47" fill="none" stroke={ink} strokeWidth="2" />
        <path d="M-22 -44l-30 -28 -7 8 34 30zM-39 -6h90v26h-90z" fill={ink} />
        {Array.from({ length: 6 }, (_, i) => <rect key={i} fill={i % 2 ? accent : light} x={-30 + i * 14} width="6" height="12" />)}
        <path d="M-86 11h-50l-20 17h70z" fill={accent} />
      </g>
      <Pines fill={ink} x={0} y={300} count={10} spacing={12} height={129} />
      <Pines fill={ink} x={490} y={265} count={11} spacing={11} height={89} />
      <path fill={light} d="M346 209q92 2 14 19t-88 37q-4 17 106 32t88 43h-80q25 -21 -75 -37T229 262q21 -24 116 -37t1 -16Z" />
    </>
  );
}

function Harbor({ light, ink, accent, near, phase }) {
  return (
    <>
      <path fill={near} d="M0 149l68 24 41 11 23 17 22 5H0zm600-29-75 38-14 24-60 24h149z" />
      <g transform="translate(437 64)">
        <path fill={light} d="M-14 142l6-108H9l10 108zM-51 121h55v21h-55z" />
        <path fill={accent} d="M-12 98l1-22h23l2 22zm2-43 1-19H9l2 19zm-48 66 17-16h32v16z" />
        <path fill={ink} d="M-16 34h31v5h-31zM-12 15h24L1 3V-7h-2V3zM-40 129h7v13h-7zM-91 149l23-11 42-5 23 6 24-8 26 5 47 13z" />
        <path stroke={ink} strokeWidth="3" fill={light} d="M-8 32V16H8v16ZM1 48v6m0 8v6m0 17v6m0 21v7" />
        <path fill={light} opacity=".42" d="M-8 21-193 1v43L-8 27Z" />
      </g>
      <g transform={`translate(${144 + phase} 259)`}>
        <path fill={light} d="M-47-9Q-7-40-3-86v77Z" />
        <path fill={accent} d="M2-72Q34-51 35-9H2Z" />
        <path fill={ink} d="M-55-6h100l-14 10h-70zM-2-89h2v84h-2z" />
        <path stroke={light} strokeWidth="3" d="M-35 9h59m-39 7h33m-22 7h16" />
      </g>
      <path fill={ink} d="M0 226l39 27 26 7 24 39 71 12 86 29H0zm600 9-55 16-24 37-62 9-60 43h201Z" />
    </>
  );
}

function Skyline({ light, ink, accent, near, stripes, phase }) {
  return (
    <>
      <path fill={near} d="M0 197v-56h23v-30h34v30h29v-16h36v38h62v-23h32v-22h19v42h26v-31h36v24h29V96h26v56h94v-20h32v16h34v-25h42V81h33v65h25v61H0Z" />
      {[85, 57, 104, 69, 49, 74, 104, 151, 112, 52, 82, 118].map((height, i) => (
        <g key={i} transform={`translate(${50 * i} 211) scale(1 -1)`}>
          <path fill={ink} d={`M0 0v${height}h9v8h26v-8h8V0Z`} />
          <path fill={near} d={`M43 0v${height}l7-5V0z`} />
          <path fill={stripes} d={`M43 0v${height}l7-5V0z`} />
          {height > 100 && <path fill={ink} d={`M15 ${height}v18h6l1 23 2-23h5v-18z`} />}
          {Array.from({ length: 5 }, (_, floor) => (
            <path key={floor} d={`M6 ${height-8-floor*9}h32`} stroke={light} strokeWidth="3"
              strokeDasharray="3 5 3 5 3 5 3 5" opacity={(phase + 7*i + floor) % 4 === 0 ? 1 : .28} />
          ))}
          <path d="M4 -9h38m-33 -6h30m-16 -6h12" stroke={light} strokeWidth="2" />
        </g>
      ))}
      <path fill={ink} d="M0 235h600v105h-28v-21c0-84-160-84-160 0v21h-32v-21c0-84-160-84-160 0v21h-32v-21c0-84-160-84-160 0v21H0Z" />
      <path d="M0 241H600M0 229H600" stroke={light} strokeWidth="2" />
      <path d="M0 231H600" stroke={ink} strokeWidth="8" strokeDasharray="2 8" />
      <g transform={`translate(${162 + phase} 207)`}>
        <path d="M0 28V8Q0 0 8 0h89q8 0 8 8v20Z" fill={accent} />
        <path d="M5 12h95" stroke={light} strokeWidth="10" strokeDasharray="7 4" />
        <path d="M0 21h105" stroke={ink} strokeWidth="2" />
      </g>
    </>
  );
}

function Balloons({ light, ink, accent, near, phase }) {
  return (
    <>
      <path fill={near} d="M0 192q213 88 388 21t212-31v158H0Z" />
      <path fill={ink} d="M0 183q261 19 399 157H0ZM600 236q-229-8-438 104h438Z" />
      {Array.from({ length: 10 }, (_, i) => <path key={i} fill="none" stroke={light} strokeWidth="2"
        d={`M600 245Q${500+i*11} 237 ${190+i*41} 340`} />)}
      <Pines x={-8} y={247} count={11} spacing={12} height={100} fill={ink} />
      {[[372 + phase / 3, 98, 1], [151, 144 + phase / 4, .54], [286, 152, .3]].map(([x,y,k]) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${k})`}>
          <path fill={accent} d="M-12 59C-116-79 113-79 12 59Z" />
          <path fill={light} d="M-7 59Q-49-41 0-44Q49-41 7 59Z" />
          <path fill={accent} d="M-3 59Q-14-39 0-44Q14-39 3 59Z" />
          <path fill={ink} d="M-11 57h22v5h-22zm4 16H7l-1 9H-6Z" />
          <path stroke={ink} strokeWidth="2" d="M-10 60l5 15m15-15L5 75" />
        </g>
      ))}
    </>
  );
}

export default function EditionPrint({ profile = 'weekend', number = 1 }) {
  const id = useId().replace(/:/g, '');
  const { scene, palette, phase, flecks, x, y } = editionArtwork(profile, number);
  const [sky, mist, glow, light, accent, ink, far, near] = inks[palette];
  const sun = 110 + phase;
  const ridge = `translate(${-145 * x} 205) scale(1.25 ${.68 + y * .56}) translate(0 -205)`;
  const stripes = `url(#${id}hatch)`;
  const mountains = 'M0 131l62 26 53 -21 55 27 62 -38 24 7 60 -48 23 21 16 -5 58 45 32 -13 52 18 60 -59 43 20v96H0Z';
  return (
    <svg viewBox="0 0 600 340" aria-hidden="true" focusable="false" className={`edition-print edition-print--${scene}`} preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor={sky} /><stop offset=".36" stopColor={mist} /><stop offset=".58" stopColor={glow} />
          <stop offset="1" stopColor="#519799" />
        </linearGradient>
        <pattern id={id + 'hatch'} patternUnits="userSpaceOnUse" width="5" height="5">
          <path d="M0 0H5" stroke={ink} strokeWidth="1.4" opacity=".38" />
        </pattern>
        <pattern id={id + 'grain'} width="130" height="117" patternUnits="userSpaceOnUse">
          <filter id={id + 'noise'}><feTurbulence type="fractalNoise" baseFrequency=".64" numOctaves="3" stitchTiles="stitch" /></filter>
          <path d="M0 0H130V117H0Z" filter={`url(#${id}noise)`} />
        </pattern>
      </defs>
      <path d="M0 0H600V340H0Z" fill={`url(#${id})`} />
      <circle cx={sun} cy={78 + y * 39} r={(scene === 'river' ? 55 : 36) + x * 19} fill={light} />
      <path d={flecks} transform="scale(3 .92)" stroke={light} strokeLinecap="round" strokeWidth="2" opacity=".76" />
      {palette < 2 || palette === 4 ? (
        <g fill={light}>
          {Array.from({ length: 77 }, (_, i) => (
            <circle key={i} cx={(phase + i * 151.4 + i * i * 5.25) % 600} cy={((i + 12) * 74.025) % 116} r={i % 4 === 0 ? 1.35 : .7} />
          ))}
          <path className="edition-print__star" d="M432 68L547 16 435 71l-3 8-2 -7-8 -2 8 -2 2 -9z" />
        </g>
      ) : null}
      <path transform={`translate(0 ${y * 44 - 24})`} d="M0 82h113l-41 4 70 6H0zm101 26h148l-98 4zm212 -41h158l-70 3zm102 13h185v9h-42l-18 -5Z" fill={light} opacity=".68" />
      <g transform={ridge}>
        <path d={mountains} fill={far} />
        <path d="M185 159l47 -34 24 7 60 -48 23 21 16 -5 58 45 -51 -25 -4 8 -42 -34 -16 30 -4 -12 -39 33 -20 -10zM511 140l46 -49 43 20 -35 -7 -2 13 -9 -9Z" fill={light} opacity=".89" />
        <path d={mountains} fill={stripes} />
      </g>
      <path d="M0 112l70 38 31 -5 90 34 38 -10 39 18 116 -30 53 4 102 -36 61 14v82H0Z" fill={near} />
      <path d="M0 205h600v135H0Z" fill={mist} />
      {Array.from({ length: 41 }, (_, i) => (
        <path key={i} d={`M${(phase + i * 121.7) % 531} ${206 + i * 3.3}h${21 + i % 7 * 26}`} stroke={i % 3 === 0 ? ink : light} opacity=".7" strokeWidth={1 + (i % 3)} />
      ))}
      <g transform={x < .5 ? 'translate(600 0) scale(-1 1)' : undefined}>
        {scene === 'harbor' && <Harbor {...{ light, ink, accent, near, phase }} />}
        {scene === 'skyline' && <Skyline {...{ light, ink, accent, near, stripes, phase }} />}
        {scene === 'balloons' && <Balloons {...{ light, ink, accent, near, phase }} />}
        {scene === 'railway' && <NightTrain {...{ ink, light, accent }} />}
        {scene === 'observatory' && <Observatory {...{ ink, light, accent }} />}
        {scene === 'river' && (
          <>
            <path fill={ink} d="M0 182l205 31 -92 17 173 23 -68 33 214 54H0zm600 -8-176 34 60 13 -129 18 63 30 -65 17 147 54h100Z" />
            <Pines x={-10} y={219} count={16} spacing={11} height={139} fill={ink} />
            <Pines x={430} y={242} count={17} spacing={12} height={152} fill={ink} />
            <path d="M240 232q44 14 87 -1l-9 7h-66z" fill="#db3925" />
            <path d="M279 235l8 -13 7 13M270 231l37 12" stroke={ink} fill={ink} strokeWidth="2" />
            <circle cx="287" cy="222" r="3.5" fill={ink} />
          </>
        )}
      </g>
      <path d="M0 0H600V340H0Z" fill={`url(#${id}grain)`} opacity=".23" />
    </svg>
  );
}
