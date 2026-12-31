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

@Test func flowValidationAndScratchpadBuilderWorkInProcess() throws {
    let flow = """
    type: flow
    title: Request Pipeline
    direction: lr
    ---
    Client((User)) -> API[Gateway | accent]: HTTPS -> DB[(SQLite)]
    """
    #expect(AntCanvasKit.validate(flow).isEmpty)

    let badCdn = AntCanvasKit.validateScratchpad(
        kind: "html",
        content: "<script src=\"https://example.com/lib.js\"></script><div>Hi</div>"
    )
    #expect(!badCdn.isEmpty)

    let okIssues = AntCanvasKit.validateScratchpad(
        kind: "svg",
        content: "<svg width=\"320\" height=\"180\"><circle cx=\"60\" cy=\"60\" r=\"40\"/></svg>"
    )
    #expect(okIssues.isEmpty)

    let html = try AntCanvasKit.buildScratchpadHTML(
        kind: "html",
        content: "<div class=\"card\"><h2>Latency Simulator</h2></div>",
        title: "Latency Simulator",
        theme: AntCanvasTheme(preset: "dark", palette: "sage")
    )
    #expect(html.contains("Content-Security-Policy"))
    #expect(html.contains("window.AntSketch"))
    #expect(html.contains("Latency Simulator"))
    #expect(html.contains("data-theme=\"dark\""))

    let appSpec = """
    title: Quick Memory Estimator
    controls:
      - id: params
        min: 1
        max: 70
        value: 9
        unit: B
    ---
    return { kpis: [{ label: "RAM", value: (params * 0.6).toFixed(1) + " GB", hero: true }], chart: { type: "bar", title: "RAM", labels: ["Weights"], values: [params * 0.6] } };
    """
    let appVal = AntCanvasKit.validateScratchpad(kind: "app", content: appSpec)
    #expect(appVal.isEmpty)
    let appHtml = try AntCanvasKit.buildScratchpadHTML(kind: "app", content: appSpec, title: "Quick Memory Estimator")
    #expect(appHtml.contains("id=\"sp-app-root\""))
    #expect(appHtml.contains("globalThis.AntCanvas"))
    #expect(appHtml.contains("default-src 'none'"))
}

@Test func jsExceptionPathDoesNotTriggerExclusivityCrash() {
    #if canImport(JavaScriptCore)
    let err = AntCanvasKit._triggerJSExceptionForTesting()
    #expect(err?.contains("synthetic-js-exc") == true)
    #endif
}
