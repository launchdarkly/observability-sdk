import {
	assertControlSession,
	assertIframeBlockedSession,
	assertIframeDuplicatesSession,
	assertIframeReplay,
	assertReplay,
	assertStrictSession,
	assertStylesheetResyncSession,
} from './assertions.mjs'
import { isIframeScenario } from './util.mjs'

function failureFor(check, error) {
	return {
		check,
		error: error?.message ?? String(error),
		stack: error?.stack,
	}
}

/**
 * Applies the event and replay assertions that belong to one recorded
 * scenario. Replay failures are captured before any dependent assertions so
 * they retain the original error and do not trigger misleading follow-on
 * failures (for example, an iframe replay for a stylesheet scenario).
 */
export function evaluateSessionAssertions({
	name,
	scenario = 'standard',
	privacySetting,
	candidateFixes = false,
	events,
	scenarioState,
	replay,
	replayError,
}) {
	const failures = []
	if (replayError) {
		failures.push(failureFor('replay', replayError))
	}

	const behavior = {}
	const runAssertion = (check, fn) => {
		try {
			return fn()
		} catch (error) {
			failures.push(failureFor(check, error))
			return undefined
		}
	}

	if (name === 'strict' || name === 'legacy') {
		runAssertion('events', () => assertStrictSession(events))
	} else if (name === 'control') {
		runAssertion('events', () => assertControlSession(events))
	} else if (
		scenario === 'iframe-blocked' ||
		scenario === 'iframe-blocked-class'
	) {
		behavior.events = runAssertion(scenario, () =>
			assertIframeBlockedSession(events, scenarioState, {
				candidateFixes,
				scenario,
			}),
		)
	} else if (scenario === 'iframe-duplicates') {
		behavior.events = runAssertion('iframe-duplicates', () =>
			assertIframeDuplicatesSession(events, scenarioState, {
				candidateFixes,
			}),
		)
	} else if (scenario.startsWith('stylesheet-resync')) {
		// This assertion needs the replayed CSSOM. If replay failed, its original
		// error above is the actionable result; do not add a secondary
		// "replay result unavailable" failure.
		if (replay) {
			behavior.events = runAssertion(scenario, () =>
				assertStylesheetResyncSession(events, replay.result, {
					expectResync: scenario === 'stylesheet-resync',
					scenario,
				}),
			)
		} else if (!replayError) {
			behavior.events = runAssertion(scenario, () =>
				assertStylesheetResyncSession(events, undefined, {
					expectResync: scenario === 'stylesheet-resync',
					scenario,
				}),
			)
		}
	}

	if (replay) {
		if (scenario === 'standard') {
			runAssertion('replay', () =>
				assertReplay(
					replay.result,
					privacySetting === 'strict' ? 'strict' : 'control',
				),
			)
		} else if (isIframeScenario(scenario)) {
			behavior.replay = runAssertion('iframe-replay', () =>
				assertIframeReplay(replay.result, scenario, {
					candidateFixes,
				}),
			)
		}
	}

	return { behavior, failures }
}
