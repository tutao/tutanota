import { assertNotNull, clamp, createResizeObserver } from "@tutao/utils"
import { px } from "./size"
import { CoordinatePair, DOUBLE_TAP_MAXIMUM_DISTANCE_PX, DOUBLE_TAP_TIME_MS, DRAG_THRESHOLD_PIXELS, LONG_PRESS_MIN_MS } from "./base/GuiUtils"

/**
 * Represents a transformation state
 */
interface Transformation {
	/**
	 * Scale, clamped between the current min and max zoom
	 */
	scale: number

	/**
	 * Amount of pixels to move the draggable object
	 */
	translation: CoordinatePair

	/**
	 * Indicates that the scrollable object containing the viewport should be prevented from scrolling when doing this
	 * transformation.
	 */
	blockVerticalScroll: boolean
}

// We don't want the min zoom factor to be 0 because 0x zoom does not make sense (you would not see anything)
const MIN_ZOOM_FACTOR: number = 0.001
const MAX_ZOOM_FACTOR: number = 3

// The transform-origin property applies the direction we scale.
//
// If we don't set it, we end up scaling from the center, and it becomes annoying to calculate the actual
// translations. So, to keep calculations simple, we use (0, 0), which is the top-left corner.
const TOP_LEFT_TRANSFORM_ORIGIN: string = `${px(0)} ${px(0)}`

/**
 * This class handles pinch of a given HTMLElement (zoomable) inside another HTMLElement (viewport). If that zoomable HTMLElement is zoomed in it is possible to drag it (with a new finger gesture)
 * up to the viewport borders.
 * Center of the zoom is always the center of the fingers, even when these are moved during zooming.
 * The maximum zoom factor is 3.
 *
 * This class also supports:
 * * Initially zooming out to match the viewport width
 * * Double tap to zoom in (when not zoomed in) to half of the possible zoom factor
 * * Double tap to zoom out (when zoomed in by some factor) to the minimal zoom factor
 *
 * Not supported:
 * * Dragging while pinch zooming
 *
 * __Important__:
 * * call remove() before creating a new PinchZoom object and throwing away the reference of the old one to deregister the listeners!
 */
export class PinchZoom {
	/// listener
	private readonly onTouchEndListener: EventListener
	private readonly onTouchStartListener: EventListener
	private readonly onTouchCancelListener: EventListener
	private readonly onTouchMoveListener: EventListener
	private readonly viewportResizeObserver: ResizeObserver

	/// provide the current state of the pinch zoom object for external access
	private draggingOrZooming: boolean = false
	private currentTouchStart: CoordinatePair & { startTime: number } = { x: 0, y: 0, startTime: 0 }

	/// zooming
	private pinchTouchIDs: Set<number> = new Set<number>()
	private lastPinchTouchPositions: { pointer1: CoordinatePair; pointer2: CoordinatePair } = {
		pointer1: { x: 0, y: 0 },
		pointer2: { x: 0, y: 0 },
	}

	// values of this variable should only be the result of the calculateSafeScaleValue function (except from the initial value the value must never be 1 due to division by 1-scale). Never set values directly!
	private currentScale = 1

	/// dragging
	// null if there was no previous touch position related to dragging
	private lastDragTouchPosition: CoordinatePair | null = null

	private lastDoubleTapTouchStart: CoordinatePair = { x: 0, y: 0 }
	private firstTapTime = 0

	// The element we are zooming (body of the iframe)
	private readonly zoomable: HTMLElement

	// Minimum and maximum zoom bounds; min can be between [MIN_ZOOM_FACTOR, 1],
	// and it will be less than 1 if the mail body would be cut off at 1x scale
	private zoomBounds = { min: 1, max: MAX_ZOOM_FACTOR }

	// Keeps track of the max width of the document in case we need to update
	// the zoom bounds
	private maxWidth: number

	/**
	 * Creates a PinchZoom object and immediately starts recognizing and reacting to zoom, drag and tab gestures.
	 * @precondition zoomable.x <= viewport.x && zoomable.y <= viewport.y && zoomable.x2 >= viewport.x2 && zoomable.y2 >= viewport.y2
	 * @precondition zoomable must have been rendered already at least once.
	 * @param viewport The HTMLIFrameElement in which the zoomable is zoomed and dragged.
	 * @param scrollable The scrollable HTMLElement in which the viewport is located.
	 * @param singleClickAction This function is called whenever a single click on the zoomable is detected, e.g. on a link. Since the PinchZoom class prevents all default actions these clicks need to be handled outside of this class.
	 * @param onBoundsReset Callback that is fired on zoom bounds recomputing
	 */
	constructor(
		private readonly viewport: HTMLIFrameElement,
		private readonly scrollable: HTMLElement,
		singleClickAction: (e: Event, target: EventTarget | null) => void,
		private readonly onBoundsReset: () => void,
	) {
		this.maxWidth = this.viewport.scrollWidth
		this.zoomable = assertNotNull(this.viewport.contentDocument).body

		if (this.isOverScalingThreshold()) {
			this.zoomable.style.overflowWrap = "anywhere"
		}

		this.zoomable.style.touchAction = "pan-y pan-x" // makes zooming smooth
		this.zoomable.style.minWidth = "100%" // for correct zooming behavior the content of the zoomable should match the zoomable
		this.zoomable.style.width = "fit-content" // prevents overflowing issues

		// for the double tap
		this.onTouchEndListener = this.zoomable.ontouchend = (e) => {
			this.scrollable.style.overflowY = ""

			this.removeTouches(e)
			const eventTarget = e.target // it is necessary to save the target because otherwise it changes and is not accurate anymore after the bubbling phase
			if (e.touches.length === 0 && e.changedTouches.length === 1) {
				//LATER: when pinching and then right after leaving the display tap again -> double tap (if evaluates to true because of the last finger leaving the display after pinching)
				this.handleDoubleTap(
					e,
					eventTarget,
					(e, target) => singleClickAction(e, target),
					(e) => {
						// Zoom out if zoomed in
						if (this.isZoomed()) {
							this.reset()
							return
						}

						const scale = (this.zoomBounds.min + this.zoomBounds.max) / 2
						const newTransform = this.computeNewTransform(
							{
								x: e.changedTouches[0].clientX,
								y: e.changedTouches[0].clientY,
							},
							scale,
						)

						this.update(newTransform)
					},
				)
			}
		}
		this.onTouchStartListener = this.zoomable.ontouchstart = (e) => {
			const touch = e.touches[0]

			this.currentTouchStart = { x: touch.clientX, y: touch.clientY, startTime: Date.now() }

			if (e.touches.length >= 2) {
				this.draggingOrZooming = true
			}

			if (e.touches.length === 1) {
				this.lastDragTouchPosition = { x: touch.clientX, y: touch.clientY }
			} else {
				this.lastDragTouchPosition = null
			}
		}
		this.onTouchMoveListener = this.zoomable.ontouchmove = (e) => {
			this.touchmove_handler(e)
		}
		this.onTouchCancelListener = this.zoomable.ontouchcancel = (e) => {
			this.removeTouches(e)
		}

		// reset if the width of the iframe should ever change
		this.viewportResizeObserver = createResizeObserver(() => {
			const newMaxWidth = this.viewport.scrollWidth
			if (newMaxWidth !== this.maxWidth) {
				this.maxWidth = newMaxWidth
				this.reset()
			}
		})
		this.viewportResizeObserver.observe(this.viewport)

		this.reset()
	}

	isDraggingOrZooming() {
		return this.draggingOrZooming
	}

	/**
	 * call this method before throwing away the reference to the pinch zoom object
	 * changes to the viewport needs to be reverted. Otherwise, future operations would be influenced
	 */
	remove() {
		this.zoomable.removeEventListener("ontouchend", this.onTouchEndListener)
		this.zoomable.removeEventListener("ontouchstart", this.onTouchStartListener)
		this.zoomable.removeEventListener("ontouchcancel", this.onTouchCancelListener)
		this.zoomable.removeEventListener("ontouchmove", this.onTouchMoveListener)

		this.currentScale = this.zoomBounds.min
		this.viewportResizeObserver.disconnect()
		this.reset()
	}

	private touchmove_handler(ev: TouchEvent) {
		switch (ev.touches.length) {
			case 1:
				this.dragHandling(ev)
				break
			case 2:
				this.pinchHandling(ev)
				break
			default:
				break
		}
	}

	private removeTouches(ev: TouchEvent) {
		if (ev.touches.length === 0) {
			this.draggingOrZooming = false
		}
		this.pinchTouchIDs.clear()
	}

	private pointDistanceSquared(point1: CoordinatePair, point2: CoordinatePair): number {
		const x = point2.x - point1.x
		const y = point2.y - point1.y
		return x * x + y * y
	}

	private centerOfPoints(...points: CoordinatePair[]): CoordinatePair {
		let x = 0
		let y = 0
		for (const point of points) {
			x += point.x
			y += point.y
		}
		return { x: Math.round(x / points.length), y: Math.round(y / points.length) }
	}

	/// zooming

	/**
	 * Returns whether scaling would cause text to be too small to read
	 */
	private isOverScalingThreshold(): boolean {
		// assuming a fontSize of 16px, 0.65 scaling would result in a fontSize of 10.4px
		return this.computeMinZoomBound() < 0.65
	}

	/**
	 * Reset all transformations.
	 */
	private reset() {
		this.recomputeZoomBounds()
		const transformation = this.getSafeTransform({ x: 0, y: 0 }, this.zoomBounds.min)
		this.update(transformation)
	}

	private getZoomableDimensionsUnscaled(): { width: number; height: number } {
		// This song and dance ensures we get an accurate scroll width/height.
		const oldHeight = this.viewport.style.height
		const oldOverflow = this.viewport.style.overflow
		const oldTransform = this.zoomable.style.transform
		const oldTransformOrigin = this.zoomable.style.transformOrigin
		const oldScrollTop = this.scrollable.scrollTop

		this.viewport.style.height = px(0)
		this.viewport.style.overflow = "auto"
		this.zoomable.style.transform = ""
		this.zoomable.style.transformOrigin = ""
		const { scrollWidth: width, scrollHeight: height } = this.zoomable

		this.viewport.style.height = oldHeight
		this.viewport.style.overflow = oldOverflow
		this.zoomable.style.transform = oldTransform
		this.zoomable.style.transformOrigin = oldTransformOrigin
		this.scrollable.scrollTop = oldScrollTop
		return { width, height }
	}

	/**
	 * Some emails, especially heavily HTML formatted emails with lots of div blocks as well as emails with really
	 * large images (as opposed to handwritten emails that are mostly text), will go beyond the default width of the
	 * screen on a mobile device.
	 *
	 * We want the default view to be fully zoomed out (which would be less than 1x zoom in such cases) so that the
	 * entire email is visible.
	 */
	private computeMinZoomBound(): number {
		const maxWidth = this.viewport.getBoundingClientRect().width
		const { width } = this.getZoomableDimensionsUnscaled()
		const ratio = maxWidth / width

		return isFinite(ratio) ? clamp(ratio, MIN_ZOOM_FACTOR, 1) : 1
	}

	private recomputeZoomBounds() {
		this.zoomBounds = {
			min: this.computeMinZoomBound(),
			max: MAX_ZOOM_FACTOR,
		}

		this.onBoundsReset()
	}

	/**
	 * Compute the new transformation
	 * @param zoomPosition The position between the user's fingers from where the user is zooming in/out
	 * @param newScale The new scale value (will be clamped between min/max scale)
	 * @private
	 */
	private computeNewTransform(zoomPosition: CoordinatePair, newScale: number): Transformation {
		const currentZoomable = this.zoomable.getBoundingClientRect()
		const scaleDelta = newScale / this.currentScale

		// zoom position relative to zoomable after scaling
		const relativeZoomPosition = {
			x: (zoomPosition.x - currentZoomable.x) * scaleDelta,
			y: (zoomPosition.y - currentZoomable.y) * scaleDelta,
		}

		const newTransformOrigin = {
			x: zoomPosition.x - relativeZoomPosition.x,
			y: zoomPosition.y - relativeZoomPosition.y,
		}

		return this.getSafeTransform(newTransformOrigin, newScale)
	}

	private getSafeTransform(newTransformOrigin: CoordinatePair, newScale: number): Transformation {
		const scale = clamp(newScale, this.zoomBounds.min, this.zoomBounds.max)

		// Not zoomed in; do not do any translations
		if (scale <= this.zoomBounds.min) {
			return {
				scale,
				blockVerticalScroll: false,
				translation: {
					x: 0,
					y: 0,
				},
			}
		}

		// Zooming affects our effective scroll width and height.
		const { width, height } = this.getZoomableDimensionsUnscaled()
		const zoomableScaledWidth = width * scale
		const zoomableScaledHeight = height * scale

		// Prevent panning the document out-of-bounds.
		const leftBound = this.viewport.scrollWidth - zoomableScaledWidth + 1
		const topBound = this.viewport.scrollHeight - zoomableScaledHeight + 1
		const transformOrigin = {
			x: clamp(newTransformOrigin.x, Math.min(0, leftBound), 0),
			y: clamp(newTransformOrigin.y, Math.min(0, topBound), 0),
		}

		return {
			scale,
			blockVerticalScroll: transformOrigin.y === newTransformOrigin.y,
			translation: transformOrigin,
		}
	}

	private pinchHandling(ev: TouchEvent) {
		this.draggingOrZooming = true

		const newTouches = !(this.pinchTouchIDs.has(ev.touches[0].identifier) && this.pinchTouchIDs.has(ev.touches[1].identifier))

		if (newTouches) {
			this.lastPinchTouchPositions = {
				pointer1: { x: ev.touches[0].clientX, y: ev.touches[0].clientY },
				pointer2: { x: ev.touches[1].clientX, y: ev.touches[1].clientY },
			}
		}

		// Calculate the scaleDifference (1 = no scaleDifference, 0 = maximum pinched in, <1 pinching in -> zoom out, >1 pinching out -> zoom in
		const newTouchDistanceSquared = this.pointDistanceSquared(
			{ x: ev.touches[0].clientX, y: ev.touches[0].clientY },
			{
				x: ev.touches[1].clientX,
				y: ev.touches[1].clientY,
			},
		)
		const lastTouchDistanceSquared = this.pointDistanceSquared(this.lastPinchTouchPositions.pointer1, this.lastPinchTouchPositions.pointer2)
		const scaleDifference = Math.sqrt(newTouchDistanceSquared / lastTouchDistanceSquared)
		const newAbsoluteScale = this.currentScale + (scaleDifference - 1)

		this.lastPinchTouchPositions = {
			pointer1: { x: ev.touches[0].clientX, y: ev.touches[0].clientY },
			pointer2: { x: ev.touches[1].clientX, y: ev.touches[1].clientY },
		}

		// update current touches
		this.pinchTouchIDs = new Set<number>([ev.touches[0].identifier, ev.touches[1].identifier])

		if (newAbsoluteScale >= MAX_ZOOM_FACTOR) {
			return
		}

		// calculate new session (in theory it is not necessary to calculate a new sessionsTranslation every time, but there are a few edge cases ->
		// since it doesn't hurt we decided to recalculate it always)
		const pinchCenter = this.centerOfPoints(
			{
				x: ev.touches[0].clientX,
				y: ev.touches[0].clientY,
			},
			{ x: ev.touches[1].clientX, y: ev.touches[1].clientY },
		)
		const transformation = this.computeNewTransform(pinchCenter, newAbsoluteScale)

		this.update(transformation)
	}

	private dragHandling(ev: TouchEvent) {
		if (this.isZoomed() && this.lastDragTouchPosition) {
			if (
				Math.abs(ev.touches[0].clientX - this.currentTouchStart.x) >= DRAG_THRESHOLD_PIXELS ||
				Math.abs(ev.touches[0].clientY - this.currentTouchStart.y) >= DRAG_THRESHOLD_PIXELS
			) {
				this.draggingOrZooming = true
			}
			const delta = {
				x: ev.touches[0].clientX - this.lastDragTouchPosition.x,
				y: ev.touches[0].clientY - this.lastDragTouchPosition.y,
			}
			this.lastDragTouchPosition = { x: ev.touches[0].clientX, y: ev.touches[0].clientY }

			const currentRect = this.zoomable.getBoundingClientRect()

			// FIXME update comment
			// intuitive formula:
			// newPosition = transformOriginAbsolutePosition - relativeTransformOrigin * scaling	| substitute unknown values
			// currentRect.x + delta.x = (currentOriginalRect + this.pinchSessionTranslation + transformOrigin) - (transformOrigin * this.currentScale)	| solve for transformOrigin
			//
			// transformOrigin = (currentRect.x + delta.x - (currentOriginalRect.x + this.pinchSessionTranslation.x)) / (1 - this.currentScale)
			let newTransformOrigin = {
				x: currentRect.x + delta.x,
				y: currentRect.y + delta.y,
			}

			const transformation = this.getSafeTransform(newTransformOrigin, this.currentScale)

			if (!transformation.blockVerticalScroll) {
				// If we've hit the top or bottom and can't pan any further, scroll the scrollable, instead
				this.scrollable.style.overflowY = ""
			} else {
				// Otherwise, prevent the scrollable from moving around, too!
				this.scrollable.style.overflowY = "hidden"
			}

			this.update(transformation)
		}
	}

	private handleDoubleTap(
		event: TouchEvent,
		target: EventTarget | null,
		singleClickAction: (e: TouchEvent, target: EventTarget | null) => void,
		doubleClickAction: (e: TouchEvent) => void,
	) {
		const now = Date.now()
		const touch = event.changedTouches[0]

		// If there are no touches or it's not cancellable event (e.g. scroll)
		if (!touch || !event.cancelable) {
			return
		}

		// If something is selected, don't handle double tap
		if (!assertNotNull(this.viewport.contentDocument).getSelection()?.isCollapsed) {
			return
		}

		event.preventDefault()

		if (
			now - this.firstTapTime < DOUBLE_TAP_TIME_MS &&
			Math.abs(touch.clientX - this.lastDoubleTapTouchStart.x) < DOUBLE_TAP_MAXIMUM_DISTANCE_PX && // make sure that the double tap stays within the right radius
			Math.abs(touch.clientY - this.lastDoubleTapTouchStart.y) < DOUBLE_TAP_MAXIMUM_DISTANCE_PX
		) {
			this.firstTapTime = 0
			doubleClickAction(event)
		} else {
			setTimeout(() => {
				if (
					this.firstTapTime === now && // same touch, if a second tap was performed this condition is false
					Math.abs(touch.clientX - this.currentTouchStart.x) < DOUBLE_TAP_MAXIMUM_DISTANCE_PX && // otherwise single fast drag is recognized as a click
					Math.abs(touch.clientY - this.currentTouchStart.y) < DOUBLE_TAP_MAXIMUM_DISTANCE_PX
				) {
					// at this point we are sure that there is no second tap for a double tap

					// We need to verify if it was a long press, so we don't clear the text selection in this case
					if (now - this.currentTouchStart.startTime < LONG_PRESS_MIN_MS) window.getSelection()?.empty() // deselect any selected text

					singleClickAction(event, target)
				}
			}, DOUBLE_TAP_TIME_MS)
		}
		this.lastDoubleTapTouchStart = this.currentTouchStart
		this.firstTapTime = now
	}

	/**
	 * Apply the new transformation
	 */
	private update(newTransformation: Transformation) {
		const { scale, translation } = newTransformation
		this.currentScale = scale
		if (translation.x === 0 && translation.y === 0 && this.currentScale === 1) {
			// No transformations are being applied (default)
			this.zoomable.style.transformOrigin = ""
			this.zoomable.style.transform = ""
		} else {
			this.zoomable.style.transformOrigin = TOP_LEFT_TRANSFORM_ORIGIN
			this.zoomable.style.transform = `translate3d(${px(translation.x)}, ${px(translation.y)}, 0) scale(${this.currentScale})`
		}
	}

	isZoomed(): boolean {
		return this.currentScale !== this.zoomBounds.min
	}
}
