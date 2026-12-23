import { readingSections } from '../components/library/LibraryLinks';
import { NOEIS_SURFACE_DEFINITIONS } from './noeisSurfaceDefinitions';
import { KEPT_HREF, feedPlaces } from '../pages/libraryPlacesModel';
import { rankFeedTopics } from '../pages/feedModel';

const clean = (value = '') => String(value || '').replace(/\s+/g, ' ').trim();

const PLACES = Object.freeze([
  ...Object.values(readingSections).map(({ id, label }) => ({ id: 'place.' + id, label, path: '/library#' + id })),
  { id: 'place.kept', label: 'Kept', path: KEPT_HREF }
]);

export const buildPaletteDestinations = ({ folders = [], articles = [] } = {}) => {
  const surfaces = NOEIS_SURFACE_DEFINITIONS
    .filter(definition => definition.navigationGroup)
    .map(definition => ({
      id: definition.id,
      label: clean(definition.name),
      path: clean(definition.route),
      kind: 'surface'
    }))
    .filter(row => row.label && row.path);

  /* A screened folder is offered under its own name and only while something
     is open in it. rankFeedTopics already drops the empty and the procedural,
     so silence here is inherited rather than re-implemented. */
  const topics = feedPlaces(rankFeedTopics(folders, articles)).map(topic => ({
    id: `topic.${topic.id}`,
    label: topic.name,
    path: topic.href,
    kind: 'topic'
  }));

  const rows = [...surfaces, ...PLACES.map(place => ({ ...place, kind: 'place' })), ...topics];

  // A destination offered twice is a destination the reader has to choose
  // between for no reason.
  const seen = new Set();
  return rows.filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
};
