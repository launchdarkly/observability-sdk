const UUID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DIGITS_RE = /^\d+$/
const HEX_RE = /^[0-9a-f]+$/i

const isIdLikeSegment = (segment: string): boolean => {
	if (!segment) return false
	if (DIGITS_RE.test(segment)) return true
	if (UUID_RE.test(segment)) return true
	if (segment.length >= 16 && HEX_RE.test(segment)) return true
	if (segment.length >= 20 && /[a-z]/i.test(segment) && /\d/.test(segment)) {
		return true
	}
	return false
}

/**
 * Replaces ID-like path segments (numeric, UUID, long hex, or long
 * alphanumeric tokens) with `{id}`. Other segments are left untouched.
 */
export const templatePath = (pathname: string): string => {
	if (!pathname) return '/'
	return pathname
		.split('/')
		.map((segment) => (isIdLikeSegment(segment) ? '{id}' : segment))
		.join('/')
}

/**
 * Builds a `METHOD /templated/path` span name. The query string, hash, host
 * and credentials are never included. Returns undefined if the URL can't be
 * parsed.
 */
export const getHttpSpanName = (
	method: string | undefined,
	url: string,
): string | undefined => {
	try {
		const base =
			typeof window !== 'undefined' ? window.location.href : undefined
		const u = new URL(url, base)
		return `${(method || 'GET').toUpperCase()} ${templatePath(u.pathname)}`
	} catch {
		return undefined
	}
}
