import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons as Commons
import "Model.js" as Model

// Noeis for the whole shell, once: the connection, the one door to the API,
// the reading list, saving, the reading window and the evening note. The bar's
// panel and the reading window both read this instance, and
// `omarchy-shell noeis …` reaches it whether or not the mark is on the bar.
//
// Connecting is the same as the Noeis CLI: the panel asks for a connection,
// you approve it at noeis.io in your browser, and the token is kept in
// ~/.config/noeis/omarchy.json, a 0600 file in a 0700 directory. It can
// bring links, files and text in, search, read, and see the reading list,
// nothing more, and lasts until you sign out here or revoke it under
// Connected agents. Requests use curl over HTTPS, with the token and request body on stdin.
Item {
  id: root

  property var shell: null

  // What the plugin says, in the language picked under Setup. A catalog's keys
  // are the English, as in the Noeis app's, so English needs no catalog.
  readonly property Commons.Translations strings: Commons.Translations { directory: Qt.resolvedUrl("i18n") }
  function problem(status, reply, action) { return Model.problem(strings, status, reply, action) }
  function receipt(reply) {
    return Model.saveReceipt(reply, strings, function(day) { return new Date(day).toLocaleDateString(Qt.locale(Commons.I18n.formatLocale), Locale.ShortFormat) })
  }

  // The bar widget's settings, handed over by the widget.
  property var settings: ({})

  function setting(name, fallback) {
    var value = settings ? settings[name] : undefined
    return value === undefined || value === null ? fallback : value
  }

  readonly property string apiUrl: Model.httpsOr(Quickshell.env("NOEIS_API_URL"), Model.API)
  readonly property string appUrl: Model.httpsOr(Quickshell.env("NOEIS_APP_URL"), Model.APP)
  readonly property string home: Quickshell.env("HOME") || ""
  readonly property string sessionDir: (Quickshell.env("XDG_CONFIG_HOME") || home + "/.config") + "/noeis"

  property var session: Model.sessionFrom("", Date.now())
  readonly property string sessionKey: session.token
  readonly property bool signedIn: sessionKey !== ""
  property int sessionSeq: 0

  property var reading: []
  property int readingTotal: 0
  property string lastSaved: ""

  // ---- The one door to the API. Every answer comes back as (status, body);
  //      a refused token ends the session here, once, for every caller. A
  //      request past its deadline, or an answer past the ceiling, is given
  //      up and answers as status 0, unreachable.
  function request(method, path, body, done) {
    var input = Model.apiInput(sessionKey, body)
    if (input === null) {
      if (done) done(0, null)
      return
    }
    apiRequest.createObject(root, { method: method, url: apiUrl + path, input: input, seq: sessionSeq, done: done })
  }

  Component {
    id: apiRequest
    Process {
      required property string method
      required property string url
      required property string input
      required property int seq
      required property var done

      // curl bounds the download even when the server omits Content-Length.
      // Ignore curlrc and URL globbing. Do not opt into redirects or decompression.
      command: ["curl", "-q", "--silent", "--globoff", "--proto", "=https",
        "--max-time", String(Model.REQUEST_MS / 1000), "--max-filesize", String(Model.REPLY_BYTES),
        "--write-out", "\n%{http_code}", "--config", "-", "--request", method, "--url", url]
      stdinEnabled: true
      running: true
      onStarted: {
        write(input)
        input = ""
        stdinEnabled = false
      }
      stdout: StdioCollector { id: response; waitForEnd: true }
      onExited: function(code) {
        if (seq === root.sessionSeq) {
          var result = Model.apiResult(code, response.text)
          if (result.status === 401 && root.signedIn) root.forget(true)
          else if (done) done(result.status, result.body)
        }
        destroy()
      }
    }
  }

  // A line for when nothing of Noeis is open. Its click runs `click`: the
  // reading window at the piece it names, or the panel to connect again.
  function notify(text, click, isProblem) {
    Quickshell.execDetached(["omarchy-notification-send", "--app-name", "Noeis", "-u", isProblem ? "normal" : "low", "Noeis", Model.escaped(text)]
      .concat(click ? ["--exec"].concat(click) : []))
  }

  function readAt(id) { return ["omarchy-shell", "noeis", "readArticle", String(id)] }
  readonly property var connectAgain: ["omarchy-shell", "shell", "toggle", "io.noeis"]

  function bin(name) { return decodeURIComponent(String(Qt.resolvedUrl("bin/" + name)).replace(/^file:\/\//, "")) }

  // noeis.io itself, only when asked for by name: in its own window, wearing
  // the theme (bin/noeis-open --web).
  function visit(path) {
    var number = Model.roomNumber(path)
    Quickshell.execDetached([bin("noeis-open"), "--web", path, String(number)])
  }

  // ---- Session. Read here, written only by sessionWriter.
  FileView {
    path: root.sessionDir + "/omarchy.json"
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: root.session = Model.sessionFrom(text(), Date.now())
    onLoadFailed: root.session = Model.sessionFrom("", Date.now())
  }

  // The directory is made private (0700) whatever it was before. The session
  // goes into a new 0600 file beside the old one, from stdin so the token is
  // in no process's arguments, and is renamed over it: the token never enters
  // a file someone may already hold open. A write asked for while one runs
  // follows it.
  Process {
    id: sessionWriter
    property string pending: ""
    command: ["sh", "-c", "umask 077 && mkdir -p \"$1\" && chmod 700 \"$1\" && tmp=$(mktemp \"$1/.omarchy.json.XXXXXX\") && chmod 600 \"$tmp\" && IFS= read -r line && printf '%s\\n' \"$line\" >\"$tmp\" && mv -f \"$tmp\" \"$1/omarchy.json\" || { rm -f \"$tmp\"; exit 1; }", "noeis-session", root.sessionDir]
    stdinEnabled: true
    onStarted: {
      sessionWriter.write(pending + "\n")
      pending = ""
    }
    onExited: if (pending) running = true
  }

  function write() {
    sessionWriter.pending = JSON.stringify(signedIn ? { token: session.token } : {})
    sessionWriter.running = true
  }

  function keep(token) {
    session = { token: token, ended: false }
    write()
  }

  function forget(ended) {
    session = { token: "", ended: !!ended }
    write()
  }

  // Signing out ends the connection on the server too, then here, whether or
  // not the server could be reached: a token you meant to give up is not
  // kept for a retry.
  function signOut() {
    request("DELETE", "/api/agent-connection", null, null)
    forget(false)
  }

  onSessionKeyChanged: {
    sessionSeq++
    dayRow = null
    lastSaved = ""
    if (reader) reader.reset()
    reading = []
    readingTotal = 0
    tonight = null
    if (sessionKey) Qt.callLater(root.loadReading)
  }

  property int readingSeq: 0
  property var tonight: null
  function loadReading(then) {
    if (!signedIn) return
    var seq = ++readingSeq
    request("GET", "/api/library/reading/desktop", null, function(status, reply) {
      if (seq !== root.readingSeq || status !== 200 || !reply) return
      root.reading = Model.readingRows(reply, root.strings)
      root.readingTotal = Number(reply.total || 0)
      root.tonight = Model.tonight(root.reading, reply.shortMinutes, root.strings)
      if (then) then()
    })
  }

  // ---- Bringing things in. `done(saved, line, id)` hears the receipt.
  function save(url, done) {
    request("POST", "/api/import/url", { url: url }, function(status, reply) {
      var saved = (status === 200 || status === 201) && reply && reply.article
      if (saved) {
        root.lastSaved = url
      }
      done(saved, saved ? receipt(reply) : problem(status, reply, "save"), saved ? reply.article._id : "")
    })
  }

  // Text from anywhere lands in the Library as a source of its own, and the
  // notification opens it in the reading window.
  function bring(text, nothing) {
    if (!signedIn) return notify(problem(401), connectAgain, true)
    if (!text.trim()) return notify(nothing, null, true)
    request("POST", "/api/import/text", { text: text }, function(status, reply) {
      var saved = (status === 200 || status === 201) && reply && reply.article
      root.told(saved, saved ? receipt(reply) : problem(status, reply, "bring"), saved ? reply.article._id : "")
    })
  }

  function told(saved, line, id) { notify(line, saved ? readAt(id) : signedIn ? null : connectAgain, !saved) }

  // A link saved without opening anything, answered by a notification.
  function saveQuietly(text, nothing) {
    if (!signedIn) return notify(problem(401), connectAgain, true)
    var link = Model.linkFrom(text.slice(0, 2048))
    if (link) save(link, told)
    else notify(nothing, null, true)
  }

  // ---- The clipboard, or the text highlighted in any app, read once per ask.
  property var pasted: null

  function paste(primary, done) {
    if (pasteProc.running) return
    pasted = done
    pasteProc.command = ["wl-paste", "--no-newline", "--type", "text"].concat(primary ? ["--primary"] : [])
    pasteProc.running = true
  }

  Process {
    id: pasteProc
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.pasted(String(text || ""))
    }
  }

  // Text read off the screen; none means the region was let go.
  Process {
    id: screenTextProc
    command: [root.bin("noeis-screen-text")]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: if (text) root.bring(text, "")
    }
    onExited: function(code) { if (code !== 0) root.notify(root.strings.t("No text could be read there."), null, true) }
  }

  IpcHandler {
    target: "noeis"

    function read(): void { root.read(null, -1) }

    function readArticle(id: string): void { root.readArticle(id) }

    function readKept(id: string): void {
      if (root.signedIn && root.dayRow && root.dayRow.highlight === id) root.read([root.dayRow], 0)
    }

    function save(url: string): void { root.saveQuietly(url, root.strings.t("That is not a link Noeis can save.")) }

    function saveClipboard(): void {
      root.paste(false, function(text) { root.saveQuietly(text, root.strings.t("That is not a link Noeis can save.")) })
    }

    function saveSelection(): void {
      root.paste(true, function(text) { root.bring(text, root.strings.t("Highlight some text first, then save it.")) })
    }

    function saveScreenText(): void {
      if (!root.signedIn) return root.notify(problem(401), root.connectAgain, true)
      screenTextProc.running = true
    }
  }

  // ---- The reading window, tiled like any app's.
  readonly property Reader reader: Reader { service: root }

  // Reading happens in the Noeis app where it is installed, asked each time so
  // installing it needs no restart; in the window here otherwise, and for what
  // the app does not read.
  function read(rows, at) {
    var row = (rows || reading)[at]
    if (row && row.web) return visit(row.path)
    inApp(row ? Model.appAsk(row) : ["open"], function() { reader.open(rows, at) })
  }

  function readArticle(id) { inApp(["read", String(id)], function() { reader.openArticle(id) }) }

  function inApp(ask, here) {
    if (!signedIn) return notify(problem(401), connectAgain, true)
    if (!ask) return here()
    var line = Model.windowAsk(ask)
    if (line) appWindow.createObject(root, { line: line, ask: ask, here: here })
    else launch(ask, here)
  }

  function launch(ask, here) { appCheck.createObject(root, { ask: ask, here: here, seq: sessionSeq }) }

  // The app's window, when it is up, is told directly: starting the app again
  // only to pass a line on takes hundreds of times as long.
  Component {
    id: appWindow
    Socket {
      required property string line
      required property var ask
      required property var here
      path: (Quickshell.env("XDG_RUNTIME_DIR") || "") + "/nightstand.sock"
      connected: true
      onConnectedChanged: {
        if (!connected) return done()
        write(line)
        flush()
        connected = false
      }
      onError: {
        root.launch(ask, here)
        done()
      }
      // It can answer before it has finished being made, too soon to destroy.
      function done() { Qt.callLater(function() { destroy() }) }
    }
  }

  Component {
    id: appCheck
    Process {
      required property var ask
      required property var here
      required property int seq
      command: [root.bin("noeis-open"), "--find-reader"]
      running: true
      stdout: StdioCollector {
        id: result
        waitForEnd: true
      }
      onExited: function(code) {
        if (seq === root.sessionSeq) {
          var executable = result.text.trim()
          if (code === 0 && executable) Quickshell.execDetached([executable].concat(ask))
          else here()
        }
        destroy()
      }
    }
  }

  // ---- Once a day each, at the hour you chose: in the evening, what fits
  //      tonight, if anything short waits; and a passage you kept, if one
  //      stands on its own. Silence otherwise. A click opens the piece.

  function hourOf(name, fallback) { return Math.max(0, Math.min(23, Number(setting(name, fallback)) || 0)) }

  Daily {
    hour: root.hourOf("hour", 20)
    running: root.setting("evening", true) !== false && root.signedIn
    onCame: root.loadReading(function() {
      if (root.tonight) root.notify(root.tonight.text, root.readAt(root.tonight.id), false)
    })
  }

  property var dayRow: null

  Daily {
    hour: root.hourOf("passageHour", 9)
    running: root.setting("passage", false) === true && root.signedIn
    onCame: root.request("GET", "/api/resurface", null, function(status, reply) {
      var day = status === 200 ? Model.dayPassage(reply) : null
      if (!day || !root.setting("passage", false)) return
      root.dayRow = day.row
      root.notify(day.text, ["omarchy-shell", "noeis", "readKept", String(day.row.highlight)], false)
    })
  }
}
