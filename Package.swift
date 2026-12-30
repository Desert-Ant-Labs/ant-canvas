// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "AntCanvas",
    platforms: [
        .macOS(.v14),
        .iOS(.v17),
    ],
    products: [
        .library(
            name: "AntCanvasKit",
            targets: ["AntCanvasKit"]
        ),
    ],
    targets: [
        .target(
            name: "AntCanvasKit",
            resources: [
                .copy("Resources/ant-canvas.iife.js"),
                .copy("Resources/ant-canvas.runtime.iife.js"),
                .copy("Resources/ant-canvas.bundle.js"),
                .copy("Resources/ant-canvas.css"),
            ]
        ),
        .testTarget(
            name: "AntCanvasKitTests",
            dependencies: ["AntCanvasKit"]
        ),
    ]
)
