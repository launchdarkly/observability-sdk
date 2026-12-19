import { describe, expect, it } from 'vitest'
import { getContextAttributes } from './index'
import type {
	LDContextStrict,
	LDMultiKindContext,
} from '@launchdarkly/js-client-sdk'

describe('getContextAttributes', () => {
	it('gets allowlisted attributes from a legacy user context', () => {
		const context = {
			key: 'bob',
			name: 'Bob',
			plan: 'pro',
		} as LDContextStrict

		expect(
			getContextAttributes(context, [
				'user.key',
				'user.name',
				'user.plan',
			]),
		).toEqual({
			'user.key': 'bob',
			'user.name': 'Bob',
			'user.plan': 'pro',
		})
	})

	it('gets allowlisted attributes from a single-kind context', () => {
		const context = {
			kind: 'user',
			key: 'user-key',
			region: 'us-east',
			age: 42,
			admin: true,
		} as LDContextStrict

		expect(
			getContextAttributes(context, [
				'user.key',
				'user.region',
				'user.age',
				'user.admin',
			]),
		).toEqual({
			'user.key': 'user-key',
			'user.region': 'us-east',
			'user.age': '42',
			'user.admin': 'true',
		})
	})

	it('gets allowlisted attributes from every kind in a multi-kind context', () => {
		const context = {
			kind: 'multi',
			user: {
				key: 'user-key',
				region: 'us-east',
				email: 'user@example.com',
				_meta: { privateAttributes: ['email'] },
			},
			org: {
				key: 'org-key',
				plan: 'enterprise',
				seats: 12,
			},
			session: {
				key: 'session-key',
				apiVersion: '2.0.0',
			},
		} as LDMultiKindContext

		expect(
			getContextAttributes(context, [
				'user.key',
				'user.region',
				'user.email',
				'org.plan',
				'session.apiVersion',
			]),
		).toEqual({
			'user.key': 'user-key',
			'user.region': 'us-east',
			'org.plan': 'enterprise',
			'session.apiVersion': '2.0.0',
		})
	})

	it('omits attributes that are not allowlisted', () => {
		const context = {
			kind: 'user',
			key: 'user-key',
			region: 'us-east',
			email: 'user@example.com',
		} as LDContextStrict

		expect(getContextAttributes(context, ['user.region'])).toEqual({
			'user.region': 'us-east',
		})
	})

	it('omits private attributes, including nested attribute references', () => {
		const context = {
			kind: 'user',
			key: 'user-key',
			email: 'user@example.com',
			address: {
				street: { line1: '123 Main St' },
			},
			_meta: {
				privateAttributes: ['email', '/address/street/line1'],
			},
		} as LDContextStrict

		expect(
			getContextAttributes(context, [
				'user.key',
				'user.email',
				'user.address',
			]),
		).toEqual({
			'user.key': 'user-key',
		})
	})

	it('handles escaped slashes in private attribute references', () => {
		const context = {
			kind: 'user',
			key: 'user-key',
			'a/b': 'secret',
			other: 'visible',
			_meta: { privateAttributes: ['/a~1b'] },
		} as LDContextStrict

		expect(
			getContextAttributes(context, ['user.a/b', 'user.other']),
		).toEqual({
			'user.other': 'visible',
		})
	})

	it('never includes the _meta property', () => {
		const context = {
			kind: 'user',
			key: 'user-key',
			_meta: { privateAttributes: [] },
		} as LDContextStrict

		expect(
			getContextAttributes(context, ['user.key', 'user._meta']),
		).toEqual({
			'user.key': 'user-key',
		})
	})

	it('stringifies objects and skips null and undefined values', () => {
		const context = {
			kind: 'user',
			key: 'user-key',
			preferences: { theme: 'dark' },
			missing: undefined,
			empty: null,
		} as LDContextStrict

		expect(
			getContextAttributes(context, [
				'user.preferences',
				'user.missing',
				'user.empty',
			]),
		).toEqual({
			'user.preferences': '{"theme":"dark"}',
		})
	})

	it('returns no attributes when the allowlist is empty', () => {
		const context = {
			kind: 'user',
			key: 'user-key',
			region: 'us-east',
		} as LDContextStrict

		expect(getContextAttributes(context, [])).toEqual({})
	})
})
