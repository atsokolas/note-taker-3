.pragma library

// Everything Noeis decides without the shell: what counts as a link, where
// a search result opens, what a save receipt says, how a failed request
// reads, how a piece becomes paragraphs for the reading window, and what
// the evening and the day's passage say. Pure functions, so they are tested in node
// (scripts/omarchy_plugin.test.js) and trusted in QML.

var APP = "https://www.noeis.io"
var API = "https://note-taker-3-unrg.onrender.com"

// Ceilings on what the server can make the shell hold: a request is given
// up after REQUEST_MS, an answer longer than REPLY_BYTES is refused before
// it is parsed, and text is clipped before a Text item shows it.
var REQUEST_MS = 60000
var REPLY_BYTES = 16 * 1024 * 1024
var TITLE_CHARS = 300
var BLOCK_CHARS = 20000
var MAX_BLOCKS = 10000

// curl's config parser reads the JSON payload and bearer header from stdin.
function apiInput(token, body) {
  if (token && /[^A-Za-z0-9._~+\/=-]/.test(token)) return null
  var config = 'header = "Accept: application/json"\n'
  if (token) config += 'header = "Authorization: Bearer ' + token + '"\n'
  if (body !== null) {
    var json = JSON.stringify(body).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
    config += 'header = "Content-Type: application/json"\ndata-binary = "' + json + '"\n'
  }
  return config
}

function apiResult(code, output) {
  var result = { status: 0, body: null }
  // The last line is curl's HTTP status. Discard partial bodies on any error.
  if (code !== 0 || !/\n[1-5]\d\d$/.test(output)) return result
  result.status = Number(output.slice(-3))
  try { result.body = JSON.parse(output.slice(0, -4)) } catch (e) {}
  return result
}

// A server named in the environment is used only over https; anything else
// falls back to noeis.io's own.
function httpsOr(value, fallback) {
  var url = String(value || "").trim().replace(/\/+$/, "")
  return /^https:\/\/[^\s\/?#]+([\/?#]\S*)?$/i.test(url) ? url : fallback
}

// The rooms of noeis.io, in the order the panel lists them and the reader numbers them.
var PLACES = [
  ["Home", "/"], ["Library", "/library"], ["Books", "/books"],
  ["Think", "/think"], ["Wiki", "/wiki"], ["Editions", "/editions"],
  ["Judgment", "/judgment"], ["Museum", "/museum"], ["Work", "/work"]
]

function roomNumber(path) {
  return PLACES.findIndex(function(place) { return place[1] === path }) + 1
}

var MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"]

// The field takes a link or a search, so a link has to look like one: a
// scheme, or a host with a real top-level name. A bare word, or "e.g.",
// is a search.
function linkFrom(value) {
  var text = String(value || "").trim().replace(/^<|>$/g, "")
  if (!text || /\s/.test(text)) return ""
  var match = /^(https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(:\d+)?([\/?#]\S*)?$/i.exec(text)
  if (!match) return ""
  return match[1] ? text : "https://" + text
}

// A token's claims are base64url JSON. Decoded here rather than with
// Qt.atob, which Qt 6.12 deprecates, so the same code runs in node.
function claimsOf(token) {
  var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
  var part = String(token || "").split(".")[1] || ""
  var bits = 0, value = 0, json = ""
  for (var i = 0; i < part.length; i++) {
    value = (value << 6) | alphabet.indexOf(part.charAt(i))
    bits += 6
    if (bits >= 8) {
      bits -= 8
      json += String.fromCharCode((value >> bits) & 0xff)
    }
  }
  try { return JSON.parse(json) } catch (e) { return {} }
}

// A saved session is a token. A sign-in token past its expiry is no session
// at all, so the panel asks to connect instead of failing on the first
// request; a connection's token carries no expiry and lasts until revoked.
function sessionFrom(text, now) {
  var saved
  try { saved = JSON.parse(String(text || "")) } catch (e) { saved = null }
  var token = saved && typeof saved.token === "string" ? saved.token : ""
  if (!token) return { token: "", ended: false }
  var expiresAt = Number(claimsOf(token).exp || 0) * 1000
  if (expiresAt && expiresAt <= now) return { token: "", ended: true }
  return { token: token, ended: false }
}

// Text out of stored HTML: the tags gone, the entities a reader meets decoded.
var ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘",
  rdquo: "”", ldquo: "“", mdash: "—", ndash: "–", hellip: "…" }

function plain(html) {
  return String(html || "").replace(/<[^>]*>/g, " ").replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, function(whole, name) {
    if (name.charAt(0) !== "#") return ENTITIES[name.toLowerCase()] || whole
    var code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
    return isFinite(code) ? String.fromCharCode(code) : whole
  })
}

// Text from the server as a Text item may show it: control and
// direction-override characters gone, whitespace single, at most `length`.
function clip(text, length) {
  var flat = String(text || "").replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim()
  return flat.length > length ? flat.slice(0, length).replace(/\s+\S*$/, "") + "…" : flat
}

function trimmed(html, length) {
  return clip(plain(html), length)
}

// A notification body is markup to the shell, so text going into one is
// escaped and reads as typed.
function escaped(text) {
  return String(text || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

// One list from the two places a search reaches: /api/search for the
// Library (sources, passages, notes) and /api/wiki/pages for the Wiki, whose
// pages that hold a claim are views. What you hold leads, then what you have
// written up, then your reading. Each kind is promised two rows before any
// kind takes more, so a search full of sources still shows the view it
// touches. A result is only what the server found; nothing fills an empty
// search.
function searchResults(library, wiki, limit) {
  var views = [], pages = [], sources = [], passages = [], notes = []
  ;(Array.isArray(wiki) ? wiki : []).forEach(function(p) {
    var claim = trimmed(p.judgment && p.judgment.currentJudgment, 120)
    if (claim) {
      var status = p.judgment.status
      var name = clip(p.title, TITLE_CHARS)
      views.push({ kind: "View", id: p._id, title: claim,
        detail: status === "parked" || status === "closed" ? "Set aside" : name !== claim ? name : "",
        path: "/judgment/" + encodeURIComponent(p._id) })
    } else {
      pages.push({ kind: "Wiki", id: p._id, title: clip(p.title, TITLE_CHARS) || "Untitled page", detail: trimmed(p.plainText, 120),
        path: "/wiki/workspace?page=" + encodeURIComponent(p._id) })
    }
  })
  ;((library && library.articles) || []).forEach(function(a) {
    sources.push({ kind: "Source", id: a._id, title: clip(a.title, TITLE_CHARS) || "Untitled", detail: trimmed(a.content, 120),
      path: articlePath(a._id) })
  })
  ;((library && library.highlights) || []).forEach(function(h) { passages.push(passageRow(h)) })
  ;((library && library.notebook) || []).forEach(function(n) {
    notes.push({ kind: "Note", id: n._id, title: clip(n.title, TITLE_CHARS) || "Untitled note", detail: trimmed(n.content, 120),
      path: "/think?tab=notebook&entryId=" + encodeURIComponent(n._id) })
  })
  var groups = [views, pages, sources, passages, notes]
  var taken = groups.map(function() { return 0 })
  var room = limit || 8
  ;[2, Infinity].forEach(function(share) {
    groups.forEach(function(group, i) {
      var more = Math.min(Math.max(0, Math.min(group.length, share) - taken[i]), room)
      taken[i] += more
      room -= more
    })
  })
  return [].concat.apply([], groups.map(function(group, i) { return group.slice(0, taken[i]) }))
}

function articlePath(id) {
  return "/library?articleId=" + encodeURIComponent(id)
}

// A passage you kept, as a row: it reads in its source, opening at the passage.
function passageRow(h) {
  return { kind: "Passage", id: h.articleId, highlight: h._id, passage: h.text, title: trimmed(h.text, 120), detail: clip(h.articleTitle, TITLE_CHARS),
    path: articlePath(h.articleId) + "&highlightId=" + encodeURIComponent(h._id) }
}

// How the Noeis app is asked for a row: a piece, at its passage if it names
// one. Null for what the app does not read (a note, a page, a view).
function appAsk(row) {
  if (!row || row.web || !row.id || ["Reading now", "Up next", "Source", "Passage"].indexOf(row.kind) < 0) return null
  return ["read", String(row.id)].concat(row.highlight ? [String(row.highlight)] : [])
}

// The same, in the words an open window hears on its own socket. Null for what
// only the app itself decides, such as where it opens.
function windowAsk(ask) {
  return ask[0] === "read" ? "piece:" + ask.slice(1).join("/") + "\n" : null
}

// Preserve the server's reading order. A writer or book opens its own reader.
function readingRows(reply) {
  return ((reply && reply.items) || []).map(function(a) {
    var id = encodeURIComponent(a._id)
    var page = a.kind === "writer" ? "/library/writers/" + id + "?open=next" : a.kind === "book" ? "/books/" + id : ""
    return { kind: a.section === "reading" ? "Reading now" : "Up next",
      id: a._id, web: !!page, path: page || articlePath(a._id),
      title: clip(a.title, TITLE_CHARS) || "Untitled", detail: clip(a.author, TITLE_CHARS),
      minutes: Number(a.minutes || 0), started: a.ratio > 0 }
  })
}

function panelRows(rows) {
  var limit = 6
  var next = rows.filter(function(row) { return row.kind === "Up next" })
  var count = Math.max(limit / 2, limit - next.length)
  return rows.filter(function(row) { return row.kind === "Reading now" }).slice(0, count).concat(next).slice(0, limit)
}

// What is already here answers first: up to three pieces on the reading list whose
// title or author holds every word. What the server finds follows them, so a
// row never moves under the cursor.
function onHand(rows, query) {
  var words = query.toLowerCase().split(/\s+/)
  return rows.filter(function(row) {
    var text = (row.title + " " + row.detail).toLowerCase()
    return words.every(function(word) { return text.indexOf(word) !== -1 })
  }).slice(0, 3)
}

function answered(here, found, limit) {
  var ids = here.map(function(row) { return row.id })
  return here.concat(found.filter(function(row) { return row.kind !== "Source" || ids.indexOf(row.id) < 0 })).slice(0, limit)
}

function readingDetail(row) {
  var time = row.minutes ? row.minutes + (row.started ? " min left" : " min") : ""
  return [row.kind, row.detail, time].filter(Boolean).join("  ·  ")
}

function readingPlace(blocks, index) {
  var start = 0, total = 0
  for (var i = 0; i < blocks.length; i++) {
    if (i === index) start = total
    total += blocks[i].text.length + 1
  }
  var text = blocks[index].text.slice(0, 1600)
  if (!text.trim()) return null
  return { anchor: { text: text, prefix: "", suffix: "", startOffsetApprox: start },
    ratio: start / Math.max(1, total - 1) }
}

// A piece as the reading window shows it: headings, paragraphs, quotes and
// list items, in order. Block tags become breaks, marked with their kind;
// everything else is text. Stored plain text splits on its blank lines.
function blocksOf(html) {
  var kinds = { h: "heading", q: "quote", l: "item" }
  var marked = String(html || "")
    .replace(/<(script|style|figure|nav|aside)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<h[1-6]\b[^>]*>/gi, "\n\n\u0001h")
    .replace(/<blockquote\b[^>]*>/gi, "\n\n\u0001q")
    .replace(/<li\b[^>]*>/gi, "\n\n\u0001l")
    .replace(/<\/?(p|div|section|article|h[1-6]|blockquote|li|ul|ol|pre|tr|table)\b[^>]*>|<br\s*\/?>/gi, "\n\n")
  // A mark left alone (<blockquote><p>…) passes its kind to the text after it.
  var blocks = [], pending = ""
  plain(marked).split(/\n\s*\n/).forEach(function(part) {
    var mark = /\u0001([hql])/.exec(part)
    var text = clip(part.replace(/\u0001[hql]/g, ""), BLOCK_CHARS)
    if (mark) pending = kinds[mark[1]]
    if (!text) return
    blocks.push({ kind: pending || "paragraph", text: text })
    pending = ""
  })
  return blocks
}

// A Wiki page's body is a document tree; its text nodes gather into the
// heading, paragraph, quote or list item that holds them.
function docBlocks(node, kind, out) {
  out = out || []
  var own = { heading: "heading", blockquote: "quote", listItem: "item" }[node && node.type] || kind
  if (node && (node.type === "heading" || node.type === "paragraph")) {
    var text = clip((function words(n) {
      return n.type === "text" ? n.text || "" : (n.content || []).map(words).join(n.type === "hardBreak" ? " " : "")
    })(node), BLOCK_CHARS)
    if (text) out.push({ kind: own || "paragraph", text: text })
  } else {
    ;((node && node.content) || []).forEach(function(child) { docBlocks(child, own, out) })
  }
  return out
}

// Where the reading window asks for a row's piece. Everything a panel row
// names can be read in the window: a source (or a passage, in its source),
// a note, a Wiki page or a view.
function pieceSource(row) {
  var id = encodeURIComponent(row.id)
  return { Note: "/api/notebook/" + id, Wiki: "/api/wiki/pages/" + id + "?reader=1", View: "/api/wiki/pages/" + id + "?reader=1" }[row.kind]
    || "/articles/" + id
}

function placePath(row) { return "/api/articles/" + encodeURIComponent(row.id) + "/reading-state" }

// Fetch the text and place together. A named passage takes precedence.
function loadPiece(row, get, done) {
  var waiting = !row.passage && !!appAsk(row)
  var body, place
  function ready() {
    if (body && !waiting) done(200, body, place)
  }
  get(pieceSource(row), function(status, reply) {
    if (status !== 200 || !reply) return done(status, reply)
    body = reply
    ready()
  })
  if (waiting) get(placePath(row), function(status, reply) {
    var state = status === 200 && reply && reply.readingState
    if (state && state.anchor) place = { text: state.anchor.text, ratio: state.ratio }
    waiting = false
    ready()
  })
}

// The piece itself: a title, a line saying what it is, its blocks, and the
// block to start at, which is the passage a passage row named.
function pieceFrom(row, reply) {
  var r = reply || {}
  var piece
  if (row.kind === "Note") {
    var noteKinds = { heading: "heading", quote: "quote", blockquote: "quote", highlight_embed: "quote", bullet: "item", todo: "item" }
    piece = { title: clip(r.title, TITLE_CHARS) || "Untitled note", byline: "Note",
      blocks: (r.blocks || []).map(function(b) { return { kind: noteKinds[b.type] || "paragraph", text: trimmed(b.text, BLOCK_CHARS) } })
        .filter(function(b) { return b.text }) }
  } else if (row.kind === "Wiki" || row.kind === "View") {
    var claim = trimmed(r.judgment && r.judgment.currentJudgment, BLOCK_CHARS)
    var body = docBlocks(r.body)
    piece = { title: clip(r.title, TITLE_CHARS) || "Untitled page", byline: row.kind,
      blocks: (claim ? [{ kind: "quote", text: claim }] : []).concat(body.length ? body : blocksOf(r.plainText)) }
  } else {
    piece = { title: clip(r.title, TITLE_CHARS) || "Untitled", byline: clip(r.author || r.siteName, TITLE_CHARS), blocks: blocksOf(r.content) }
  }
  piece.blocks = piece.blocks.slice(0, MAX_BLOCKS)
  var start = row.passage ? trimmed(row.passage, BLOCK_CHARS) : row.place ? row.place.text : ""
  piece.cursor = 0
  if (start) {
    var length = piece.blocks.reduce(function(n, block) { return n + block.text.length + 1 }, 0)
    var target = row.place && !row.passage ? Math.floor(row.place.ratio * Math.max(0, length - 1)) : 0
    var offset = 0, nearest = Infinity
    piece.blocks.forEach(function(block, i) {
      var end = offset + block.text.length
      var distance = Math.abs(offset - target)
      if (block.text.indexOf(start.slice(0, 60)) !== -1 && distance < nearest) {
        nearest = distance
        piece.cursor = i
      } else if (nearest === Infinity && offset <= target) piece.cursor = i
      offset = end + 1
    })
  }
  return piece
}

function tonight(rows, minutes) {
  var first = rows.find(function(row) { return !row.web && row.minutes && row.minutes <= minutes })
  if (!first) return null
  return { id: first.id, text: first.title + " · " + first.minutes + (first.started ? " min left" : " min") }
}

// One passage you kept, for the day, from the server's daily sample: whole
// enough to stand alone (a sentence, not a fragment) and from a piece still
// here. Nothing that qualifies is silence, never a fragment offered anyway.
var PASSAGE_WORDS = 8
var PASSAGE_CHARS = 280

function dayPassage(reply) {
  var kept = (reply && Array.isArray(reply.dailyRandomHighlights) ? reply.dailyRandomHighlights : []).find(function(h) {
    return h && h.articleId && h._id && typeof h.text === "string" && trimmed(h.text, BLOCK_CHARS).split(" ").length >= PASSAGE_WORDS
  })
  if (!kept) return null
  var row = passageRow(kept)
  return { row: row, text: "“" + trimmed(kept.text, PASSAGE_CHARS) + "”" + (row.detail ? " — " + row.detail : "") }
}

// Milliseconds until the clock next reads `hour`:00.
function untilHour(hour, now) {
  var next = new Date(now)
  next.setHours(hour, 0, 0, 0)
  if (next.getTime() <= now) next.setDate(next.getDate() + 1)
  return next.getTime() - now
}

// The theme's colours from colors.toml. Omarchy's default, Tokyo Night,
// stands in until the file holds a usable pair.
var TOKYO_NIGHT = { background: "#1a1b26", foreground: "#a9b1d6", accent: "#7aa2f7", selection: "#292e42", urgent: "#f7768e" }

function parseColors(toml) {
  var found = {}
  String(toml || "").split("\n").forEach(function(line) {
    var m = /^\s*([a-z_]+)\s*=\s*"(#[0-9a-f]{6})"/i.exec(line)
    if (m) found[m[1]] = m[2].toLowerCase()
  })
  if (!found.foreground || !found.background) return TOKYO_NIGHT
  return { background: found.background, foreground: found.foreground, accent: found.accent || found.foreground,
    selection: found.selection || found.lighter_background || found.background, urgent: found.red || found.accent || found.foreground }
}

function dayOf(value) {
  var date = new Date(value)
  return isNaN(date.getTime()) ? "" : MONTHS[date.getMonth()] + " " + date.getDate()
}

function saveReceipt(reply) {
  var article = (reply && reply.article) || {}
  var title = clip(article.title, TITLE_CHARS) || "Untitled"
  var where = { later: "in Up next", setAside: "in Up next", reading: "in Reading now", inbox: "in your Inbox" }[article.placement] || ""
  if (reply && reply.existing) {
    var since = dayOf(article.createdAt)
    return "Already yours" + (since ? " since " + since : "") + (where ? ", " + where : "") + ": " + title
  }
  if (article.placement === "stream") where = "in your Inbox"
  return (where ? where.charAt(0).toUpperCase() + where.slice(1) : "Saved to your Library") + ": " + title
}

// Failures as sentences someone can act on, never a status code.
function problem(status, reply, action) {
  if (!status) return "Noeis could not be reached. Check your connection and try again."
  if (action === "connect" && status === 410) return "That approval ran out of time. Connect again."
  if (status === 401) return "Noeis no longer knows this desktop. Connect again."
  if (action === "save" && (status === 400 || status === 422))
    return "Noeis could not read that page. Some sites only show their text to a signed-in browser."
  return clip(reply && reply.error, TITLE_CHARS) || "That did not work just now. Try it again."
}
