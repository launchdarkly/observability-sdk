import type { TrackProperties } from './TrackProperties'

/** Options for {@link Observe.trackScreenView}; mirrors Flutter's `trackScreenView`. */
export interface ScreenViewOptions {
	/** Component or route class rendering the screen, recorded as `event.screen_class`. */
	screenClass?: string
	/** Stable screen identifier, recorded as `event.screen_id`. */
	screenId?: string
	/** Grouping for the screen, recorded as `event.category`. */
	category?: string
	/** Extra attributes for the screen view. Nested objects are flattened. */
	properties?: TrackProperties
}

export interface ScreenView extends ScreenViewOptions {
	/** Screen name, recorded as `event.name`. */
	name: string
}

/** A click or tap for {@link Observe.trackClick}; mirrors Flutter's `trackClick`. */
export interface ClickEvent {
	/** Identifier of the pressed element (for example its `testID`), recorded as `event.id`. */
	id?: string
	/** Element tag or type, recorded as `event.tag`. */
	tag?: string
	/** Component class of the pressed element, recorded as `event.classname`. */
	classname?: string
	/** Visible text of the pressed element, recorded as `event.text`. */
	text?: string
	/** Path to the element in the component tree, recorded as `event.xpath`. */
	xpath?: string
	/** Screen the click happened on, recorded as `event.screen_id`. */
	screenId?: string
	/** Horizontal position in points, recorded as `event.x`. */
	x?: number
	/** Vertical position in points, recorded as `event.y`. */
	y?: number
	/** Extra attributes for the click. Nested objects are flattened. */
	properties?: TrackProperties
}
