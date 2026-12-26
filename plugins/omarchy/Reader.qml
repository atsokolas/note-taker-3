import QtQuick
import Quickshell
import qs.Commons
import qs.Commons as Commons
import "Model.js" as Model

// The reading window: an ordinary app window, so Hyprland tiles it beside
// whatever else is open. The list you opened it from on the left (your
// reading, or what a search found), the piece on the right, in the
// theme's colours and the system font. The keyboard does the reading:
// j and k walk the paragraphs, n and p turn the list, o opens the piece on
// noeis.io, q closes, ? says so.
Scope {
  id: root

  property var service: null
  Commons.Translations { id: strings; directory: Qt.resolvedUrl("i18n") }
  readonly property bool mirrored: Commons.I18n.rightToLeft

  // The list being read: what a search found, or with nothing given, the
  // reading as it stands.
  property var list: null
  readonly property var rows: list || (service ? service.reading : [])
  property int index: 0
  readonly property var row: rows[index] || null

  property var piece: null
  property var shown: null
  property string line: ""
  property int cursor: 0
  property bool help: false
  property int loadSeq: 0

  readonly property var keys: [
    ["j  k", strings.t("Next and previous paragraph")],
    ["n  p", strings.t("Next and previous piece")],
    ["o", strings.t("Open it on noeis.io")],
    ["1–3", Model.PLACES.slice(0, 3).map(function(place) { return place[0] }).join(", ")],
    ["4–6", Model.PLACES.slice(3, 6).map(function(place) { return place[0] }).join(", ")],
    ["7–9", Model.PLACES.slice(6).map(function(place) { return place[0] }).join(", ")],
    ["q  Esc", strings.t("Quit")],
    ["?", strings.t("These keys")]
  ]

  readonly property color bg: Commons.Color.background
  readonly property color fg: Commons.Color.foreground
  readonly property color accent: Commons.Color.accent
  readonly property real muted: 0.62

  // Opens on `rows` at `at`; with no rows, on the reading list, staying on the
  // piece already open if it is there.
  function open(rows, at) {
    list = rows
    index = at >= 0 ? at : Math.max(0, shown ? find(shown.id) : 0)
    window.visible = true
    if (!shown || !row || shown.path !== row.path || shown.kind !== row.kind || !piece) load()
    Qt.callLater(function() { page.forceActiveFocus() })
  }

  function find(id) {
    for (var i = 0; i < rows.length; i++) if (rows[i].id === id) return i
    return -1
  }

  // A piece named by a notification: on the reading list if it waits there,
  // else on its own.
  function openArticle(id) {
    list = null
    var at = find(id)
    if (at >= 0) open(null, at)
    else open([{ kind: "Source", id: id, title: "", detail: "", path: Model.articlePath(id) }], 0)
  }

  // A reading that reloads keeps the piece open where it now stands; one
  // that arrives after the window opened fills it.
  onRowsChanged: {
    var at = shown ? find(shown.id) : -1
    if (at >= 0) index = at
    else if (window.visible && !shown && row) load()
  }

  function load() {
    savePending()
    var asked = row
    var seq = ++loadSeq
    piece = null
    shown = asked
    help = false
    if (!service || !service.signedIn)
      return line = service && service.session.ended ? service.problem(401) : strings.t("Connect from the Noeis mark on the bar first.")
    if (!asked) return line = list ? "" : strings.t("Your reading list is empty. Choose an article in your Inbox.")
    if (asked.web) {
      line = "o  ·  " + strings.t("Open it on noeis.io")
      return service.visit(asked.path)
    }
    line = strings.t("Opening…")
    Model.loadPiece(asked, function(path, done) {
      root.service.request("GET", path, null, done)
    }, function(status, reply, place) {
      if (seq !== root.loadSeq) return
      if (status !== 200 || !reply) return root.line = service.problem(status, reply, "read")
      root.line = ""
      root.piece = Model.pieceFrom(Object.assign({}, asked, { place: place }), reply, strings)
      root.cursor = root.piece.cursor
      Qt.callLater(root.reveal)
    })
  }

  // Only deliberate paragraph changes write a place. Coalesce held keys.
  property var pending: null
  property var writes: ({})
  property Timer saveTimer: Timer { interval: 500; onTriggered: root.savePending() }
  function savePending() {
    saveTimer.stop()
    var change = pending
    pending = null
    if (!change) return
    var body = Model.readingPlace(change.blocks, change.index)
    if (!body) return
    var path = Model.placePath(change.row)
    if (writes[path]) writes[path].next = body
    else sendPlace(path, body)
  }

  function sendPlace(path, body) {
    writes[path] = {}
    service.request("PUT", path, body, function(status) {
      var next = root.writes[path].next
      delete root.writes[path]
      if (next) root.sendPlace(path, next)
      else if (status !== 200 && root.shown && Model.placePath(root.shown) === path)
        root.line = service.problem(status)
    })
  }

  function step(by) {
    if (!piece || !piece.blocks.length) return
    var next = Math.max(0, Math.min(piece.blocks.length - 1, cursor + by))
    if (next === cursor) return
    cursor = next
    if (Model.appAsk(shown)) {
      pending = { row: shown, blocks: piece.blocks, index: cursor }
      saveTimer.restart()
    }
    reveal()
  }

  function turn(by) {
    var next = Math.max(0, Math.min(rows.length - 1, index + by))
    if (next === index) return
    index = next
    load()
  }

  // The paragraph you are on sits a third of the way down the page.
  function reveal() {
    var block = blocks.itemAt(cursor)
    if (!block) return flick.contentY = 0
    var top = block.y + article.y - flick.height / 3
    flick.contentY = Math.max(0, Math.min(flick.contentHeight - flick.height, top))
  }

  function reset() {
    writes = ({})
    pending = null
    close()
    loadSeq++
    list = null
    shown = null
    piece = null
    line = ""
    help = false
    cursor = 0
  }

  function close() { window.visible = false }

  function key(event) {
    var text = event.text
    if (text === "?") help = !help
    else if (event.key === Qt.Key_Escape && help) help = false
    else if (text === "q" || event.key === Qt.Key_Escape) close()
    else if (text === "j" || event.key === Qt.Key_Down) step(1)
    else if (text === "k" || event.key === Qt.Key_Up) step(-1)
    else if (text === "n") turn(1)
    else if (text === "p") turn(-1)
    else if (text === "o" && shown) service.visit(shown.path)
    else if (Model.PLACES[text - 1]) service.visit(Model.PLACES[text - 1][1])
    else return
    event.accepted = true
  }

  FloatingWindow {
    id: window
    onVisibleChanged: if (!visible) root.savePending()
    title: "Noeis"
    visible: false
    color: root.bg
    implicitWidth: 1120
    implicitHeight: 780
    minimumSize: Qt.size(420, 320)

    Item {
      id: page
      anchors.fill: parent
      focus: true
      Keys.onPressed: function(event) { root.key(event) }
      LayoutMirroring.enabled: root.mirrored
      LayoutMirroring.childrenInherit: true

      readonly property bool wide: width >= 760
      readonly property real gutter: Style.space(24)

      // ---- The list, beside the piece when there is room.
      Column {
        id: listColumn
        visible: page.wide
        x: root.mirrored ? page.width - width - page.gutter : page.gutter
        y: page.gutter
        width: page.wide ? Style.space(260) : 0
        spacing: Style.space(4)

        Text {
          width: parent.width
          text: strings.t(root.list ? "Search" : "Reading")
          textFormat: Text.PlainText
          color: root.fg
          opacity: root.muted
          font.family: Style.font.family
          font.pixelSize: Style.font.caption
          font.letterSpacing: 1.2
          font.capitalization: Font.AllUppercase
          bottomPadding: Style.space(6)
        }

        ListView {
          width: parent.width
          height: Math.max(0, page.height - y - 2 * page.gutter - hint.height)
          clip: true
          currentIndex: root.index
          model: root.rows
          delegate: Rectangle {
            id: listRow
            required property var modelData
            required property int index
            width: listColumn.width
            height: rowText.implicitHeight + Style.space(12)
            radius: Style.cornerRadius
            color: root.index === index ? Style.controlFill(false, true, root.fg, root.accent) : "transparent"

            Column {
              id: rowText
              x: Style.space(8)
              width: parent.width - Style.space(16)
              anchors.verticalCenter: parent.verticalCenter
              spacing: Style.space(2)

              Text {
                width: parent.width
                text: listRow.modelData.title || (root.piece && root.shown === listRow.modelData ? root.piece.title : "")
                textFormat: Text.PlainText
                wrapMode: Text.Wrap
                maximumLineCount: 2
                elide: Text.ElideRight
                color: root.fg
                font.family: Style.font.family
                font.pixelSize: Style.font.body
              }

              Text {
                width: parent.width
                visible: text !== ""
                text: Model.readingDetail(listRow.modelData, strings)
                textFormat: Text.PlainText
                elide: Text.ElideRight
                color: root.fg
                opacity: root.muted
                font.family: Style.font.family
                font.pixelSize: Style.font.caption
              }
            }

            MouseArea {
              anchors.fill: parent
              cursorShape: Qt.PointingHandCursor
              onClicked: {
                root.index = listRow.index
                root.load()
                page.forceActiveFocus()
              }
            }
          }
        }

        Text {
          id: hint
          width: parent.width
          text: strings.t("? for keys")
          textFormat: Text.PlainText
          color: root.fg
          opacity: root.muted * 0.8
          topPadding: Style.space(10)
          font.family: Style.font.family
          font.pixelSize: Style.font.caption
        }
      }

      // ---- The piece.
      Flickable {
        id: flick
        readonly property real beside: page.wide ? listColumn.width + 2 * page.gutter : 0
        x: root.mirrored ? 0 : beside
        width: page.width - beside
        height: page.height
        contentHeight: article.y + article.height + page.gutter * 2
        clip: true
        boundsBehavior: Flickable.StopAtBounds

        Behavior on contentY {
          NumberAnimation { duration: Style.duration(160); easing.type: Easing.OutCubic }
        }

        Column {
          id: article
          // A line a reader's eye can follow, centred in what is left.
          width: Math.min(flick.width - page.gutter * 2, Style.space(680))
          x: (flick.width - width) / 2
          y: page.gutter
          spacing: Style.space(14)

          // Without the list beside it, where you are in it.
          Text {
            visible: !page.wide && root.rows.length > 0
            text: strings.t(root.list ? "Search" : "Reading") + "  ·  " + Commons.I18n.formatNumber(root.index + 1) + " / " + Commons.I18n.formatNumber(root.rows.length) + "  ·  n  p"
            textFormat: Text.PlainText
            color: root.fg
            opacity: root.muted
            font.family: Style.font.family
            font.pixelSize: Style.font.caption
          }

          Text {
            width: parent.width
            visible: text !== ""
            text: root.line
            textFormat: Text.PlainText
            wrapMode: Text.Wrap
            color: root.fg
            opacity: root.muted
            font.family: Style.font.family
            font.pixelSize: Style.font.body
          }

          Text {
            width: parent.width
            visible: root.piece !== null
            text: root.piece ? root.piece.title : ""
            textFormat: Text.PlainText
            wrapMode: Text.Wrap
            color: root.fg
            font.family: Style.font.family
            font.pixelSize: Style.font.display
            font.weight: Font.DemiBold
          }

          Text {
            width: parent.width
            visible: root.piece !== null && text !== ""
            text: root.piece ? root.piece.byline : ""
            textFormat: Text.PlainText
            color: root.fg
            opacity: root.muted
            font.family: Style.font.family
            font.pixelSize: Style.font.bodySmall
          }

          Repeater {
            id: blocks
            model: root.piece ? root.piece.blocks : []

            Item {
              id: block
              required property var modelData
              required property int index
              readonly property bool quote: modelData.kind === "quote"
              width: article.width
              height: blockText.implicitHeight

              // The paragraph you are on, marked in the margin.
              Rectangle {
                x: -Style.space(14)
                width: 2
                height: parent.height
                radius: 1
                color: root.accent
                visible: root.cursor === block.index
              }

              Rectangle {
                visible: block.quote
                width: 2
                height: parent.height
                color: root.fg
                opacity: 0.25
              }

              Text {
                id: blockText
                x: block.quote ? Style.space(16) : 0
                width: parent.width - x
                text: (block.modelData.kind === "item" ? "•  " : "") + block.modelData.text
                textFormat: Text.PlainText
                wrapMode: Text.Wrap
                lineHeight: block.modelData.kind === "heading" ? 1.1 : 1.45
                color: root.fg
                font.family: "serif"
                font.pixelSize: block.modelData.kind === "heading" ? Math.round(Style.font.heading * 1.25) : Style.font.heading
                font.weight: block.modelData.kind === "heading" ? Font.DemiBold : Font.Normal
                font.italic: block.quote
                topPadding: block.modelData.kind === "heading" ? Style.space(10) : 0
              }

              MouseArea {
                anchors.fill: parent
                onClicked: {
                  root.step(block.index - root.cursor)
                  page.forceActiveFocus()
                }
              }
            }
          }
        }
      }

      // ---- The keys, on ?.
      Rectangle {
        visible: root.help
        anchors.centerIn: parent
        width: sheet.implicitWidth + Style.space(40)
        height: sheet.implicitHeight + Style.space(32)
        radius: Style.cornerRadius
        color: root.bg
        border.color: root.accent
        border.width: 1

        Grid {
          id: sheet
          anchors.centerIn: parent
          columns: 2
          columnSpacing: Style.space(24)
          rowSpacing: Style.space(8)

          Repeater {
            model: root.keys.length * 2

            Text {
              required property int index
              readonly property var pair: root.keys[Math.floor(index / 2)]
              text: pair[index % 2]
              textFormat: Text.PlainText
              color: index % 2 ? root.fg : root.accent
              font.family: Style.font.family
              font.pixelSize: Style.font.body
            }
          }
        }
      }
    }
  }
}
