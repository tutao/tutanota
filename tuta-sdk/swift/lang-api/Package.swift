// swift-tools-version: 6.0
// The swift-tools-version declares the minimum version of Swift required to build this package.

import PackageDescription

/// Hand-written Swift implementation of src/lang-api, depended on by all transpiled targets.
/// It is a package of its own, so that it can be built and tested while the transpiled targets don't compile.
let package = Package(
  name: "lang-api",
  products: [
    .library(name: "LangApi", targets: ["LangApi"])
  ],
  targets: [
    .target(name: "LangApi"),
    .testTarget(name: "LangApiTests", dependencies: ["LangApi"]),
  ]
)
