import UIKit
import CoreText

/// Breaks text into lines the way the device did.
///
/// The player must not wrap text itself: its fonts differ, so its lines would too. Each run is sent with the position and
/// width it had on the device instead.
enum TextLayout {
    struct Run: Equatable {
        var text: String
        var x: CGFloat
        /// Distance from the top of the layer to the baseline.
        var baseline: CGFloat
        var width: CGFloat
        var font: UIFont
        var color: CGColor
        var isUnderlined: Bool
        var isStruckThrough: Bool
    }

    private struct Line {
        var line: CTLine
        var string: NSAttributedString
        var width: CGFloat
        var ascent: CGFloat
        var height: CGFloat
        var spacing: CGFloat
    }

    static func runs(for text: ViewSnapshot.Text) -> [Run] {
        guard text.string.length > 0, text.area.width > 0 else { return [] }

        let lines = makeLines(for: text)
        let height = lines.reduce(0) { $0 + $1.height + $1.spacing } - (lines.last?.spacing ?? 0)
        var top = text.area.minY
        if text.verticalAlignment == .center {
            top += (text.area.height - height) / 2
        }

        var runs = [Run]()
        for line in lines {
            var left = text.area.minX
            switch text.alignment {
            case .center: left += (text.area.width - line.width) / 2
            case .right: left += text.area.width - line.width
            default: break
            }
            runs += makeRuns(of: line, left: left, baseline: top + line.ascent, traits: text.traits)
            top += line.height + line.spacing
        }
        return runs
    }

    private static func makeLines(for text: ViewSnapshot.Text) -> [Line] {
        let string = scaledToFit(text)
        let typesetter = CTTypesetterCreateWithAttributedString(string)
        let width = Double(text.area.width) + 0.5
        let wrapsByCharacter = text.lineBreakMode == .byCharWrapping
        let truncates = ![.byClipping, .byWordWrapping, .byCharWrapping].contains(text.lineBreakMode)

        var lines = [Line]()
        var start = 0
        var usedHeight: CGFloat = 0
        while start < string.length {
            var count = wrapsByCharacter
                ? CTTypesetterSuggestClusterBreak(typesetter, start, width)
                : CTTypesetterSuggestLineBreak(typesetter, start, width)
            count = max(1, count)
            var line = makeLine(string.attributedSubstring(from: NSRange(location: start, length: count)))

            // UIKit shows as many lines as fit, and always at least one.
            let next = start + count
            let heightAfterNext = usedHeight + (line.height + line.spacing) * 2 - line.spacing
            let isLast = (text.maximumLines > 0 && lines.count + 1 == text.maximumLines)
                || heightAfterNext > text.area.height + 1
            if isLast, next < string.length {
                // Middle and head truncation are shown at the end too: the hidden part is the same length.
                line = truncates
                    ? makeTruncatedLine(string, typesetter: typesetter, start: start, width: width)
                    : makeLine(string.attributedSubstring(from: NSRange(
                        location: start,
                        length: max(1, CTTypesetterSuggestClusterBreak(typesetter, start, width)))))
            }
            lines.append(line)
            if isLast { break }
            usedHeight += line.height + line.spacing
            start = next
        }
        return lines
    }

    private static func makeTruncatedLine(_ string: NSAttributedString,
                                          typesetter: CTTypesetter,
                                          start: Int,
                                          width: Double) -> Line {
        let ellipsis = NSAttributedString(string: "…", attributes: string.attributes(at: start, effectiveRange: nil))
        let ellipsisWidth = CTLineGetTypographicBounds(CTLineCreateWithAttributedString(ellipsis), nil, nil, nil)
        let count = CTTypesetterSuggestClusterBreak(typesetter, start, max(0, width - ellipsisWidth))
        let kept = NSMutableAttributedString(
            attributedString: string.attributedSubstring(from: NSRange(location: start, length: count)).trimmingEnd())
        kept.append(ellipsis)
        return makeLine(kept)
    }

    private static func makeLine(_ string: NSAttributedString) -> Line {
        let trimmed = string.trimmingEnd()
        let line = CTLineCreateWithAttributedString(trimmed)
        var ascent: CGFloat = 0
        var descent: CGFloat = 0
        let width = CTLineGetTypographicBounds(line, &ascent, &descent, nil)

        // A blank line is still as tall as its font.
        if trimmed.length == 0, let font = string.attribute(.font, at: 0, effectiveRange: nil) as? UIFont {
            ascent = font.ascender
            descent = -font.descender
        }
        let style = string.attribute(.paragraphStyle, at: 0, effectiveRange: nil) as? NSParagraphStyle
        var height = ascent + descent
        if let style {
            let natural = height
            height *= style.lineHeightMultiple > 0 ? style.lineHeightMultiple : 1
            height = max(height, style.minimumLineHeight)
            if style.maximumLineHeight > 0 { height = min(height, style.maximumLineHeight) }
            // UIKit puts the extra height above the text.
            ascent += height - natural
        }
        return Line(line: line,
                    string: trimmed,
                    width: CGFloat(width),
                    ascent: ascent,
                    height: height,
                    spacing: style?.lineSpacing ?? 0)
    }

    private static func makeRuns(of line: Line, left: CGFloat, baseline: CGFloat, traits: UITraitCollection) -> [Run] {
        guard let runs = CTLineGetGlyphRuns(line.line) as? [CTRun] else { return [] }

        return runs.compactMap { run in
            let range = CTRunGetStringRange(run)
            let text = (line.string.string as NSString)
                .substring(with: NSRange(location: range.location, length: range.length))
            guard CTRunGetGlyphCount(run) > 0,
                  !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }

            var position = CGPoint.zero
            CTRunGetPositions(run, CFRange(location: 0, length: 1), &position)
            let width = CTRunGetTypographicBounds(run, CFRange(location: 0, length: 0), nil, nil, nil)
            // The original attributes: the run's own font may be a fallback the player should pick for itself.
            let attributes = line.string.attributes(at: range.location, effectiveRange: nil)
            let color = attributes[.foregroundColor] as? UIColor ?? .black
            return Run(text: text,
                       x: left + position.x,
                       baseline: baseline - position.y,
                       width: CGFloat(width),
                       font: attributes[.font] as? UIFont ?? .systemFont(ofSize: 17),
                       color: color.resolvedColor(with: traits).cgColor,
                       isUnderlined: (attributes[.underlineStyle] as? Int ?? 0) != 0,
                       isStruckThrough: (attributes[.strikethroughStyle] as? Int ?? 0) != 0)
        }
    }

    /// Applies `UILabel.adjustsFontSizeToFitWidth`, which only affects a single line.
    private static func scaledToFit(_ text: ViewSnapshot.Text) -> NSAttributedString {
        guard text.maximumLines == 1, text.minimumScale < 1 else { return text.string }

        let width = CTLineGetTypographicBounds(CTLineCreateWithAttributedString(text.string), nil, nil, nil)
        guard width > Double(text.area.width) else { return text.string }

        let scale = max(text.minimumScale, text.area.width / CGFloat(width))
        let scaled = NSMutableAttributedString(attributedString: text.string)
        let all = NSRange(location: 0, length: scaled.length)
        text.string.enumerateAttribute(.font, in: all) { value, range, _ in
            guard let font = value as? UIFont else { return }
            scaled.addAttribute(.font, value: font.withSize(font.pointSize * scale), range: range)
        }
        return scaled
    }
}

private extension NSAttributedString {
    func trimmingEnd() -> NSAttributedString {
        let content = string as NSString
        let last = content.rangeOfCharacter(from: CharacterSet.whitespacesAndNewlines.inverted, options: .backwards)
        guard last.location != NSNotFound else { return NSAttributedString() }
        let end = last.location + last.length
        return end == length ? self : attributedSubstring(from: NSRange(location: 0, length: end))
    }
}
