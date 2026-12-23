const { fetchPublicText } = require('../lib/publicUrlFetch');
const { webUrl, escapeHtml, image, link, postCard, statusId } = require('./articleMedia');

const tweetUrl = id => 'https://x.com/i/status/' + id;
const unavailable = () => Object.assign(new Error('This X post could not be read. Try saving the open thread with the browser extension.'), { statusCode: 422 });

const articleBody = async (article, read) => {
  const { blocks, entityMap = [] } = article.content;
  const entities = new Map(entityMap.map(({ key, value }) => [String(key), value]));
  const media = new Map((article.media_entities || []).map(m => [String(m.media_id), m.media_info]));
  const figure = info => image(webUrl(info?.original_img_url), '', info?.original_img_width, info?.original_img_height);
  // A long read can reference the same post many times. Fetch each public
  // ID once, with three workers sharing the original deadline. Keep a link
  // when an embed is private, removed or slow.
  const ids = new Set(entityMap.map(({ value }) => value?.data?.tweetId).filter(id => /^\d+$/.test(id)));
  const cards = new Map();
  const pending = [...ids].slice(0, 24).values();
  const worker = async () => {
    for (const key of pending) {
      const tweet = await read(key).catch(() => null);
      if (tweet?.text || tweet?.media?.all?.length) cards.set(key, tweetCard(tweet));
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, ids.size) }, worker));
  const body = blocks.map(block => {
    if (block.type === 'atomic') {
      const data = entities.get(String(block.entityRanges?.[0]?.key))?.data;
      if (data?.tweetId && /^\d+$/.test(data.tweetId)) return cards.get(data.tweetId) || postCard(tweetUrl(data.tweetId), '');
      return (data?.mediaItems || []).map(item => figure(media.get(String(item.mediaId)))).join('');
    }
    const tag = { 'header-two': 'h2', 'header-three': 'h3', blockquote: 'blockquote' }[block.type] || 'p';
    return `<${tag}>${escapeHtml(block.text)}</${tag}>`;
  }).join('\n');
  return figure(article.cover_media?.media_info) + body;
};

const tweetCard = post => {
  const author = post.author;
  const avatar = image(webUrl(author.avatar_url), '', 40, 40);
  const media = (post.media?.all || []).map(item => {
    const src = webUrl(item.url);
    if (!src) return '';
    if (item.type === 'photo') return image(src, item.altText, item.width, item.height);
    return `<video controls preload="none" poster="${escapeHtml(webUrl(item.thumbnail_url))}" src="${escapeHtml(src)}"></video>`;
  }).join('');
  const credit = `<div>${avatar}<strong>${escapeHtml(author.name)}</strong> @${escapeHtml(author.screen_name)}</div>`;
  return postCard(tweetUrl(post.id), credit + '<p>' + escapeHtml(post.text).replace(/\n/g, '<br>') + '</p>' + media +
    '<time>' + escapeHtml(post.created_at) + '</time>');
};

// Only the public numeric status ID goes to the renderer. Walk back through
// same-author replies when the saved link points into a thread.
const readStatus = async ({ url, fetchImpl, lookup }) => {
  const id = statusId(url);
  const deadline = Date.now() + 12000;
  const read = async key => {
    if (!/^\d{1,24}$/.test(key) || Date.now() >= deadline) throw unavailable();
    const result = await fetchPublicText({
      url: 'https://api.fxtwitter.com/status/' + key, fetchImpl, lookup, deadlineMs: Math.max(1, deadline - Date.now()),
      accept: 'application/json', contentTypePattern: /application\/json/, subject: 'That public post'
    });
    const { tweet } = JSON.parse(String(result.text));
    if (!tweet?.author || tweet.author.protected || String(tweet.id) !== String(key)) throw unavailable();
    return tweet;
  };
  let post;
  try { post = await read(id); } catch { throw unavailable(); }
  const title = post.article?.title || post.author.name + ' on X';
  if (post.article?.content?.blocks?.some(block => block.text?.trim())) {
    return { url, title, html: await articleBody(post.article, read) };
  }
  if (!post.text && !post.media?.all?.length) throw unavailable();
  const thread = [tweetCard(post)];
  const seen = new Set([id]);
  let parent = post.replying_to_status;
  while (Date.now() < deadline && /^\d+$/.test(parent) && !seen.has(parent) && seen.size < 12) {
    const previous = await read(parent).catch(() => null);
    if (!previous || !post.author.id || previous.author.id !== post.author.id) break;
    seen.add(parent);
    thread.unshift(tweetCard(previous));
    parent = previous.replying_to_status;
  }
  if (parent && !seen.has(parent) && /^\d+$/.test(parent)) thread.unshift(link(tweetUrl(parent), 'Earlier post on X'));
  return { url, title, html: thread.join('\n') };
};

const xError = (url, text) => Boolean(statusId(url) && text?.length < 2500 &&
  /^(?:X\s*)?(?:JavaScript is not available\b|Something went wrong[\s.!,]+(?:Try reloading|Reload))|Please enable JavaScript or switch to a supported browser/i.test(
    text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()));

module.exports = { readStatus, xError, unavailable };
