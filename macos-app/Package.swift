// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "KAPAH",
    platforms: [
        .macOS(.v13)
    ],
    products: [
        .executable(name: "KAPAH", targets: ["KapahMac"])
    ],
    targets: [
        .executableTarget(
            name: "KapahMac",
            path: "Sources/KapahMac"
        ),
        .testTarget(
            name: "KapahMacTests",
            dependencies: ["KapahMac"],
            path: "Tests/KapahMacTests"
        )
    ]
)
