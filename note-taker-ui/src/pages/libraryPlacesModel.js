export const KEPT_HREF = '/library?scope=kept';

export const feedPlaceHref = (id) => (
  `/library?scope=feed&topic=${encodeURIComponent(String(id || '').trim())}`
);

export const feedPlaces = (topics = []) => (Array.isArray(topics) ? topics : [])
  .map((topic) => ({
    id: String(topic?.id || '').trim(),
    name: String(topic?.name || '').replace(/\s+/g, ' ').trim(),
    open: Number.isFinite(Number(topic?.open)) ? Number(topic.open) : null,
    href: feedPlaceHref(topic?.id)
  }))
  .filter((topic) => topic.id && topic.name);
