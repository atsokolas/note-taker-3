// New briefs ask for quoted titles. Earlier issues also say "You saved
// Title and ..." without quotes. Never substring-search a reader's library.
const mentions = why => {
  const pattern = /[“"]([^”"\n]+)[”"]|\b(?:saved|kept|keep|finished|highlighted|read|notes on|connects to|companion to|counterpoint to|build on)\s+([^“”".?!,:;\n]+?)(?=\s+(?:and|but|because|when|which)\b|[.?!,:;]|$)/gi;
  const titles = [];
  for (const match of String(why || '').matchAll(pattern)) {
    const title = (match[1] || match[2]).trim();
    if (title && (match[1] || /^\p{Lu}.*\s\S/u.test(title))) titles.push(title);
  }
  return titles;
};

// One owner-scoped, indexed lookup for all the full issues on a page. Return
// only unique matches. This enrichment never runs on shared or agent reads.
async function editionReferences(Article, req, issues) {
  if (req.agentToken || req.authInfo?.tokenSource === 'agent-token' || req.personalAgent) return;
  const byItem = new Map();
  const titles = new Set();
  for (const issue of issues) {
    for (const item of issue.items || []) {
      if (!item.why) continue;
      const names = mentions(item.why);
      if (names.length) byItem.set(item, names);
      names.forEach(title => titles.add(title));
      if (titles.size > 500) return;
    }
  }
  if (!titles.size) return;
  try {
    const matches = await Article.aggregate([
      { $match: { userId: Article.castObject({ userId: req.user.id }).userId, title: { $in: [...titles] } } },
      { $group: { _id: '$title', articleId: { $first: '$_id' }, count: { $sum: 1 } } },
      { $match: { count: 1 } }
    ]);
    const ids = new Map(matches.map(row => [row._id, String(row.articleId)]));
    const references = new Map();
    for (const [item, names] of byItem) {
      const found = names.filter(title => ids.has(title)).map(title => ({ title, articleId: ids.get(title) }));
      if (found.length) references.set(item, found);
    }
    return references;
  } catch (_) {
    // Library unavailable. The filed reason still reads correctly as plain text.
    return undefined;
  }
}

module.exports = { editionReferences };
