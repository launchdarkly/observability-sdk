import type { Attributes } from '@opentelemetry/api'
import type { ClickEvent, ScreenView } from '../api/Interactions'
import { flattenTrackProperties } from '../utils/trackAttributes'

// Span names and attributes match Flutter and the native SDKs.
export const SCREEN_VIEW_SPAN_NAME = 'screen_view'
export const CLICK_SPAN_NAME = 'click'

function defined(attributes: Record<string, string | number | undefined>) {
	const result: Attributes = {}
	for (const [key, value] of Object.entries(attributes)) {
		if (value !== undefined && value !== '') result[key] = value
	}
	return result
}

export function screenViewAttributes(view: ScreenView): Attributes {
	return {
		...flattenTrackProperties(view.properties),
		...defined({
			'event.name': view.name,
			'event.screen_class': view.screenClass,
			'event.screen_id': view.screenId,
			'event.category': view.category,
		}),
	}
}

export function clickAttributes(click: ClickEvent): Attributes {
	return {
		...flattenTrackProperties(click.properties),
		'event.type': 'click',
		...defined({
			'event.tag': click.tag,
			'event.classname': click.classname,
			'event.id': click.id,
			'event.text': click.text,
			'event.xpath': click.xpath,
			'event.screen_id': click.screenId,
			'event.x': click.x,
			'event.y': click.y,
		}),
	}
}
