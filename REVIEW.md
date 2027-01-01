# Review instructions

Failure in Noeis means one reader sees or changes another reader's library, or an agent's words pass as the reader's own. Either is always Important.

- A query or route that can reach a record without the reader's id in its filter is Important, even when the tenant guard in `server/models/tenant.js` would log it.
- Agent writes stay in pencil until the reader inks them. A path that lets an agent write ink is Important.
- Something a reader sets or writes must sync across their devices; state kept in one browser only is a bug.
- A claim about behavior needs a file and a line as evidence.
- If a bug is part of a pattern, say so, so every case gets fixed.
- Skip lockfiles, build output and anything CI already checks.
- Style and naming are a Nit. Report five of those at most.
