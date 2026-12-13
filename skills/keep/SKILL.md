---
name: keep
description: Save a page, article or URL into the reader's Noeis Library with its full text, then say what it connects to. Use for "save this", "keep this", "add this to my library".
argument-hint: "<url or what to save>"
---

Read `$ARGUMENTS` first (or the page just discussed), then save it with `create_article`, passing the full text you read as `content`. Without the text the Library holds only a title and a link.

Mark the passages that matter with `create_highlight`, each with a line on why.

It lands in pencil on the reader's "Read by agents" shelf. Call `added` with its id and tell the reader what it echoes, answers or argues with, or that nothing yet.
