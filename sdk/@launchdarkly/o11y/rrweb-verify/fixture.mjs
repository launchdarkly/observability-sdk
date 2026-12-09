// Synthetic values used by the verifier. Each one is unique and is never
// produced by rrweb's masking, so finding one in a recorded payload is a
// meaningful privacy failure.
export const SENTINELS = {
	text: 'LD_RRWEB_MASK_SENTINEL_7f3a9c',
	block: 'LD_RRWEB_BLOCK_SENTINEL_2b81de',
	input: 'LD_RRWEB_INPUT_SENTINEL_91c4',
	override: 'LD_RRWEB_OVERRIDE_SENTINEL_55aa',
}

export const TITLE_TEXT = 'RRWEB_VERIFY_TITLE'
export const MUTATED_TEXT = 'RRWEB_VERIFY_MUTATED_TEXT'

// Iframe scenarios use the same child document for the blocked and observed
// cases. The exact strings let the verifier distinguish baseline behavior from
// candidate fixes without relying on random obfuscation.
export const IFRAME_SENTINELS = {
	content: 'LD_RRWEB_IFRAME_CONTENT_SENTINEL_84d2',
	firstMutation: 'LD_RRWEB_IFRAME_MUTATION_ONE_31bc',
	secondMutation: 'LD_RRWEB_IFRAME_MUTATION_TWO_72ef',
}

export const iframeChildHtml = `<!doctype html>
<html>
<head><meta charset="utf-8" /><title>iframe child</title></head>
<body>
	<div id="inside">${IFRAME_SENTINELS.content}</div>
	<div id="remove-inside">remove</div>
</body>
</html>
`

export function iframeFixtureHtml(role) {
	const blocked = role === 'blocked' || role === 'blocked-class'
	const id = blocked ? 'blocked-frame' : 'observed-frame'
	// The class case deliberately gives the iframe a selector that does not
	// match. Only the SDK's blockClass option can suppress its document.
	const classAttribute =
		role === 'blocked-class' ? ' class="highlight-block"' : ''
	return `<!doctype html>
<html>
<head><meta charset="utf-8" /><title>iframe verifier fixture</title></head>
<body>
	<h1>Iframe fixture</h1>
	<iframe id="${id}"${classAttribute} src="/iframe-child"></iframe>
</body>
</html>
`
}

// The page is deliberately self-contained: no fonts, images, external
// stylesheets or network calls. All mutations performed on it are driven by
// the verifier, so the same DOM operations run on every invocation.
export const fixtureHtml = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>rrweb verifier fixture</title>
<style id="fixture-style">
	#mutation-target { border: 1px solid rgb(9, 9, 9); }
	.item { color: rgb(10, 20, 30); }
</style>
</head>
<body>
	<h1 id="title" data-hl-record="true">${TITLE_TEXT}</h1>
	<div id="secret-text">${SENTINELS.text}</div>
	<div id="blocked">${SENTINELS.block}</div>
	<div id="overridden" data-hl-record="true">${SENTINELS.override}</div>
	<input id="secret-input" type="text" value="" />
	<div id="remove-me" class="doomed">remove me</div>
	<ul id="list"><li id="item-1" class="item">one</li></ul>
	<div id="mutation-target"></div>
</body>
</html>
`
