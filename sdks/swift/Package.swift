// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "LaunchSoftly",
    platforms: [.iOS(.v13), .macOS(.v11)],
    products: [
        .library(name: "LaunchSoftly", targets: ["LaunchSoftly"]),
    ],
    targets: [
        .target(name: "LaunchSoftly"),
        .testTarget(name: "LaunchSoftlyTests", dependencies: ["LaunchSoftly"]),
    ]
)
