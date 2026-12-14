import { describe, expect, it } from 'vitest'
import { getHttpSpanName, templatePath } from './http-span-name'

describe('templatePath', () => {
	it('leaves descriptive segments untouched', () => {
		expect(templatePath('/api/v2/guest/checkOut_Guest')).toBe(
			'/api/v2/guest/checkOut_Guest',
		)
		expect(templatePath('/api/load_v2/product_SearchV2')).toBe(
			'/api/load_v2/product_SearchV2',
		)
	})
	it('templates numeric ids', () => {
		expect(templatePath('/users/12345/orders')).toBe('/users/{id}/orders')
	})
	it('templates uuids', () => {
		expect(
			templatePath('/items/123e4567-e89b-12d3-a456-426614174000'),
		).toBe('/items/{id}')
	})
	it('templates long hex and long alphanumeric tokens', () => {
		expect(templatePath('/o/deadbeefdeadbeef/x')).toBe('/o/{id}/x')
		expect(templatePath('/s/abcdefghij0123456789xyz')).toBe('/s/{id}')
	})
	it('does not template short hex-like words or long plain words', () => {
		expect(templatePath('/a/deadbeef')).toBe('/a/deadbeef')
		expect(templatePath('/a/abcdefghijklmnopqrstuvwxyz')).toBe(
			'/a/abcdefghijklmnopqrstuvwxyz',
		)
	})
	it('preserves leading and trailing slashes', () => {
		expect(templatePath('/users/42/')).toBe('/users/{id}/')
		expect(templatePath('/')).toBe('/')
		expect(templatePath('')).toBe('/')
	})
})

describe('getHttpSpanName', () => {
	it('handles absolute urls', () => {
		expect(
			getHttpSpanName('post', 'https://x.example.com/api/v2/product/99'),
		).toBe('POST /api/v2/product/{id}')
	})
	it('resolves relative urls', () => {
		expect(getHttpSpanName('GET', '/api/things')).toBe('GET /api/things')
	})
	it('excludes query, hash and credentials', () => {
		const name = getHttpSpanName(
			'GET',
			'https://user:pw@x.example.com/a/b?token=secret#frag',
		)
		expect(name).toBe('GET /a/b')
	})
	it('defaults the method to GET', () => {
		expect(getHttpSpanName(undefined, '/a')).toBe('GET /a')
	})
	it('returns undefined for invalid urls', () => {
		expect(getHttpSpanName('GET', 'https://[bad')).toBeUndefined()
	})
})
