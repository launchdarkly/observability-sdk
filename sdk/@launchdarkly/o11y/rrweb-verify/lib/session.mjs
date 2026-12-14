import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { gzipSync } from 'node:zlib'

export function resolveSavedPrivacy(saved) {
	return saved?.privacySetting ?? saved?.metadata?.privacySetting ?? 'strict'
}

export async function writeBaselineFixture({
	file,
	events,
	validationFailed,
	metadata,
}) {
	assert.ok(
		!validationFailed && events,
		validationFailed
			? '--update-baseline refused: strict session failed validation'
			: '--update-baseline requires a strict recording',
	)
	await mkdir(path.dirname(file), { recursive: true })
	await writeFile(
		file,
		gzipSync(
			JSON.stringify({
				...metadata,
				privacySetting: 'strict',
				events,
			}),
		),
	)
}
