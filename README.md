# Noeis for Claude Code

Your Noeis library inside Claude Code: what you read, marked and wrote, and the wiki that grows from it.

```
/plugin marketplace add atsokolas/note-taker-3
/plugin install noeis@noeis
```

Run `/mcp`, choose `noeis` and sign in. Noeis asks whether Claude Code may read only, or read and write.

| | |
|---|---|
| `/noeis:brief [topic]` | where you stand on a topic, and work you handed off |
| `/noeis:ask <question>` | answers in your own words, with links |
| `/noeis:keep <url>` | saves a page with its full text |
| `/noeis:note [thought]` | writes in pencil beside your notes |
| `/noeis:hand-off [what is left]` | leaves work for the next session |

What Claude writes stays in pencil, under its name, until you ink it. The connector is `https://www.noeis.io/mcp`; [skill.md](https://www.noeis.io/skill.md) has the rest.
