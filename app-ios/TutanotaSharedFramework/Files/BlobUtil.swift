//
//  Created by Tutao GmbH on 9/16/21.
//

import CryptoKit
import Foundation
import System

/**
 Functions for working with larger files from Blob Store
 */
public class BlobUtil {
	let tempFs: TempFs
	public init(tempFs: TempFs) { self.tempFs = tempFs }
	public func hashFile(fileUri: String) async throws -> String {
		let data = try await self.tempFs.readAsData(uri: fileUri)

		let hash = Data(CryptoKit.SHA256.hash(data: data)).subdata(in: 0..<6)
		return hash.base64EncodedString()
	}

	public func joinFiles(fileName: String, fileUrlsToJoin: [String]) async throws -> String {
		let fileName = sanitize(filename: fileName)

		let decryptedDir = try! FilePath(FileUtils.getDecryptedFolder())
		guard let outputFilePath = decryptedDir.lexicallyResolving(FilePath(fileName)) else {
			throw GenericTutanotaError(message: "joinFiles output file is not in the destination directory!")
		}
		let outputFileUri = URL(fileURLWithPath: outputFilePath.string)

		let createdFile = FileManager.default.createFile(atPath: outputFilePath.string, contents: nil, attributes: nil)
		guard createdFile else { throw FileError(message: "Could not create file \(outputFileUri)") }
		let outputFileHandle = try! FileHandle(forWritingTo: outputFileUri)

		for inputFile in fileUrlsToJoin {
			let fileContent = try await self.tempFs.readAsData(uri: inputFile)
			outputFileHandle.write(fileContent)
			try await self.tempFs.deleteFile(uri: inputFile)
		}
		return outputFileUri.absoluteString
	}
}
