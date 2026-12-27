/* Closing an account takes down everything it put up for others to read:
   shared copies go, pages and collections turn private, lent books come back. */
const { everyReader } = require('../models/tenant');
const SHARED_COPIES = ['ForumPost', 'ForumReader', 'SharedEdition', 'SharedQuestion', 'SharedNotebook', 'SharedConcept'];

const takeSharesDown = ({ models, userId }) => Promise.all([
  ...SHARED_COPIES.map(name => models[name].deleteMany({ userId })),
  everyReader(models.ForumPost.updateMany({
    $or: [{ 'replies.userId': userId }, { voters: userId }, { 'reports.userId': userId }]
  }, { $pull: { replies: { userId }, voters: userId, reports: { userId } } })),
  models.Museum.updateOne({ userId, open: true }, { $set: { open: false } }),
  models.WikiPage.updateMany({ userId, visibility: { $ne: 'private' } }, { $set: { visibility: 'private' } }),
  models.WikiSharedCollection.updateMany({ userId, visibility: { $ne: 'private' } }, { $set: { visibility: 'private' } }),
  models.Article.updateMany({ userId, lentAs: { $gt: '' } }, { $set: { lentAs: '' } })
]);

module.exports = { takeSharesDown };
