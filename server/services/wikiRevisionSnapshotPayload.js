const { createHash } = require('node:crypto');
const { gzipSync, gunzipSync } = require('node:zlib');
const { deserialize, serialize, calculateObjectSize } = require('bson');

const SNAPSHOT_PAYLOAD = 'snapshotPayload';
const MAX_SNAPSHOT_BYTES = 16 * 1024 * 1024;
const MIN_SAVINGS_BYTES = 100 * 1024;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

const packSnapshots = (stored, decoded = stored) => {
  if (stored[SNAPSHOT_PAYLOAD] || stored.snapshotPrunedAt || !(decoded.before || decoded.after)) return null;
  const sides = Object.fromEntries(['before', 'after']
    .filter(side => Object.hasOwn(decoded, side))
    .map(side => [side, decoded[side]]));
  const bytes = serialize(sides);
  if (bytes.length > MAX_SNAPSHOT_BYTES) return null;
  const payload = { version: 1, bytes: bytes.length, sha256: digest(bytes), data: gzipSync(bytes, { level: 9 }) };
  const packed = { ...stored, [SNAPSHOT_PAYLOAD]: payload };
  delete packed.snapshotHistoryArchive;
  for (const side of Object.keys(sides)) {
    // Keep the existing existence predicates on before and after valid.
    packed[side] = sides[side] == null ? sides[side] : { packed: true };
  }
  const savedBytes = calculateObjectSize(stored) - calculateObjectSize(packed);
  return savedBytes >= MIN_SAVINGS_BYTES ? { packed, savedBytes } : null;
};

const unpackSnapshots = payload => {
  if (payload?.version !== 1 || !Number.isSafeInteger(payload.bytes)
    || payload.bytes < 5 || payload.bytes > MAX_SNAPSHOT_BYTES) throw new Error('Invalid revision snapshot payload');
  const data = Buffer.isBuffer(payload.data) ? payload.data : payload.data?.value();
  const bytes = gunzipSync(data, { maxOutputLength: MAX_SNAPSHOT_BYTES });
  if (bytes.length !== payload.bytes || digest(bytes) !== payload.sha256) {
    throw new Error('Revision snapshot payload integrity failure');
  }
  return deserialize(bytes, { promoteLongs: false });
};

module.exports = { SNAPSHOT_PAYLOAD, packSnapshots, unpackSnapshots };
