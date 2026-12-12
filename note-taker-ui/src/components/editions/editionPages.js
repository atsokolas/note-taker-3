import { getEdition, listEditions } from '../../api/editions';
import { getEditionScope } from '../../system/authScopedSnapshotCache';
import { prepareRequest, takePrepared } from '../../utils/cache';

const pageKey = id => `editions:first-page:${getEditionScope()}:${id || ''}`;
const load = id => id ? getEdition(id) : listEditions({ limit: 500, open: 'newest' });

// Only the stand or the requested issue. A source belongs to its cancellable reader.
export const prepareEditions = id => prepareRequest(pageKey(id), () => load(id));
export const readEditions = id => takePrepared(pageKey(id)) || load(id);
