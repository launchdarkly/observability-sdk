/**
 * Close the browser before the HTTP server so recorded pages and their
 * keep-alive sockets cannot hold server shutdown open.
 */
export async function closeBrowserThenServer({ browser, server }) {
	try {
		await browser.close()
	} finally {
		await server.close()
	}
}
