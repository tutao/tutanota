<?php

namespace OCA\TutaMail\Controller;

use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\CORS;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\DataResponse;
use OCP\AppFramework\Http\Response;
use OCP\Http\Client\IClientService;
use OCP\IRequest;
use OCP\IURLGenerator;

class ProxyController extends Controller
{

	public const PROXY_AUTHORIZATION_HEADER = 'X-Tuta-Authorization';
	// See \OC\User\Manager::validateUserId() in Nextcloud server
	private const USER_ID = "(?!\.{1,2}/)[a-zA-Z0-9_.@'-](?:[a-zA-Z0-9 _.@'-]{0,62}[a-zA-Z0-9_.@'-])?";
	private IClientService $clientService;
	private IURLGenerator $urlGenerator;
	public static array $ALLOWED_ORIGINS = [
			'app.tuta.com',
			'app.test.tuta.com',
			'app.local.tuta.com',
			'assets.tutanota.com',
	];
	public static array $ALLOWED_PROXIES = [
			'GET' => [
			    "/^ocs\/v2\.php\/apps\/tutamail\/api\/v1\/version/",
			],
			'POST' => [
					'/^index\.php\/login\/v2/',
					'/^index\.php\/login\/v2\/poll/',
					'/^ocs\/v2\.php\/apps\/spreed\/api\/v4\/room/',
			],
			'PUT' => [
					'#^remote\.php/dav/files/' . self::USER_ID . '/.*#',
			]
	];

	public function __construct(string $AppName, IRequest $request, IClientService $clientService, IURLGenerator $urlGenerator)
	{
		parent::__construct($AppName, $request);
		$this->clientService = $clientService;
		$this->urlGenerator = $urlGenerator;

		$allPaths = array_merge(...array_values(ProxyController::$ALLOWED_PROXIES));
		ProxyController::$ALLOWED_PROXIES['OPTIONS'] = $allPaths;

		if ( PageController::isDebugMode() && !in_array('localhost', ProxyController::$ALLOWED_ORIGINS) ) {
		    array_push(ProxyController::$ALLOWED_ORIGINS, 'localhost');
		}
	}

	#[PublicPage]
	#[NoCSRFRequired]
	#[CORS]
	public function proxyPOST(string $targetUrl): Response
	{
		return $this->proxyRedirect($targetUrl);
	}

	#[PublicPage]
	#[NoCSRFRequired]
	#[CORS]
	public function proxyPUT(string $targetUrl): Response
	{
		return $this->proxyRedirect($targetUrl);
	}

	#[PublicPage]
	#[NoCSRFRequired]
	#[CORS]
	public function proxyGET(string $targetUrl): Response
	{
		return $this->proxyRedirect($targetUrl);
	}

	/**
	 * @throws ForbiddenProxyPathException
	 * @throws PreflightException
	 * @throws ForbiddenOriginException
	 */
	#[PublicPage]
	#[NoCSRFRequired]
	public function handleCors(string $path): Response
	{
		$origin = $this->request->getHeader('Origin');
		if ($origin === '') {
			throw new PreflightException("Origin header not set");
		}
 		$this->ensureAllowedProxyUrl($path, $origin);

		$response = new Response();
		$response->addHeader('Access-Control-Allow-Origin', $origin);
		$response->addHeader('Access-Control-Allow-Credentials', 'true');
		$response->addHeader('Access-Control-Allow-Methods',
				'GET, POST, PUT, DELETE, OPTIONS, PROPFIND, MKCOL, MOVE, COPY');
		$response->addHeader('Access-Control-Allow-Headers',
				'Authorization, Content-Type, Depth, Destination, Overwrite, '
				. 'OCS-APIRequest, X-Requested-With, requesttoken, if-none-match, X-NC-WebDAV-Auto-Mkcol, '
				. self::PROXY_AUTHORIZATION_HEADER);
		$response->addHeader('Access-Control-Max-Age', '3600');
		$response->addHeader('Vary', 'Origin');
		$response->setStatus(Http::STATUS_NO_CONTENT);
		return $response;
	}

	/**
	 * @throws ForbiddenProxyPathException
	 * @throws ForbiddenOriginException
	 */
	private function proxyRedirect(string $targetUrl): DataResponse
	{

		$origin = $this->request->getHeader('Origin') ?? "";
		$this->ensureAllowedProxyUrl($targetUrl, $origin);

		// 1. Change the URL to your new destination
		$baseUrl = $this->urlGenerator->getAbsoluteURL('');
		$newUrl = $baseUrl . ltrim($targetUrl, '/');


		// 2. Get the original method (GET, POST, PUT, etc.)
		$method = $this->request->getMethod();

		// 3. Extract all incoming headers
		$headers = $this->getAllRequestHeaders();

		// Remove headers that shouldn't be proxied verbatim
		unset($headers['Host'], $headers['Origin']);
		if (isset($headers[self::PROXY_AUTHORIZATION_HEADER])) {
			$headers['Authorization'] = $headers[self::PROXY_AUTHORIZATION_HEADER];
			unset($headers[self::PROXY_AUTHORIZATION_HEADER]);
		}
		$headers['User-Agent'] = 'Tuta App'; // identify as Tuta for the AppToken
		// Overwrite client-supplied X-Forwarded-For. getRemoteAddress() resolves through this
		// Nextcloud instance's own trusted_proxies config when present; without
		// that config it degrades to REMOTE_ADDR, which is still not
		// attacker-controlled.
		$headers['X-Forwarded-For'] = $this->request->getRemoteAddress();

		// 4. Set up the options for the new client
		$options = [
				'headers' => $headers,
				'nextcloud' => ['allow_local_address' => true]
		];

		// 5. Attach query parameters or raw body depending on the method
		if ($method === 'GET') {
			$options['query'] = $this->request->getParams();
		} else {
			$rawBody = file_get_contents('php://input');
			if ($rawBody !== '') {
				$options['body'] = $rawBody;
			}

			// If there are query parameters on a POST/PUT, you can still forward them
			$queryString = $this->request->server['QUERY_STRING'] ?? '';
			if ($queryString !== '') {
				$newUrl .= '?' . $queryString;
			}
		}

		// 6. Make the request using the new client
		$client = $this->clientService->newClient();

		try {
			// Guzzle throws exceptions on 4xx/5xx by default.
			// Setting 'http_errors' => false prevents this so we can forward the error gracefully.
			$options['http_errors'] = false;

			$response = $client->request($method, $newUrl, $options);

			// 7. Return the response back to the user
			$body = json_decode($response->getBody(), true);

			// Fallback if the response isn't JSON
			if (json_last_error() !== JSON_ERROR_NONE) {
				$body = (string)$response->getBody();
			}

			$dataResponse = new DataResponse($body, $response->getStatusCode());
			$dataResponse->addHeader('Access-Control-Allow-Origin', $origin);
			return $dataResponse;

		} catch (\Exception $e) {
			$dataResponse = new DataResponse(['error' => 'Proxy request failed', 'message' => $e->getMessage()], 502);
			$dataResponse->addHeader('Access-Control-Allow-Origin', $origin);
			return $dataResponse;
		}
	}

	/**
	 * Helper to extract headers from the Nextcloud request object
	 */
	private function getAllRequestHeaders(): array
	{
		$headers = [];
		foreach ($this->request->server as $key => $value) {
			if (str_starts_with($key, 'HTTP_')) {
				// Convert HTTP_X_FORWARDED_FOR to X-Forwarded-For
				$name = str_replace(' ', '-', ucwords(strtolower(str_replace('_', ' ', substr($key, 5)))));
				$headers[$name] = $value;
			}
		}

		// Content-Type and Content-Length do not get the HTTP_ prefix in PHP
		if (isset($this->request->server['CONTENT_TYPE'])) {
			$headers['Content-Type'] = $this->request->server['CONTENT_TYPE'];
		}
		if (isset($this->request->server['CONTENT_LENGTH'])) {
			$headers['Content-Length'] = $this->request->server['CONTENT_LENGTH'];
		}

		return $headers;
	}

	/**
	 * @throws ForbiddenProxyPathException, ForbiddenOriginException
	 */
	private function ensureAllowedProxyUrl(string $targetUrl, string $origin)
	{
		$method = $this->request->getMethod();
		$normalizedUrl = trim($targetUrl, '/');

		// The allowlist patterns only anchor the start of the path, so a target like
		// "remote.php/dav/files/alice/../../../index.php/..." would match and then be
		// resolved by the HTTP client to an arbitrary endpoint. This must run before the
		// origin check, since the login exemption below also only checks the prefix.
		if (self::containsDotSegment($normalizedUrl)) {
			throw new ForbiddenProxyPathException($method, $normalizedUrl);
		}

        // We always proxy the login request so we could rewrite the user agent to "Tuta App".
        // Since the login flow can be initiated from the tutamail app inside nextcloud, we allow
        // to allow all origins.
        $login = ($method === 'POST' && str_starts_with($normalizedUrl, 'index.php/login/v2'));
        $host = parse_url($origin, PHP_URL_HOST);
        if (!in_array($host, ProxyController::$ALLOWED_ORIGINS, true) && !$login) {
            throw new ForbiddenOriginException($origin);
        }

		if (isset(ProxyController::$ALLOWED_PROXIES[$method])) {
			// Loop through the allowed regex patterns for this method
			foreach (ProxyController::$ALLOWED_PROXIES[$method] as $pattern) {
				if (preg_match($pattern, $normalizedUrl) === 1) {
					return;
				}
			}
		}
        throw new ForbiddenProxyPathException($method, $normalizedUrl);
	}

	/**
	 * Checks whether any path segment is "." or "..", also when repeatedly url encoded, e.g.
	 * "%2e%2e" or "%252e%252e". Backslashes count as separators, as some servers treat them so.
	 */
	private static function containsDotSegment(string $path): bool
	{
		for ($i = 0; $i < 5; $i++) {
		    // matches both / or \
			$segments = preg_split('#[/\\\\]#', $path);
			if (in_array('.', $segments, true) || in_array('..', $segments, true)) {
				return true;
			}
			$decoded = rawurldecode($path);
			if ($decoded === $path) {
				return false;
			}
			$path = $decoded;
		}
		// path still changes after several rounds and should be rejected
		return true;
	}
}

class PreflightException extends \Exception
{
	public function __construct(
			string $message,
	)
	{
		parent::__construct($message, Http::STATUS_BAD_REQUEST);
	}
}

class ForbiddenProxyPathException extends \Exception
{
	public function __construct(string $method, string $path)
	{
		parent::__construct("Forbidden Proxy Path requested: {$method}::{$path}", Http::STATUS_FORBIDDEN);
	}
}

class ForbiddenOriginException extends \Exception
{
	public function __construct(string $origin)
	{
		parent::__construct("Forbidden Origin requested: {$origin}", Http::STATUS_FORBIDDEN);
	}
}
