import Foundation

/// The shared reader stores anchors in whitespace-normalized UTF-16 text.
struct ReadingText {
    private let text: NSString
    private let rawOffsets: [Int]

    init(_ body: String) {
        var units: [UInt16] = []
        var offsets: [Int] = []
        var space: Int?
        for (index, unit) in body.utf16.enumerated() {
            if let scalar = Unicode.Scalar(unit), CharacterSet.whitespacesAndNewlines.contains(scalar) {
                space = space ?? index
                continue
            }
            if let space, !units.isEmpty {
                units.append(32)
                offsets.append(space)
            }
            space = nil
            units.append(unit)
            offsets.append(index)
        }
        text = String(decoding: units, as: UTF16.self) as NSString
        rawOffsets = offsets
    }

    func place(from rawRange: NSRange) -> JSON? {
        guard let start = rawOffsets.firstIndex(where: { $0 >= rawRange.location }),
              rawOffsets[start] < NSMaxRange(rawRange) else { return nil }
        var end = rawOffsets.firstIndex(where: { $0 >= NSMaxRange(rawRange) }) ?? text.length
        if text.character(at: end - 1) == 32 { end -= 1 }
        guard end > start else { return nil }
        let visible = text.rangeOfComposedCharacterSequences(for: NSRange(location: start, length: min(end - start, 1600)))
        let after = NSMaxRange(visible)
        return [
            "anchor": [
                "text": .string(text.substring(with: visible)),
                "prefix": .string(slice(max(0, visible.location - 80), visible.location)),
                "suffix": .string(slice(after, min(text.length, after + 80))),
                "startOffsetApprox": .number(Double(visible.location))
            ],
            "ratio": .number(Double(visible.location) / Double(text.length))
        ]
    }

    func restore(_ place: JSON) -> (offset: Int, exact: Bool)? {
        guard !rawOffsets.isEmpty, let anchor = place["anchor"], let quote = anchor["text"]?.string else { return nil }
        let prefix = anchor["prefix"]?.raw ?? ""
        let suffix = anchor["suffix"]?.raw ?? ""
        var hits: [Int] = []
        var start = 0
        while start < text.length {
            let hit = text.range(of: quote, options: .literal, range: NSRange(location: start, length: text.length - start))
            guard hit.location != NSNotFound else { break }
            hits.append(hit.location)
            start = hit.location + 1
        }
        let length = (quote as NSString).length
        let contextual = hits.filter { index in
            let end = index + length
            return slice(max(0, index - prefix.utf16.count), index) == prefix
                && slice(end, min(text.length, end + suffix.utf16.count)) == suffix
        }
        let exact = contextual.count == 1 ? contextual.first
            : contextual.count > 1 ? contextual.first { Double($0) == anchor["startOffsetApprox"]?.double }
            : hits.count == 1 ? hits.first : nil
        if let exact { return (rawOffsets[exact], true) }
        guard let ratio = place["ratio"]?.double, (0...1).contains(ratio) else { return nil }
        let index = min(rawOffsets.count - 1, Int(Double(rawOffsets.count) * ratio))
        return (rawOffsets[index], false)
    }

    private func slice(_ start: Int, _ end: Int) -> String {
        text.substring(with: NSRange(location: start, length: end - start))
    }
}
