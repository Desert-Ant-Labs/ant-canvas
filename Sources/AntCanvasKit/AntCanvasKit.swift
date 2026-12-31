import Foundation
#if canImport(JavaScriptCore)
import JavaScriptCore
#endif

/// Lightweight theme override passed to AntCanvas from Swift apps (Swarm, Desert Ant CLI).
public struct AntCanvasTheme: Encodable, Sendable, Equatable {
    public var preset: String?
    public var palette: String?
    public var font: String?
    public var mono: String?
    public var bg: String?
    public var surface: String?
    public var border: String?
    public var grid: String?
    public var ink: String?
    public var muted: String?
    public var accent: String?
    public var positive: String?
    public var negative: String?
    public var warning: String?
    public var primary: String?
    public var secondary: String?
    public var tertiary: String?
    public var others: [String]?
    public var series: [String]?
    public var radius: Double?
    public var footer: String?

    public init(
        preset: String? = nil,
        palette: String? = nil,
        font: String? = nil,
        mono: String? = nil,
        bg: String? = nil,
        surface: String? = nil,
        border: String? = nil,
        grid: String? = nil,
        ink: String? = nil,
        muted: String? = nil,
        accent: String? = nil,
        positive: String? = nil,
        negative: String? = nil,
        warning: String? = nil,
        primary: String? = nil,
        secondary: String? = nil,
        tertiary: String? = nil,
        others: [String]? = nil,
        series: [String]? = nil,
        radius: Double? = nil,
        footer: String? = nil
    ) {
        self.preset = preset
        self.palette = palette
        self.font = font
        self.mono = mono
        self.bg = bg
        self.surface = surface
        self.border = border
        self.grid = grid
        self.ink = ink
        self.muted = muted
        self.accent = accent
        self.positive = positive
        self.negative = negative
        self.warning = warning
        self.primary = primary
        self.secondary = secondary
        self.tertiary = tertiary
        self.others = others
        self.series = series
        self.radius = radius
        self.footer = footer
    }
}

public struct AntCanvasPaletteInfo: Sendable, Equatable, Identifiable {
    public let id: String
    public let label: String
    public let light: [String]
    public let dark: [String]

    public init(id: String, label: String, light: [String], dark: [String]) {
        self.id = id
        self.label = label
        self.light = light
        self.dark = dark
    }
}

public struct AntCanvasValidationIssue: Sendable, Equatable {
    public let line: Int
    public let severity: String
    public let message: String

    public init(line: Int, severity: String, message: String) {
        self.line = line
        self.severity = severity
        self.message = message
    }
}

public enum AntCanvasError: LocalizedError {
    case missingResource(String)
    case runtimeUnavailable
    case evaluationFailed(String)

    public var errorDescription: String? {
        switch self {
        case .missingResource(let name):
            return "Missing bundled AntCanvasKit resource: \(name)"
        case .runtimeUnavailable:
            return "JavaScriptCore is unavailable on this platform."
        case .evaluationFailed(let detail):
            return "AntCanvas evaluation failed: \(detail)"
        }
    }
}

/// Shared Swift runtime for `@desert-ant/ant-canvas`.
/// Runs the exact bundled JS engine in-process via JavaScriptCore on macOS and iOS
/// with zero network access and zero external runtime dependencies.
public enum AntCanvasKit {
    private static func loadResource(_ name: String, ext: String) -> String? {
        guard let url = Bundle.module.url(forResource: name, withExtension: ext) else { return nil }
        return try? String(contentsOf: url, encoding: .utf8)
    }

    public static let iifeJS: String = loadResource("ant-canvas.iife", ext: "js") ?? ""
    public static let runtimeJS: String = loadResource("ant-canvas.runtime.iife", ext: "js") ?? ""
    public static let bundleJS: String = loadResource("ant-canvas.bundle", ext: "js") ?? ""
    public static let css: String = loadResource("ant-canvas", ext: "css") ?? ""

    /// Built-in chart palettes loaded directly from the bundled `AntCanvas.CHART_PALETTES`
    /// so Swift host apps (Swarm, CLI) never duplicate hex tables.
    public static let palettes: [AntCanvasPaletteInfo] = {
        #if canImport(JavaScriptCore)
        guard !iifeJS.isEmpty, let ctx = JSContext() else { return [] }
        ctx.evaluateScript(iifeJS)
        guard let raw = ctx.evaluateScript(
            "Object.entries((globalThis.AntCanvas && globalThis.AntCanvas.CHART_PALETTES) || {}).map(([id, def]) => ({ id, label: def.label, light: def.light, dark: def.dark }))"
        )?.toArray() as? [[String: Any]] else {
            return []
        }
        return raw.compactMap { dict in
            guard let id = dict["id"] as? String,
                  let label = dict["label"] as? String,
                  let light = dict["light"] as? [String],
                  let dark = dict["dark"] as? [String]
            else { return nil }
            return AntCanvasPaletteInfo(id: id, label: label, light: light, dark: dark)
        }
        #else
        return []
        #endif
    }()

    /// Recognizes a fenced ```canvas / ```viz / ```chart block and returns its inner body,
    /// or `nil` for ordinary Markdown or code blocks.
    public static func fencedCanvasBody(in block: String) -> String? {
        let lines = block.replacingOccurrences(of: "\r\n", with: "\n")
            .split(separator: "\n", omittingEmptySubsequences: false)
            .map(String.init)
        guard let firstIdx = lines.firstIndex(where: { !$0.trimmingCharacters(in: .whitespaces).isEmpty }) else {
            return nil
        }
        let opener = lines[firstIdx].trimmingCharacters(in: .whitespaces)
        guard opener.hasPrefix("```") || opener.hasPrefix("~~~") else { return nil }
        let ch = opener.first!
        let count = opener.prefix(while: { $0 == ch }).count
        guard count >= 3 else { return nil }
        let lang = opener.dropFirst(count).trimmingCharacters(in: .whitespaces).lowercased()
        guard lang == "canvas" || lang == "viz" || lang == "chart" else { return nil }

        var body: [String] = []
        var closed = false
        for i in (firstIdx + 1)..<lines.count {
            let trimmed = lines[i].trimmingCharacters(in: .whitespaces)
            if trimmed.count >= count && trimmed.allSatisfy({ $0 == ch }) {
                closed = true
                // Only treat the whole block as a single canvas fence if nothing follows the closer.
                let trailing = lines[(i + 1)...].contains { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
                if trailing { return nil }
                break
            }
            body.append(lines[i])
        }
        guard closed else { return nil }
        return body.joined(separator: "\n")
    }

    #if canImport(JavaScriptCore)
    private static let jsLock = NSLock()
    private static nonisolated(unsafe) var sharedVM: JSVirtualMachine?
    private static nonisolated(unsafe) var sharedContext: JSContext?

    private static func withJSContext<T>(_ body: (JSContext, () -> String?) throws -> T) throws -> T {
        jsLock.lock()
        defer { jsLock.unlock() }
        if sharedContext == nil {
            guard !iifeJS.isEmpty else { throw AntCanvasError.missingResource("ant-canvas.iife.js") }
            guard let vm = JSVirtualMachine(), let ctx = JSContext(virtualMachine: vm) else {
                throw AntCanvasError.runtimeUnavailable
            }
            var initErr: String?
            ctx.exceptionHandler = { _, exc in initErr = exc?.toString() }
            ctx.evaluateScript("var globalThis = this;")
            ctx.evaluateScript(iifeJS)
            if let initErr { throw AntCanvasError.evaluationFailed(initErr) }
            sharedVM = vm
            sharedContext = ctx
        }
        guard let ctx = sharedContext else { throw AntCanvasError.runtimeUnavailable }
        var callErr: String?
        ctx.exceptionHandler = { _, exc in callErr = exc?.toString() }
        defer { ctx.exceptionHandler = nil }
        return try body(ctx, { callErr })
    }
    #endif

    /// Validates a single `canvas` / `viz` / `chart` block source string.
    public static func validate(_ source: String) -> [AntCanvasValidationIssue] {
        #if canImport(JavaScriptCore)
        do {
            return try withJSContext { ctx, jsErr in
                guard let fn = ctx.objectForKeyedSubscript("AntCanvas")?.objectForKeyedSubscript("validateViz"),
                      let res = fn.call(withArguments: [source])
                else {
                    return [AntCanvasValidationIssue(line: 1, severity: "error", message: jsErr() ?? "Validation engine unavailable.")]
                }
                if let err = jsErr() {
                    return [AntCanvasValidationIssue(line: 1, severity: "error", message: err)]
                }
                guard !(res.objectForKeyedSubscript("valid")?.toBool() ?? true) else { return [] }
                guard let rawIssues = res.objectForKeyedSubscript("issues")?.toArray() as? [[String: Any]] else {
                    return [AntCanvasValidationIssue(line: 1, severity: "error", message: "Invalid canvas block.")]
                }
                return rawIssues.map { item in
                    AntCanvasValidationIssue(
                        line: (item["line"] as? Int) ?? 1,
                        severity: (item["severity"] as? String) ?? "error",
                        message: (item["message"] as? String) ?? "Invalid canvas block."
                    )
                }
            }
        } catch {
            return [AntCanvasValidationIssue(line: 1, severity: "error", message: error.localizedDescription)]
        }
        #else
        return []
        #endif
    }

    /// Compiles a full Markdown document (frontmatter, prose, tables, and canvas blocks)
    /// into one standalone offline HTML file.
    public static func compileDocument(
        markdown: String,
        theme: AntCanvasTheme? = nil,
        themeCascade: [AntCanvasTheme] = []
    ) throws -> String {
        guard !iifeJS.isEmpty else { throw AntCanvasError.missingResource("ant-canvas.iife.js") }
        guard !css.isEmpty else { throw AntCanvasError.missingResource("ant-canvas.css") }
        guard !runtimeJS.isEmpty else { throw AntCanvasError.missingResource("ant-canvas.runtime.iife.js") }

        #if canImport(JavaScriptCore)
        return try withJSContext { ctx, jsErr in
            var cascadeObjs: [[String: Any]] = []
            for layer in themeCascade {
                if let dict = encodeDict(layer) { cascadeObjs.append(dict) }
            }
            if let theme, let dict = encodeDict(theme) {
                cascadeObjs.append(dict)
            }

            let opts: [String: Any] = [
                "cssText": css,
                "runtimeJs": runtimeJS,
                "themeCascade": cascadeObjs,
                "standalone": true,
            ]
            guard let fn = ctx.objectForKeyedSubscript("AntCanvas")?.objectForKeyedSubscript("compileDocument"),
                  let out = fn.call(withArguments: [markdown, opts])
            else {
                throw AntCanvasError.evaluationFailed(jsErr() ?? "compileDocument unavailable")
            }
            if let err = jsErr() { throw AntCanvasError.evaluationFailed(err) }
            let html = out.toString() ?? ""
            guard html.hasPrefix("<!doctype html>") else {
                throw AntCanvasError.evaluationFailed("Unexpected HTML output")
            }
            return html
        }
        #else
        throw AntCanvasError.runtimeUnavailable
        #endif
    }

    /// Builds a self-contained HTML document for rendering a single canvas block inside
    /// a `WKWebView` (for Swarm Markdown previews and chat messages), with auto-height reporting
    /// and native `webkit.messageHandlers.antCanvas` Copy/Save actions.
    public static func embedHTML(block: String, theme: AntCanvasTheme? = nil) -> String {
        let blockJSON = encodeJSONString(block)
        let themeJSON = theme.flatMap { encodeJSONString($0) } ?? "null"
        let isDark = (theme?.preset == "dark")
        let fallbackBg = isDark ? "#101216" : "#fbfaf4"
        let bg = sanitizeColor(theme?.bg) ?? fallbackBg
        let safeBundle = bundleJS.replacingOccurrences(of: "</script>", with: "<\\/script>", options: .caseInsensitive)

        return """
        <!doctype html>
        <html lang="en" data-av-theme="\(isDark ? "dark" : "light")">
        <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="color-scheme" content="\(isDark ? "dark" : "light")">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob: data:; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'; worker-src 'none';">
        <style>
        html, body { margin: 0; padding: 0; background: \(bg); overflow: hidden; }
        #av-host > .av-card { margin: 0; }
        </style>
        </head>
        <body>
        <div id="av-host"></div>
        <script>
        \(safeBundle)
        (function() {
          var host = document.getElementById("av-host");
          var src = \(blockJSON);
          var theme = \(themeJSON);
          var lastW = 0;
          function mountForWidth() {
            if (!window.AntCanvas || !host) return;
            var cw = Math.round(host.clientWidth || document.documentElement.clientWidth || 0);
            var targetW = cw > 120 ? Math.max(270, Math.min(760, cw - 36)) : 0;
            if (lastW > 0 && Math.abs(targetW - lastW) < 24) return;
            lastW = targetW;
            var opts = theme ? { theme: theme } : {};
            if (targetW > 0) opts.width = targetW;
            window.AntCanvas.mountCanvas(host, src, opts);
          }
          mountForWidth();
          var lastH = 0;
          function reportHeight() {
            var h = Math.ceil(host ? host.getBoundingClientRect().height : (document.documentElement.scrollHeight || 120));
            if (h > 0 && h !== lastH && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.antCanvas) {
              lastH = h;
              window.webkit.messageHandlers.antCanvas.postMessage({ action: "resize", height: h });
            }
          }
          if (typeof ResizeObserver !== "undefined" && host) {
            new ResizeObserver(function() {
              mountForWidth();
              reportHeight();
            }).observe(host);
          }
          window.addEventListener("load", reportHeight);
          setTimeout(reportHeight, 40);
          setTimeout(reportHeight, 180);
        })();
        </script>
        </body>
        </html>
        """
    }

    /// Validates a Scratchpad payload (`html`, `svg`, or `canvas`) before saving or rendering.
    public static func validateScratchpad(kind: String, content: String, title: String? = nil) -> [AntCanvasValidationIssue] {
        #if canImport(JavaScriptCore)
        do {
            return try withJSContext { ctx, jsErr in
                guard let fn = ctx.objectForKeyedSubscript("AntCanvas")?.objectForKeyedSubscript("validateScratchpad") else {
                    return [AntCanvasValidationIssue(line: 1, severity: "error", message: "Scratchpad validator unavailable.")]
                }
                var spec: [String: Any] = ["kind": kind, "content": content]
                if let title { spec["title"] = title }
                guard let res = fn.call(withArguments: [spec]) else {
                    return [AntCanvasValidationIssue(line: 1, severity: "error", message: jsErr() ?? "Scratchpad validation failed.")]
                }
                if let err = jsErr() {
                    return [AntCanvasValidationIssue(line: 1, severity: "error", message: err)]
                }
                guard !(res.objectForKeyedSubscript("valid")?.toBool() ?? true) else { return [] }
                guard let rawIssues = res.objectForKeyedSubscript("issues")?.toArray() as? [[String: Any]] else {
                    return [AntCanvasValidationIssue(line: 1, severity: "error", message: "Invalid scratchpad content.")]
                }
                return rawIssues.map { item in
                    AntCanvasValidationIssue(
                        line: (item["line"] as? Int) ?? 1,
                        severity: (item["severity"] as? String) ?? "error",
                        message: (item["message"] as? String) ?? "Invalid scratchpad content."
                    )
                }
            }
        } catch {
            return [AntCanvasValidationIssue(line: 1, severity: "error", message: error.localizedDescription)]
        }
        #else
        return []
        #endif
    }

    /// Compiles a Scratchpad (`app`, `html`, `svg`, or `canvas`) into a strict-CSP offline HTML document
    /// with preloaded `--av-*` design kit, `window.AntSketch`, and live theme/PNG/error `postMessage` bridge.
    public static func buildScratchpadHTML(
        kind: String,
        content: String,
        title: String? = nil,
        theme: AntCanvasTheme? = nil,
        includeCanvas: Bool = false
    ) throws -> String {
        guard !iifeJS.isEmpty else { throw AntCanvasError.missingResource("ant-canvas.iife.js") }
        #if canImport(JavaScriptCore)
        return try withJSContext { ctx, jsErr in
            guard let fn = ctx.objectForKeyedSubscript("AntCanvas")?.objectForKeyedSubscript("buildScratchpadHtml") else {
                throw AntCanvasError.evaluationFailed("buildScratchpadHtml unavailable")
            }
            var spec: [String: Any] = ["kind": kind, "content": content]
            if let title { spec["title"] = title }
            let needsCanvas = includeCanvas || kind == "canvas" || kind == "app" || content.contains("AntCanvas")
            var opts: [String: Any] = [
                "includeCanvas": includeCanvas,
            ]
            if needsCanvas {
                opts["bundleJs"] = bundleJS
            }
            if let theme, let dict = encodeDict(theme) {
                opts["theme"] = dict
                opts["preferDark"] = (theme.preset == "dark")
            }
            guard let out = fn.call(withArguments: [spec, opts]) else {
                throw AntCanvasError.evaluationFailed(jsErr() ?? "buildScratchpadHtml returned nil")
            }
            if let err = jsErr() { throw AntCanvasError.evaluationFailed(err) }
            return out.toString() ?? ""
        }
        #else
        throw AntCanvasError.runtimeUnavailable
        #endif
    }

    #if canImport(JavaScriptCore)
    /// Test helper: triggers a JS exception inside `withJSContext` to verify zero SE-0176 exclusivity conflicts.
    internal static func _triggerJSExceptionForTesting() -> String? {
        (try? withJSContext { ctx, jsErr -> String? in
            _ = ctx.evaluateScript("throw new Error('synthetic-js-exc');")
            return jsErr()
        }) ?? nil
    }
    #endif

    /// Injects the offline `ant-canvas` bundle into any standalone HTML artifact that references
    /// `ant-canvas.bundle.js` (or `ant-canvas.js`), so artifacts render offline inside WKWebView.
    public static func injectBundle(into html: String) -> String {
        guard !bundleJS.isEmpty else { return html }
        let safeBundle = bundleJS.replacingOccurrences(of: "</script>", with: "<\\/script>", options: .caseInsensitive)
        let inlineScript = "<script>\(safeBundle)</script>"
        let pattern = #"<script\b[^>]*\bsrc=["'][^"']*ant-canvas(?:\.bundle|\.iife)?\.js["'][^>]*>\s*</script>"#
        if let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) {
            let range = NSRange(html.startIndex..<html.endIndex, in: html)
            if regex.firstMatch(in: html, range: range) != nil {
                return regex.stringByReplacingMatches(
                    in: html,
                    range: range,
                    withTemplate: NSRegularExpression.escapedTemplate(for: inlineScript)
                )
            }
        }
        return html
    }

    private static func encodeDict<T: Encodable>(_ value: T) -> [String: Any]? {
        guard let data = try? JSONEncoder().encode(value),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              !obj.isEmpty
        else { return nil }
        return obj
    }

    private static func sanitizeColor(_ raw: String?) -> String? {
        guard let raw else { return nil }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed.count <= 48 else { return nil }
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#(),.% -")
        guard trimmed.unicodeScalars.allSatisfy({ allowed.contains($0) }) else { return nil }
        return trimmed
    }

    private static func encodeJSONString<T: Encodable>(_ value: T) -> String {
        guard let data = try? JSONEncoder().encode(value),
              let str = String(data: data, encoding: .utf8)
        else { return "null" }
        return str.replacingOccurrences(of: "<", with: "\\u003c")
    }
}
