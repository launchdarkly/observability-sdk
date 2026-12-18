import { sanitizeUrl as sanitizeSdkUrl } from '../listeners/network-listener/utils/network-sanitizer'
import type { SanitizeUrlFn } from '../types/types'

export const recordedUrl = (
	url: string,
	hostSanitizer?: SanitizeUrlFn,
	defaultValue = url,
): string => {
	if (!hostSanitizer) return defaultValue

	try {
		return hostSanitizer(sanitizeSdkUrl(url))
	} catch {
		return typeof window === 'undefined' ? '' : window.location.origin
	}
}

export const recordedSource = (
	source: string | undefined,
	hostSanitizer?: SanitizeUrlFn,
): string | undefined => {
	if (
		!source ||
		(!source.startsWith('/') && !source.includes('://')) ||
		!hostSanitizer
	) {
		return source
	}

	return recordedUrl(source, hostSanitizer)
}

export const recordedStackTrace = <T extends { fileName?: string }>(
	stackTrace: T[],
	hostSanitizer?: SanitizeUrlFn,
): T[] => {
	if (!hostSanitizer) return stackTrace

	return stackTrace.map((frame) => ({
		...frame,
		fileName: frame.fileName
			? recordedUrl(frame.fileName, hostSanitizer)
			: frame.fileName,
	}))
}
