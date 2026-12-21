// swift-tools-version: 6.0
// The swift-tools-version declares the minimum version of Swift required to build this package.

import PackageDescription

let package = Package(
  name: "PlatformKit",
  products: [
    .library(
      name: "LangApi",
      targets: ["LangApi"]
    )
  ],
  targets: [
    .target(
      name: "LangApi",
      path: "Sources/LangApi"
    )
  ]
)
