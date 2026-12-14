import { createServer } from 'node:http'
import { decompressSync, strFromU8 } from 'fflate'
import { fixtureHtml, iframeChildHtml, iframeFixtureHtml } from '../fixture.mjs'

export function decodeCompressedPayload(data) {
	const compressed = Buffer.from(data, 'base64')
	const json = strFromU8(decompressSync(new Uint8Array(compressed)))
	return JSON.parse(json)
}

async function readBody(req) {
	const chunks = []
	for await (const chunk of req) {
		chunks.push(chunk)
	}
	return Buffer.concat(chunks).toString('utf8')
}

function sendJson(res, status, body) {
	const data = JSON.stringify(body)
	res.writeHead(status, {
		'Content-Type': 'application/json',
		'Content-Length': Buffer.byteLength(data),
		'Access-Control-Allow-Origin': '*',
		'Cache-Control': 'no-store',
	})
	res.end(data)
}

function sendText(res, status, contentType, data) {
	res.writeHead(status, {
		'Content-Type': contentType,
		'Content-Length': Buffer.byteLength(data),
		'Access-Control-Allow-Origin': '*',
		'Cache-Control': 'no-store',
	})
	res.end(data)
}

/**
 * Serves the synthetic page and the built rrweb replay bundle.
 * It also stands in for the LaunchDarkly backend so no external service is
 * needed. The SDK is configured with `sendMode: 'local'`, which makes the
 * upload boundary the same compressed `pushSessionEvents` payload the worker
 * sends in production.
 */
export async function startVerifierServer({ rrwebUmd }) {
	let capture = () => {}
	const requests = []

	const server = createServer(async (req, res) => {
		try {
			const url = new URL(req.url ?? '/', 'http://127.0.0.1')
			if (req.method === 'OPTIONS') {
				res.writeHead(204, {
					'Access-Control-Allow-Origin': '*',
					'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
					'Access-Control-Allow-Headers': '*',
				})
				res.end()
				return
			}
			if (req.method === 'GET' && url.pathname === '/') {
				sendText(res, 200, 'text/html; charset=utf-8', fixtureHtml)
				return
			}
			if (req.method === 'GET' && url.pathname === '/favicon.ico') {
				res.writeHead(204, { 'Cache-Control': 'no-store' })
				res.end()
				return
			}
			if (req.method === 'GET' && url.pathname === '/iframe') {
				const requestedRole = url.searchParams.get('role')
				const role = ['blocked', 'blocked-class'].includes(
					requestedRole,
				)
					? requestedRole
					: 'observed'
				sendText(
					res,
					200,
					'text/html; charset=utf-8',
					iframeFixtureHtml(role),
				)
				return
			}
			if (req.method === 'GET' && url.pathname === '/iframe-child') {
				sendText(res, 200, 'text/html; charset=utf-8', iframeChildHtml)
				return
			}
			if (req.method === 'GET' && url.pathname === '/rrweb.js') {
				sendText(res, 200, 'text/javascript; charset=utf-8', rrwebUmd)
				return
			}
			if (req.method === 'POST') {
				const body = await readBody(req)
				requests.push({ path: url.pathname, body })
				if (url.pathname.startsWith('/v1/')) {
					// OTLP endpoints are not used by the recording path, but
					// answer them so instrumentation never reaches the network.
					sendJson(res, 200, {})
					return
				}

				let parsed
				try {
					parsed = JSON.parse(body)
				} catch {
					sendJson(res, 400, { errors: [{ message: 'bad json' }] })
					return
				}
				const query = parsed.query ?? ''
				const variables = parsed.variables ?? {}

				if (query.includes('initializeSession')) {
					sendJson(res, 200, {
						data: {
							initializeSession: {
								secure_id: variables.session_secure_id,
								project_id: '1',
								sampling: null,
							},
						},
					})
					return
				}
				if (
					query.includes('PushSessionEvents') ||
					query.includes('pushSessionEvents')
				) {
					const payload = decodeCompressedPayload(variables.data)
					capture({
						kind: 'pushSessionEvents',
						payloadId: variables.payload_id,
						sessionSecureId: variables.session_secure_id,
						compressedBytes: Buffer.byteLength(
							variables.data ?? '',
							'base64',
						),
						payload,
					})
					sendJson(res, 200, {
						data: { pushSessionEvents: null },
					})
					return
				}
				if (
					query.includes('PushPayload') ||
					query.includes('pushPayload')
				) {
					// The worker upload path sends uncompressed events in the
					// GraphQL variables rather than a compressed envelope.
					capture({
						kind: 'pushPayload',
						payloadId: variables.payload_id,
						sessionSecureId: variables.session_secure_id,
						payload: { events: variables.events },
					})
					sendJson(res, 200, { data: { pushPayload: null } })
					return
				}

				// Other SDK calls (session properties, identify, metrics, ...).
				sendJson(res, 200, { data: {} })
				return
			}
			sendText(res, 404, 'text/plain; charset=utf-8', 'not found')
		} catch (error) {
			sendJson(res, 500, {
				errors: [{ message: error?.message ?? String(error) }],
			})
		}
	})

	await new Promise((resolve, reject) => {
		server.once('error', reject)
		server.listen(0, '127.0.0.1', resolve)
	})
	const address = server.address()
	if (!address || typeof address === 'string') {
		throw new Error('Failed to determine verifier server port')
	}

	return {
		url: `http://127.0.0.1:${address.port}`,
		requests,
		setCapture(fn) {
			capture = fn
		},
		close: () =>
			new Promise((resolve) => {
				server.close(() => resolve())
			}),
	}
}
