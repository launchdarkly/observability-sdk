import assert from 'node:assert/strict'
import { EventType, IncrementalSource } from '@highlight-run/rrweb-types'
import { IFRAME_SENTINELS, SENTINELS, TITLE_TEXT } from '../fixture.mjs'
import { findSerializedNode } from './util.mjs'

function incremental(events, source) {
	return events.filter(
		(event) =>
			event.type === EventType.IncrementalSnapshot &&
			event.data?.source === source,
	)
}

function assertCommonSession(events, label) {
	assert.ok(events.length > 0, `${label}: no events captured`)
	assert.ok(
		events.some((event) => event.type === EventType.Meta),
		`${label}: missing meta event`,
	)
	const fullSnapshots = events.filter(
		(event) => event.type === EventType.FullSnapshot,
	)
	assert.ok(fullSnapshots.length >= 1, `${label}: missing full snapshot`)
	assert.ok(
		incremental(events, IncrementalSource.Mutation).length >= 1,
		`${label}: missing DOM mutation events`,
	)
	assert.ok(
		incremental(events, IncrementalSource.Input).length >= 1,
		`${label}: missing input event`,
	)
	assert.ok(
		incremental(events, IncrementalSource.StyleSheetRule).length >= 1,
		`${label}: missing CSSOM stylesheet rule event`,
	)

	const sids = events.map((event) => event._sid)
	assert.ok(
		sids.every((sid) => Number.isInteger(sid)),
		`${label}: events missing sequential-id plugin _sid values`,
	)
	const expectedSids = Array.from({ length: sids.length }, (_, i) => i + 1)
	assert.deepEqual(
		[...sids].sort((a, b) => a - b),
		expectedSids,
		`${label}: _sid values are not contiguous from 1`,
	)

	const removedNode = findSerializedNode(
		fullSnapshots[0].data.node,
		'remove-me',
	)
	assert.ok(removedNode, `${label}: full snapshot missing #remove-me`)
	const mutations = incremental(events, IncrementalSource.Mutation)
	assert.ok(
		mutations.some((event) =>
			(event.data.removes ?? []).some(
				(remove) => remove.id === removedNode.id,
			),
		),
		`${label}: no mutation removes #remove-me`,
	)
	assert.ok(
		mutations.some((event) =>
			(event.data.adds ?? []).some((add) =>
				findSerializedNode(add.node, 'item-2'),
			),
		),
		`${label}: no mutation adds #item-2`,
	)
}

export function assertStrictSession(events) {
	const label = 'strict session'
	assertCommonSession(events, label)
	const json = JSON.stringify(events)
	for (const [name, sentinel] of Object.entries({
		text: SENTINELS.text,
		block: SENTINELS.block,
		input: SENTINELS.input,
	})) {
		assert.ok(
			!json.includes(sentinel),
			`${label}: ${name} sentinel leaked into captured events`,
		)
	}
	assert.ok(
		json.includes(SENTINELS.override),
		`${label}: data-hl-record override was not preserved`,
	)
}

export function assertControlSession(events) {
	const label = 'control session'
	assertCommonSession(events, label)
	const json = JSON.stringify(events)
	assert.ok(
		json.includes(SENTINELS.text),
		`${label}: unmasked text sentinel missing; privacy control is invalid`,
	)
	assert.ok(
		json.includes(SENTINELS.input),
		`${label}: unmasked input sentinel missing; privacy control is invalid`,
	)
	assert.ok(
		!json.includes(SENTINELS.block),
		`${label}: block sentinel leaked into captured events`,
	)
}

export function assertReplay(result, mode) {
	const label = `${mode} replay`
	assert.equal(result.titleText, TITLE_TEXT, `${label}: title text`)
	assert.equal(
		result.hasSecretText,
		true,
		`${label}: masked text element missing`,
	)
	assert.equal(
		result.hasSecretInput,
		true,
		`${label}: masked input element missing`,
	)
	assert.equal(
		result.overrideText,
		SENTINELS.override,
		`${label}: data-hl-record override text`,
	)
	assert.equal(
		result.hasMutationTarget,
		true,
		`${label}: #mutation-target missing`,
	)
	assert.equal(
		result.mutationAttr,
		'applied',
		`${label}: #mutation-target attribute mutation missing`,
	)
	assert.deepEqual(
		result.itemIds,
		['item-1', 'item-2'],
		`${label}: list mutations did not replay`,
	)
	assert.equal(
		result.hasRemoveMe,
		false,
		`${label}: removed node still present`,
	)
	assert.equal(
		result.hasBlocked,
		false,
		`${label}: blocked element present in replay`,
	)
	assert.ok(
		!result.bodyText.includes(SENTINELS.block),
		`${label}: block sentinel present in replay DOM`,
	)
	assert.ok(
		/4,\s*5,\s*6/.test(result.backgroundColor) ||
			result.rules.some((rule) => /4,\s*5,\s*6/.test(rule)),
		`${label}: inserted CSSOM rule not applied`,
	)

	if (mode === 'strict') {
		assert.ok(
			!result.secretText.includes(SENTINELS.text),
			`${label}: masked text sentinel present`,
		)
		assert.ok(
			!result.inputValue.includes(SENTINELS.input),
			`${label}: masked input sentinel present`,
		)
		assert.ok(
			!result.bodyText.includes(SENTINELS.text),
			`${label}: masked text sentinel present in replay DOM`,
		)
	} else {
		assert.equal(
			result.secretText,
			SENTINELS.text,
			`${label}: control text was unexpectedly masked`,
		)
		assert.equal(
			result.inputValue,
			SENTINELS.input,
			`${label}: control input was unexpectedly masked`,
		)
	}
}

function allMutationEvents(events) {
	return events.filter(
		(event) =>
			event.type === EventType.IncrementalSnapshot &&
			event.data?.source === IncrementalSource.Mutation,
	)
}

function mutationEventsContaining(events, marker) {
	return allMutationEvents(events).filter(
		(event) =>
			!event.data.isAttachIframe &&
			JSON.stringify(event.data).includes(marker),
	)
}

function fullSnapshots(events) {
	return events.filter((event) => event.type === EventType.FullSnapshot)
}

function assertIframeFixture(events, scenarioState, label) {
	assert.ok(events.length > 0, `${label}: no events captured`)
	assert.ok(
		fullSnapshots(events).length >= 1,
		`${label}: missing full snapshot`,
	)
	assert.equal(
		scenarioState.present,
		true,
		`${label}: iframe fixture was not present`,
	)
	assert.equal(
		scenarioState.childHasContent,
		true,
		`${label}: iframe child fixture did not load`,
	)
	assert.equal(
		scenarioState.childText,
		IFRAME_SENTINELS.content,
		`${label}: iframe child fixture content was not loaded`,
	)
}

export function assertIframeBlockedSession(
	events,
	scenarioState,
	{ candidateFixes, scenario = 'iframe-blocked' },
) {
	const label = `${scenario} session`
	assertIframeFixture(events, scenarioState, label)
	const json = JSON.stringify(events)
	const childContentCaptured = json.includes(IFRAME_SENTINELS.content)
	const attachMutations = allMutationEvents(events).filter(
		(event) => event.data.isAttachIframe,
	).length

	// The fixture and privacy mode are deterministic. A serialized child
	// document without its attach mutation (or vice versa) is an invalid
	// result, not a candidate fix.
	assert.equal(
		childContentCaptured,
		attachMutations > 0,
		`${label}: child content and iframe attach mutation disagree (content=${childContentCaptured}, attach=${attachMutations})`,
	)

	if (candidateFixes) {
		assert.equal(
			attachMutations,
			0,
			`${label}: blocked iframe emitted attach mutations`,
		)
		assert.equal(
			childContentCaptured,
			false,
			`${label}: blocked iframe document sentinel leaked into events`,
		)
	}

	return {
		childContentCaptured,
		attachMutations,
		baselineIssue: childContentCaptured || attachMutations > 0,
	}
}

export function assertIframeDuplicatesSession(
	events,
	scenarioState,
	{ candidateFixes },
) {
	const label = 'iframe-duplicates session'
	assertIframeFixture(events, scenarioState, label)
	const firstMutationEvents = mutationEventsContaining(
		events,
		IFRAME_SENTINELS.firstMutation,
	).length
	const secondMutationEvents = mutationEventsContaining(
		events,
		IFRAME_SENTINELS.secondMutation,
	).length
	const snapshots = fullSnapshots(events).length

	assert.ok(
		snapshots >= 4,
		`${label}: expected initial + 3 full snapshots, saw ${snapshots}`,
	)
	assert.equal(
		firstMutationEvents,
		1,
		`${label}: first real iframe mutation produced ${firstMutationEvents} events`,
	)
	assert.ok(
		secondMutationEvents >= 1,
		`${label}: second real iframe mutation was not recorded`,
	)
	if (candidateFixes) {
		assert.equal(
			secondMutationEvents,
			1,
			`${label}: second real iframe mutation produced ${secondMutationEvents} events after repeated full snapshots`,
		)
	}

	return {
		fullSnapshots: snapshots,
		firstMutationEvents,
		secondMutationEvents,
		baselineIssue: firstMutationEvents !== 1 || secondMutationEvents !== 1,
	}
}

export function assertIframeReplay(result, scenario, { candidateFixes }) {
	const label = `${scenario} replay`
	const frames = result.frames ?? []
	const frameText = frames
		.map((frame) => `${frame.insideText}\n${frame.childBodyText}`)
		.join('\n')
	const childContentReplayed = frameText.includes(IFRAME_SENTINELS.content)
	const afterSnapshots = frames.reduce(
		(sum, frame) => sum + (frame.afterSnapshots ?? 0),
		0,
	)

	if (
		(scenario === 'iframe-blocked' ||
			scenario === 'iframe-blocked-class') &&
		candidateFixes
	) {
		assert.equal(
			childContentReplayed,
			false,
			`${label}: blocked iframe child content is present in replay`,
		)
	}
	if (scenario === 'iframe-duplicates') {
		assert.ok(
			frameText.includes(IFRAME_SENTINELS.firstMutation),
			`${label}: first iframe mutation did not replay`,
		)
		assert.ok(
			frameText.includes(IFRAME_SENTINELS.secondMutation),
			`${label}: second iframe mutation did not replay`,
		)
		assert.equal(
			afterSnapshots,
			1,
			`${label}: duplicate replay left ${afterSnapshots} copies of the second mutation`,
		)
	}
	return {
		childContentReplayed,
		afterSnapshots,
	}
}

export function assertStylesheetResyncSession(
	events,
	replayResult,
	{ expectResync = true, scenario = 'stylesheet-resync' } = {},
) {
	const label = `${scenario} session`
	assert.ok(replayResult?.rules, `${label}: replay result unavailable`)
	assert.ok(events.length > 0, `${label}: no events captured`)
	assert.ok(
		fullSnapshots(events).length >= 1,
		`${label}: missing full snapshot`,
	)
	const ruleEvents = incremental(events, IncrementalSource.StyleSheetRule)
	const missedEvents = ruleEvents.filter((event) =>
		(event.data.adds ?? []).some((add) =>
			add.rule?.trimStart().startsWith('.missed'),
		),
	)
	const selectors = []
	for (const rule of replayResult.rules) {
		const selector = rule.slice(0, rule.indexOf('{')).trim()
		if (['.first', '.missed', '.second', '.third'].includes(selector)) {
			selectors.push(selector)
		}
	}

	if (expectResync) {
		assert.equal(
			missedEvents.length,
			1,
			`${label}: expected one resync event containing .missed`,
		)
		const missed = missedEvents[0].data.adds.find((add) =>
			add.rule?.trimStart().startsWith('.missed'),
		)
		assert.equal(
			missed.index,
			1,
			`${label}: .missed was resynced at the wrong index`,
		)
		assert.deepEqual(
			missedEvents[0].data.removes ?? [],
			[],
			`${label}: resync unexpectedly removed rules`,
		)
		assert.deepEqual(
			selectors,
			['.first', '.missed', '.second', '.third'],
			`${label}: replayed rule order is wrong`,
		)
	} else {
		assert.equal(
			missedEvents.length,
			0,
			`${label}: opt-out still emitted a .missed resync event`,
		)
		assert.deepEqual(
			selectors,
			['.first', '.second', '.third'],
			`${label}: opt-out changed the recorded rule order`,
		)
	}

	return {
		resyncEvents: missedEvents.length,
		replayedRuleOrder: selectors,
		baselineIssue: false,
	}
}
