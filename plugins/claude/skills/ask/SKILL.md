---
name: ask
description: Answer from what the reader has read, marked and written in Noeis, quoting them with links. Use for "what do I know about", "what have I read on", "what did I write about".
argument-hint: "<question>"
---

Call `recall` with `$ARGUMENTS` in plain words, then `read` each hit you use.

Answer in the reader's own words, quoted, each with its link. A hit marked `pencil` was written by an agent: say which, and never pass it off as the reader's view. If recall finds nothing, say the library holds nothing on it; do not fill in.

When you later put their words to work outside Noeis (a pull request, a doc, a reply), call `cite` with the id and where it went.
