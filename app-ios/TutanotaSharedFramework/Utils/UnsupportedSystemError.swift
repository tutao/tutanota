/// Thrown when we are unable to perform an action due to an unsupported system configuration, such as a version that's too low or a platform that's not supported by this feature.
public struct UnsupportedSystemError: TutanotaError {
	public static let name: String = "de.tutao.tutashared.UnsupportedSystemError"
	public let message: String
	public let underlyingError: (any Error)?
	public init(message: String, underlyingError: (any Error)?) {
		self.message = message
		self.underlyingError = underlyingError
	}
	public init(message: String) { self.init(message: message, underlyingError: nil) }
}
