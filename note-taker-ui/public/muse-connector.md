# Noeis for Muse · MCP reference

**Proposed read-only integration · Noeis Wiki MCP 0.5.2 · Streamable HTTP**

Readers can compare exact passages from their private Library with their own notes, see how a source relates to earlier reading, and check a Wiki page against its recorded wording. Each reader connects their own Noeis account. Keep quoted evidence distinct from the reader’s commentary.

| Setting | Value |
| --- | --- |
| Resource and endpoint | `https://www.noeis.io/mcp` |
| Protected resource metadata | [Discover the authorization server](https://www.noeis.io/.well-known/oauth-protected-resource/mcp) |
| Authorization metadata | [Discover the OAuth endpoints](https://www.noeis.io/.well-known/oauth-authorization-server) |
| OAuth grant | Authorization code, PKCE S256, public client |
| Scope requested | `read` only |
| Tool schemas | Call `tools/list` after authorization for current inputs and annotations. |
| Policies | [Privacy](https://www.noeis.io/privacy) · [Terms](https://www.noeis.io/terms) · [Support](https://www.noeis.io/support) |

## Authorization

An unauthenticated request to `/mcp` returns HTTP 401 with a `WWW-Authenticate` challenge advertising `scope="read agent-write"`. The endpoint requires only `read`. Request `scope=read` explicitly for this integration. If the client automatically requests both advertised scopes, choose **Allow reading only** during consent. Verify the issued scope and confirm `connection_info` reports `capabilities.agentWrite` as false before retrieving content.

1. Resolve the issuer and endpoints from the metadata above. Use the exact resource string throughout, without a trailing slash. Use a distinct public client for Muse. Where the issuer advertises `registration_endpoint`, POST JSON to that endpoint (`/oauth/register`) with `client_name`, one to five exact `redirect_uris`, `token_endpoint_auth_method` set to `none`, `response_types` set to `["code"]`, and `grant_types` set to `["authorization_code","refresh_token"]`. Register only the Muse callbacks. Registration returns HTTP 201 with a `client_id` and grants no user access. A dynamic registration expires after 30 days of inactivity.
2. Open the issuer’s `authorization_endpoint` (`/oauth/chatgpt/authorize`) with `response_type=code`, `client_id`, the exact `redirect_uri`, `resource`, `scope=read`, fresh `state`, and an S256 `code_challenge` and `code_challenge_method`. These paths serve multiple client applications. The signed-in reader has ten minutes to approve or deny the request. Check callback `state` and `iss`.
3. Exchange the one-use code within 60 seconds at `token_endpoint` (`/oauth/chatgpt/token`) using a form POST with `grant_type=authorization_code`, `client_id`, `redirect_uri`, `code`, `code_verifier` and `resource`. Public clients send no client secret or Authorization header to the token endpoint. Check the returned scope and resource before using the bearer token.
4. Access tokens last one hour. The refresh grant lasts up to 30 days from issuance. Refresh once at a time with `grant_type=refresh_token`, `client_id`, the current `refresh_token` and the same `resource`. Store both replacement tokens together. A reused refresh token can revoke the entire grant. A refresh cannot add permissions.
5. To disconnect, POST `client_id` and `token` to `revocation_endpoint` (`/oauth/chatgpt/revoke`) without client authentication, or revoke in [Connections](https://www.noeis.io/connections#agents). Discard stored credentials. Revocation ends access and leaves existing reading and notes in place.

## Transport and result format

Send MCP JSON-RPC by POST with a bearer access token in the Authorization header. Set `Content-Type` to `application/json` and accept both `application/json` and `text/event-stream`. Use MCP initialization and the negotiated protocol version. Each HTTP request is stateless. The endpoint accepts POST and OPTIONS. Omit `toolsets`.

A dynamically registered client granted `read` can inspect the default catalog with `tools/list`. All 18 listed tools declare an input schema. The eight reads have `readOnlyHint` and `idempotentHint` true, with `destructiveHint` and `openWorldHint` false. Results are MCP text content. Parse `content[0].text` as JSON on successful reads except `get_page_markdown`, which returns plain Markdown. These tools declare no structured output schema. Check `isError` before interpreting a result.

**Discovery and authorization differ.** The server lists the same core tools for read and write grants. The ten listed writes require `agent-write` and fail before their handlers run under `read`. Other toolsets can exist outside the default listing. A client must restrict calls to the eight requested tools below, including when a server hint or a search result mentions another tool. Never request a scope upgrade in response to a refused call.

## Requested tools

All eight are classified **Read** for this review. They use the connected reader’s account. They do not edit the reader’s documents, accept changes, request payment, send a message or grant access. Account usage and service processing are described below. Required inputs have no question mark.

| Tool | Inputs | Successful output and behavior |
| --- | --- | --- |
| `connection_info` | `{}` | `workspace` contains an ID and label. `grant` contains ID, label, status, scopes and expiry. `capabilities` reports `read`, `agentWrite` and `work`. This reads connection metadata only. |
| `brief` | `topic?` string, up to 500 characters | `topic`, `handedToYou` and groups of linked records by kind. Optional groups include `kept`, `added`, `taste`, `disagreements` and `pencil`. Omitting a topic gives an overview. A topic still includes some workspace-wide context. Pending handoffs are left untouched. |
| `recall` | `query` string, 1–500 characters. `limit?` integer 1–25, default 8 | `query`, `results` and optional `unavailable` failures by area. Hits include `kind`, `id`, `title`, `passage`, `open` and `link`. Library results and up to five additional Edition results can appear together. A partial response is possible. |
| `read` | `id` nonempty string from a recall hit whose `open` is `read` | `kind`, `id`, `title`, `text`, `link`, update time and optional `pencil`. A highlight hit uses its article ID. The text can include marks and margin notes. Keep the hit’s original link to point at a specific mark. Edition hits can be cited as excerpts only in this integration. |
| `added` | `id` of the saved article or book, 24 hexadecimal characters | `added` array of links with relation `kind`, target `to`, `inked` and sometimes `says`. Relations include `echo`, `answers`, `belongs` and `argues`. Unconfirmed suggestions stay unaccepted. A lookup failure may yield an empty array. |
| `list_edition_profiles` | `{}` | `profiles` with key, title, cadence, sections, item limits and configuration attribution. `builtIn` lists remaining built-in keys. No issue is filed. |
| `list_pages` | `q?` search string, `status?`, `visibility?`, `pageType?`, `limit?` from 1–500, default 100 | Array of `id`, `title`, `pageType`, `slug` and `updatedAt` summaries. The default excludes archived pages and applies the Wiki’s quality filter. See the input schema for allowed filter values. |
| `get_page_markdown` | `pageId` from `list_pages` | Markdown text rendered from the owned Wiki page. Reading a shared page through this tool still requires the owning account’s grant. |

### Data processing

- **Every read** can increment an underlying API usage counter and update the grant’s last-used time. Technical records can include request identifiers, URLs and timing. Private results go to the requesting Muse session. Keep credentials out of URLs, prompts, tool arguments, logs and responses.
- **Search** can send query text to an embedding service through OpenRouter. A topic-specific `brief` uses the same retrieval mechanism. Prefer `recall` for narrow searches. A broad `brief` can include matters beyond the requested topic.
- **Source comparison** can send titles and paired excerpts to a configured model for analysis. Noeis can persist the relation, a digest of the compared text and a short statement of a disagreement in a per-reader cache. This can inform subsequent reads. It does not save an accepted link between documents. The [privacy policy](https://www.noeis.io/privacy) describes processors, retention and deletion requests.

## Other tools visible in discovery

**Excluded from Muse review.** Every tool below requires `agent-write`. For the requested grant, its only expected outcome is an insufficient-scope error with no change. The table documents what a separately authorized write connection could do. The sensitivity labels are proposed classifications for review. The live catalog preserves the server’s original MCP annotations.

| Tool | Classification | Inputs | Effect and response with separate write authorization |
| --- | --- | --- | --- |
| `create_page` | Write | `title`, `pageType?`, `body?`, `sourceScope?`, `initialSourceRef?`, `initialSourceRefs?` | Creates a private Wiki draft, optionally with source references. Returns the page with ID, title, type, body, sources and claims. |
| `file_edition_items` | Sensitive write | `profile`, at least one of `items`, `checked`, `followUps` or `headline`, plus `title?`, `standfirst?` | Files material into an issue. Existing headline or follow-up wording can be replaced without undo. Returns the issue with `added`, `readingsAdded`, `alreadyHeld` and `checksAdded` counts. |
| `create_article` | Sensitive write | `title`, `url`, `content?`, `folderId?`, `author?`, `publicationDate?`, `siteName?`, `placement?` | Saves a Library source. May retrieve the external URL when content is missing. Returns an article summary, content length, content source and a warning when the body is empty. |
| `create_highlight` | Write | `articleId`, `text`, `note?`, `tags?`, `anchor?`, `color?` | Adds a highlight and optional private annotation. Returns the highlight, IDs, text, note and tags. |
| `take_handoff` | Write | `handoffId` | Claims an assignment, then fetches its context. Returns `handoff` and `brief`. A failed brief can follow a successful claim. |
| `finish_handoff` | Write | `handoffId`, `did`, `open?`, `next?` | Marks the assignment complete and records a report. Returns the handoff and linked work under `wrote`. |
| `cite` | Write | `id`, `where` | Records where a source was used. Returns `id`, `title` and `where`. It sends nothing to the named destination. |
| `hand_off` | Sensitive write | `ask`, `context?` | Queues an assignment and optional source context for another agent session. Returns the linked handoff. |
| `create_notebook_entry` | Write | `title`, `content?`, `blocks?`, `folderId?`, `folder?`, `tags?`, `type?`, `claimId?`, `linkedArticleId?` | Creates a Notebook entry of type `claim`, `evidence` or `note`. Evidence can reference a claim through `claimId`. Returns the entry, ID, text, blocks, tags and related IDs. |
| `update_notebook_entry` | Sensitive write | `entryId`, `title?` and the optional fields of `create_notebook_entry` | Replaces supplied fields on an existing note, including its text or blocks. Returns the updated entry. |

## Limits and failures

- **Request size.** MCP accepts up to 1 MiB of JSON and limits tool input to 10,000 elements. OAuth request bodies are capped at 8 KiB. Send smaller inputs on HTTP 413. Check the content type on 415 and the method on 405.
- **API quota.** The default OAuth token has no fixed daily call cap. Where a positive daily quota applies, it counts underlying API requests and resets at midnight UTC. The MCP envelope does not count separately. `recall` runs two searches. The internal client retries an HTTP 429 once after a delay of one to five seconds. On a returned 429, honor `Retry-After` or `retryAfter` before another request.
- **Authorization limits.** Default shared limits per minute are 60 registrations, 1,200 authorizations, 2,400 consents, 12,000 token requests and 2,400 revocations. Deployment settings can vary. Observe the server’s response and back off when asked. The default maximum is 2,048 refresh rotations per grant.
- **Permission and identity.** HTTP 401 can mean an expired or revoked grant. Refresh once if eligible. For `invalid_grant`, stop and reconnect with the reader’s consent. A 403 or `insufficient_scope` ends that action. Do not retry it with broader privileges. An MCP refusal may include a challenge under `_meta["mcp/www_authenticate"]`.
- **Tool responses.** A successful HTTP exchange can still carry an MCP error. Inspect the JSON-RPC error or `isError` and text. API failures can include `error`, `status`, `retryAfter` and `body`. Fix invalid arguments before retrying. Treat a 404 as unavailable to this account. On 5xx or timeout, disclose the interruption and retry only the affected read with backoff. Never represent a missing or partial result as verified evidence.
