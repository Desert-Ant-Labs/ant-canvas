import Testing
@testable import AntCanvasKit

@Test func bundledAssetsLoadCleanly() {
    #expect(!AntCanvasKit.iifeJS.isEmpty)
    #expect(!AntCanvasKit.runtimeJS.isEmpty)
    #expect(!AntCanvasKit.bundleJS.isEmpty)
    #expect(!AntCanvasKit.css.isEmpty)
}

@Test func fencedCanvasBodyExtractsCanvasVizAndChartOnly() {
    let valid = """
    ```canvas
    type: bar
    | A | B |
    | --- | --- |
    | X | 10 |
    ```
    """
    #expect(AntCanvasKit.fencedCanvasBody(in: valid)?.contains("type: bar") == true)

    let swiftCode = """
    ```swift
    let x = 1
    ```
    """
    #expect(AntCanvasKit.fencedCanvasBody(in: swiftCode) == nil)
}

@Test func validateCatchesMalformedBlocksAndAcceptsValidOnes() {
    let ok = "type: bar\ntitle: Speed\n| A | B |\n| --- | --- |\n| X | 12s |"
    #expect(AntCanvasKit.validate(ok).isEmpty)

    let bad = "type: unknown_kind\n| A | B |\n| 1 | 2 |"
    let issues = AntCanvasKit.validate(bad)
    #expect(issues.count == 1)
    #expect(issues[0].message.contains("Unknown chart type"))
}

@Test func compileDocumentAppliesThemeAndStaysOffline() throws {
    let md = """
    ---
    title: Q4 Board Update
    ---

    ## Metrics

    ```canvas
    type: kpi
    | Metric | Value | Change |
    | Revenue | €1.42M | +18.4% |
    ```
    """
    let html = try AntCanvasKit.compileDocument(
        markdown: md,
        theme: AntCanvasTheme(preset: "neutral", accent: "#2563eb", footer: "Acme Internal")
    )
    #expect(html.hasPrefix("<!doctype html>"))
    #expect(html.contains("--av-accent:#2563eb"))
    #expect(html.contains("Acme Internal"))
    #expect(!html.contains("cdn.jsdelivr.net"))
    #expect(!html.contains("fonts.googleapis.com"))
}

@Test func embedHtmlIncludesAutoResizeAndCsp() {
    let html = AntCanvasKit.embedHTML(
        block: "type: bar\n| A | B |\n| --- | --- |\n| X | 5 |",
        theme: AntCanvasTheme(preset: "dark")
    )
    #expect(html.contains("Content-Security-Policy"))
    #expect(html.contains("webkit.messageHandlers.antCanvas"))
    #expect(html.contains("data-av-theme=\"dark\""))
}

@Test func palettesLoadDirectlyFromBundledEngine() {
    let palettes = AntCanvasKit.palettes
    #expect(palettes.count >= 6)
    #expect(palettes.first?.id == "editorial")
    #expect(palettes.first?.light.count == 9)
    #expect(palettes.first?.dark.count == 9)
    #expect(palettes.contains { $0.id == "focus" })
}
