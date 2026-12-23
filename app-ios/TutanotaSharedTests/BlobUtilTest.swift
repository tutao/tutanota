import Foundation
import Testing

@testable import TutanotaSharedFramework

struct BlobUtilTest {

	@Test func testJoinFiles() async throws {
		let tempFs = TempFs()
		let blobUtil = BlobUtil(tempFs: tempFs)
		let input = await tempFs.createInMemoryFile(data: Data())

		let outputUri = try await blobUtil.joinFiles(fileName: "output.file", fileUrlsToJoin: [input])
		// would be better to inject temp directories
		try! #expect(outputUri == "file://\(FileUtils.getDecryptedFolder())/output.file")
	}
	@Test func testJoinFiles_filenameHasPathComponents() async throws {
		let tempFs = TempFs()
		let blobUtil = BlobUtil(tempFs: tempFs)
		let input = await tempFs.createInMemoryFile(data: Data())

		let outputUri = try await blobUtil.joinFiles(fileName: "../output.file", fileUrlsToJoin: [input])
		// would be better to inject temp directories
		try! #expect(outputUri == "file://\(FileUtils.getDecryptedFolder())/.._output.file")
	}
}
