import { describe, expect, it, vi } from 'vitest'
import type { Span } from '@opentelemetry/api'

import { assignResourceFetchDurations } from './index'

const resourceTiming = (initiatorType: string): PerformanceResourceTiming =>
	({
		initiatorType,
		domainLookupStart: 1,
		domainLookupEnd: 2,
		connectStart: 2,
		connectEnd: 4,
		requestStart: 4,
		responseStart: 8,
		responseEnd: 10,
	}) as PerformanceResourceTiming

const attributesSet = (resource: PerformanceResourceTiming) => {
	const setAttribute = vi.fn()
	assignResourceFetchDurations({ setAttribute } as unknown as Span, resource)
	return Object.fromEntries(setAttribute.mock.calls)
}

describe('assignResourceFetchDurations', () => {
	it.each(['script', 'fetch', 'xmlhttprequest', 'img'])(
		'records the %s initiator type',
		(initiatorType) => {
			expect(attributesSet(resourceTiming(initiatorType))).toMatchObject({
				initiator_type: initiatorType,
			})
		},
	)

	it('leaves initiator_type unset when the browser gives none', () => {
		expect(attributesSet(resourceTiming(''))).not.toHaveProperty(
			'initiator_type',
		)
	})

	it('still records the timings', () => {
		expect(attributesSet(resourceTiming('script'))).toMatchObject({
			'timings.domain_lookup.ns': 1e6,
			'timings.connect.ns': 2e6,
			'timings.request.ns': 6e6,
			'timings.response.ns': 2e6,
		})
	})
})
