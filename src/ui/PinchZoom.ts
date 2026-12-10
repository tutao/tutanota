import { assertNotNull, clamp } from "@tutao/utils"

type CoordinatePair = {
	x: number
	y: number
}

// we don't want the min zoom factor to be 0 because 0x zoom does not make sense (you would not see anything)
const MIN_ZOOM_FACTOR: number = 0.01
const MAX_ZOOM_FACTOR: number = 3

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
	private readonly onTouchEndListener: EventListener | null = null
	private readonly onTouchStartListener: EventListener | null = null
	private readonly onTouchCancelListener: EventListener | null = null
	private readonly onTouchMoveListener: EventListener | null = null
	private readonly viewportResizeObserver: ResizeObserver

	/// provide the current state of the pinch zoom object for external access
	private draggingOrZooming: boolean = false
	private currentTouchStart: {
		x: number
		y: number
		startTime: number
	} = { x: 0, y: 0, startTime: 0 }
	// dragging below this threshold is not considered dragging, but noise
	static DRAG_THRESHOLD = 10

	/// zooming
	private pinchTouchIDs: Set<number> = new Set<number>()
	private lastPinchTouchPositions: { pointer1: CoordinatePair; pointer2: CoordinatePair } = {
		pointer1: { x: 0, y: 0 },
		pointer2: { x: 0, y: 0 },
	}
	private pinchSessionTranslation: CoordinatePair = { x: 0, y: 0 }
	// values of this variable should only be the result of the calculateSafeScaleValue function (except from the initial value the value must never be 1 due to division by 1-scale). Never set values directly!
	private currentScale = 1

	/// dragging
	// null if there was no previous touch position related to dragging
	private lastDragTouchPosition: CoordinatePair | null = null

	// Apple considers that a press event is a long press after 500ms
	// Google considers after 400ms
	// https://developer.apple.com/documentation/uikit/uilongpressgesturerecognizer/1616423-minimumpressduration
	// https://android.googlesource.com/platform/frameworks/base/+/master/core/java/android/view/ViewConfiguration.java
	private readonly LONG_PRESS_MIN_MS = 400

	/// double tap
	// Two consecutive taps are recognized as double tap if they occur within this time span
	private DOUBLE_TAP_TIME_MS = 350
	// the radius in which we recognize a second tap or single click (and not drag)
	private SAME_POSITION_RADIUS = 40
	private lastDoubleTapTouchStart: {
		x: number
		y: number
	} = { x: 0, y: 0 }
	private firstTapTime = 0

	// The element we are zooming
	private readonly zoomable: HTMLElement

	private zoomBounds = { min: 1, max: 3 }

	/**
	 * Creates a PinchZoom object and immediately starts recognizing and reacting to zoom, drag and tab gestures.
	 * @precondition zoomable.x <= viewport.x && zoomable.y <= viewport.y && zoomable.x2 >= viewport.x2 && zoomable.y2 >= viewport.y2
	 * @precondition zoomable must have been rendered already at least once.
	 * @param viewport The HTMLIFrameElement in which the zoomable is zoomed and dragged.
	 * @param scrollable The scrollable HTMLElement in which the viewport is located.
	 * @param singleClickAction This function is called whenever a single click on the zoomable is detected, e.g. on a link. Since the PinchZoom class prevents all default actions these clicks need to be handled outside of this class.
	 */
	constructor(
		private readonly viewport: HTMLIFrameElement,
		private readonly scrollable: HTMLElement,
		singleClickAction: (e: Event, target: EventTarget | null) => void,
	) {
		this.zoomable = assertNotNull(this.viewport.contentDocument).body

		if (this.isOverScalingThreshold()) {
			this.zoomable.style.overflowWrap = "anywhere"
		}

		this.zoomable.style.touchAction = "pan-y pan-x" // makes zooming smooth
		this.zoomable.style.minWidth = "100%" // for correct zooming behavior the content of the zoomable should match the zoomable
		this.zoomable.style.width = "fit-content" // prevents overflowing issues

		// for the double tap
		this.onTouchEndListener = this.zoomable.ontouchend = (e) => {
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
						const translationAndOrigin = this.calculateSessionsTranslationAndTransformOrigin({
							x: e.changedTouches[0].clientX,
							y: e.changedTouches[0].clientY,
						})

						const newTransformOrigin = this.setCurrentSafePosition(
							translationAndOrigin.newTransformOrigin,
							translationAndOrigin.sessionTranslation,
							scale,
						).newTransformOrigin
						this.update(newTransformOrigin)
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
		this.viewportResizeObserver = new ResizeObserver(() => {
			this.reset()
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
		if (this.onTouchEndListener) {
			this.zoomable.removeEventListener("ontouchend", this.onTouchEndListener)
		}
		if (this.onTouchStartListener) {
			this.zoomable.removeEventListener("ontouchstart", this.onTouchStartListener)
		}
		if (this.onTouchCancelListener) {
			this.zoomable.removeEventListener("ontouchcancel", this.onTouchCancelListener)
		}
		if (this.onTouchMoveListener) {
			this.zoomable.removeEventListener("ontouchmove", this.onTouchMoveListener)
		}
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

	private pointDistance(point1: CoordinatePair, point2: CoordinatePair): number {
		return Math.round(Math.sqrt(Math.pow(point2.x - point1.x, 2) + Math.pow(point2.y - point1.y, 2)))
	}

	private centerOfPoints(...points: CoordinatePair[]): CoordinatePair {
		let x = 0
		let y = 0
		for (let point of points) {
			x += point.x
			y += point.y
		}
		return { x: Math.round(x / points.length), y: Math.round(y / points.length) }
	}

	private getViewportPosition() {
		let { top, left, right, bottom, width, height } = this.viewport.getBoundingClientRect()

		return {
			x: left + this.scrollable.scrollLeft,
			x2: right + this.scrollable.scrollLeft,
			y: top + this.scrollable.scrollTop,
			y2: bottom + this.scrollable.scrollTop,
			width,
			height,
		}
	}

	/**
	 * Returns whether scaling would cause text to be too small to read
	 */
	private isOverScalingThreshold(): boolean {
		// assuming a fontSize of 16px, 0.65 scaling would result in a fontSize of 10.4px
		return this.getDefaultZoomRatio() < 0.65
	}

	/// zooming

	/**
	 * Reset all transformations.
	 */
	private reset() {
		this.recomputeZoomBounds()
		const newTransformOrigin = this.setCurrentSafePosition({ x: 0, y: 0 }, { x: 0, y: 0 }, this.zoomBounds.min).newTransformOrigin
		// console.trace("BANANA PinchZoom.reset ", newTransformOrigin)
		this.update(newTransformOrigin)
	}

	private getZoomableDimensionsUnscaled(): { width: number; height: number } {
		// This song and dance ensures we get an accurate scroll width/height.
		const oldOverflow = this.viewport.style.overflow
		const oldTransform = this.zoomable.style.transform
		const oldTransformOrigin = this.zoomable.style.transformOrigin
		this.viewport.style.overflow = "auto"
		this.zoomable.style.transform = ""
		this.zoomable.style.transformOrigin = ""
		const { scrollWidth: width, scrollHeight: height } = assertNotNull(this.viewport.contentDocument).body
		this.viewport.style.overflow = oldOverflow
		this.zoomable.style.transform = oldTransform
		this.zoomable.style.transformOrigin = oldTransformOrigin
		return { width, height }
	}

	// FIXME rename maybe computeMinZoomBound
	private getDefaultZoomRatio(): number {
		const maxWidth = this.viewport.getBoundingClientRect().width

		// This song and dance ensures we get an accurate scroll width.
		const { width } = this.getZoomableDimensionsUnscaled()

		// Some emails, especially heavily HTML formatted emails with lots of div blocks as well as emails with really
		// large images (as opposed to handwritten emails that are mostly text), will go beyond the default width of the
		// screen on a mobile device.
		//
		// We want the default view to be fully zoomed out (which would be less than 1x zoom in those cases) so that the
		// entire email is visible.
		const ratio = maxWidth / width

		return isFinite(ratio) ? clamp(ratio, MIN_ZOOM_FACTOR, 1) : 1
	}

	private recomputeZoomBounds() {
		this.zoomBounds = {
			min: this.getDefaultZoomRatio(),
			max: MAX_ZOOM_FACTOR,
		}
	}

	/**
	 * Calculate the nw sessionTranslation and transformOrigin dependent on the new finger position for flawless zooming behavior.
	 * Dependent on the new position of the fingers the sessionTranslation is calculated so that the transformOrigin is in the center of the touch points
	 * The session translation is the offset by which the original/initial zoomable is moved inside the viewport in a non-scaled state, so that when scaling to the current scale factor (this.currentScale) at the
	 * calculated transform origin we get the current position and size of the zoomable inside the viewport.
	 * The transform origin is the position relative to the original/initial zoomable position (non-scaled) at which we need to zoom in so that we get the current  position and size of the zoomable inside the viewport (with applied session translation).
	 * @param absoluteZoomPosition The position in which the user wants to zoom, i.e. the center between the two fingers. This position is relative to the screen coordinates.
	 */
	private calculateSessionsTranslationAndTransformOrigin(absoluteZoomPosition: CoordinatePair): {
		sessionTranslation: CoordinatePair
		newTransformOrigin: CoordinatePair
	} {
		const currentZoomable = this.zoomable.getBoundingClientRect()

		// We want to use the new absoluteZoomPosition as the new transformOrigin. This is needed for expected zooming behavior.
		// Since we know the current position and the new desired transformOrigin we can calculate the new zoomable position from which the
		// transformation would be correct.
		// intuitive formula
		// currentZoomable = absoluteTransformOrigin - (relativeTransformOrigin * this.currentScale)	| substitute unknown values
		// currentZoomable = absoluteZoomPosition - ((absoluteZoomPosition - newPosition) * this.currentScale)	| solve for newPosition
		//
		// newPosition = (currentZoomable.x + absoluteZoomPosition.x * (this.currentScale - 1)) / this.currentScale
		const transformedInitialZoomable = {
			x: (currentZoomable.x + absoluteZoomPosition.x * (this.currentScale - 1)) / this.currentScale,
			y: (currentZoomable.y + absoluteZoomPosition.y * (this.currentScale - 1)) / this.currentScale,
		}

		// transform origin
		// is relative to the new transformed zoomable
		const transformOrigin = {
			x: absoluteZoomPosition.x - transformedInitialZoomable.x,
			y: absoluteZoomPosition.y - transformedInitialZoomable.y,
		}

		return { sessionTranslation: transformedInitialZoomable, newTransformOrigin: transformOrigin }
	}

	/**
	 * Calculate the transform origin that is needed to the desired targetCoordinates of the zoomable, given the session translation, the targetCoordinates and the scale
	 */
	private calculateTransformOriginFromTarget(targetCoordinates: CoordinatePair, sessionTranslation: CoordinatePair, scale: number): CoordinatePair {
		return {
			x: (sessionTranslation.x - targetCoordinates.x) / (scale - 1),
			y: (sessionTranslation.y - targetCoordinates.y) / (scale - 1),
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
		const scaleDifference =
			this.pointDistance(
				{ x: ev.touches[0].clientX, y: ev.touches[0].clientY },
				{
					x: ev.touches[1].clientX,
					y: ev.touches[1].clientY,
				},
			) / this.pointDistance(this.lastPinchTouchPositions.pointer1, this.lastPinchTouchPositions.pointer2)
		const newAbsoluteScale = this.currentScale + (scaleDifference - 1)

		this.lastPinchTouchPositions = {
			pointer1: { x: ev.touches[0].clientX, y: ev.touches[0].clientY },
			pointer2: { x: ev.touches[1].clientX, y: ev.touches[1].clientY },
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
		const startedPinchSession = this.calculateSessionsTranslationAndTransformOrigin(pinchCenter)
		const transformOrigin = startedPinchSession.newTransformOrigin
		const pinchSessionTranslation = startedPinchSession.sessionTranslation

		//update current touches
		this.pinchTouchIDs = new Set<number>([ev.touches[0].identifier, ev.touches[1].identifier])

		const newTransformOrigin = this.setCurrentSafePosition(transformOrigin, pinchSessionTranslation, newAbsoluteScale).newTransformOrigin
		this.update(newTransformOrigin)
	}

	private dragHandling(ev: TouchEvent) {
		if (this.isZoomed() && this.lastDragTouchPosition) {
			if (
				Math.abs(ev.touches[0].clientX - this.currentTouchStart.x) >= PinchZoom.DRAG_THRESHOLD ||
				Math.abs(ev.touches[0].clientY - this.currentTouchStart.y) >= PinchZoom.DRAG_THRESHOLD
			) {
				this.draggingOrZooming = true
			}
			const delta = {
				x: ev.touches[0].clientX - this.lastDragTouchPosition.x,
				y: ev.touches[0].clientY - this.lastDragTouchPosition.y,
			}
			this.lastDragTouchPosition = { x: ev.touches[0].clientX, y: ev.touches[0].clientY }

			const currentRect = this.zoomable.getBoundingClientRect()

			// intuitive formula:
			// newPosition = transformOriginAbsolutePosition - relativeTransformOrigin * scaling	| substitute unknown values
			// currentRect.x + delta.x = (currentOriginalRect + this.pinchSessionTranslation + newTransformOrigin) - (newTransformOrigin * this.currentScale)	| solve for newTransformOrigin
			//
			// newTransformOrigin = (currentRect.x + delta.x - (currentOriginalRect.x + this.pinchSessionTranslation.x)) / (1 - this.currentScale)
			let newTransformOrigin = {
				x: (currentRect.x + delta.x - this.pinchSessionTranslation.x) / (1 - this.currentScale), // zoom is never 1
				y: (currentRect.y + delta.y - this.pinchSessionTranslation.y) / (1 - this.currentScale),
			}
			let newPinchSessionTranslation = this.pinchSessionTranslation

			// for too large emails and scale 1 we manually need to set the sessionTranslation to allow dragging
			// dragging via adjusting the transform origin does not work for scale=1
			if (this.currentScale === 1) {
				newTransformOrigin = { x: 0, y: 0 } // otherwise NaN but the value does not have any impact
				newPinchSessionTranslation = {
					x: newPinchSessionTranslation.x + delta.x,
					y: newPinchSessionTranslation.y + delta.y,
				}
			}

			const result = this.setCurrentSafePosition(newTransformOrigin, newPinchSessionTranslation, this.currentScale)
			// default behavior is allowed if vertical dragging is not detected/ possible
			// horizontal behavior is ignored
			if (ev.cancelable && result.verticalTransformationAllowed) {
				ev.preventDefault() // should prevent the default behavior of the parent elements (e.g. scrolling)
			}

			this.update(result.newTransformOrigin)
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
			now - this.firstTapTime < this.DOUBLE_TAP_TIME_MS &&
			Math.abs(touch.clientX - this.lastDoubleTapTouchStart.x) < this.SAME_POSITION_RADIUS && // make sure that the double tap stays within the right radius
			Math.abs(touch.clientY - this.lastDoubleTapTouchStart.y) < this.SAME_POSITION_RADIUS
		) {
			this.firstTapTime = 0
			doubleClickAction(event)
		} else {
			setTimeout(() => {
				if (
					this.firstTapTime === now && // same touch, if a second tap was performed this condition is false
					Math.abs(touch.clientX - this.currentTouchStart.x) < this.SAME_POSITION_RADIUS && // otherwise single fast drag is recognized as a click
					Math.abs(touch.clientY - this.currentTouchStart.y) < this.SAME_POSITION_RADIUS
				) {
					// at this point we are sure that there is no second tap for a double tap

					// We need to verify if it was a long press, so we don't clear the text selection in this case
					if (now - this.currentTouchStart.startTime < this.LONG_PRESS_MIN_MS) window.getSelection()?.empty() // deselect any selected text

					singleClickAction(event, target)
				}
			}, this.DOUBLE_TAP_TIME_MS)
		}
		this.lastDoubleTapTouchStart = this.currentTouchStart
		this.firstTapTime = now
	}

	/**
	 * Applies the current session translation and scale to the zoomable, so it becomes visible.
	 */
	private update(newTransformOrigin: CoordinatePair) {
		if (this.pinchSessionTranslation.x === 0 && this.pinchSessionTranslation.y === 0 && this.currentScale === 1) {
			this.zoomable.style.transform = ""
			this.zoomable.style.transformOrigin = ""
		} else {
			this.zoomable.style.transformOrigin = `${newTransformOrigin.x}px ${newTransformOrigin.y}px`
			this.zoomable.style.transform = `translate3d(${this.pinchSessionTranslation.x}px, ${this.pinchSessionTranslation.y}px, 0) scale(${this.currentScale})`
		}
	}

	/**
	 * Checks whether the zoomable is still in the allowed are (viewport) after applying the transformations
	 * if not allowed -> adjust the transformOrigin to keep the transformed zoomable in an allowed state
	 * apply changes to sessionTranslation, zoom and transformOrigin
	 */
	private setCurrentSafePosition(
		newTransformOrigin: CoordinatePair,
		newPinchSessionTranslation: CoordinatePair,
		newScale: number,
	): {
		verticalTransformationAllowed: boolean
		horizontalTransformationAllowed: boolean
		newTransformOrigin: CoordinatePair
	} {
		newScale = clamp(newScale, this.zoomBounds.min, this.zoomBounds.max)
		const scaleDelta = newScale / this.currentScale
		this.currentScale = newScale

		// Not zoomed in; do not do any translations
		if (newScale <= this.zoomBounds.min) {
			this.pinchSessionTranslation = { x: 0, y: 0 }
			return {
				verticalTransformationAllowed: false,
				horizontalTransformationAllowed: false,
				newTransformOrigin: {
					x: 0,
					y: 0,
				},
			}
		}

		// calculate position after transform
		const scaledWidth = this.zoomable.scrollWidth * scaleDelta
		const scaledHeight = this.zoomable.scrollHeight * scaleDelta
		const left = Math.ceil(newTransformOrigin.x * (1 - newScale) + newPinchSessionTranslation.x) - 1
		const right = Math.floor(left + scaledWidth) + 1
		const top = Math.ceil(newTransformOrigin.y * (1 - newScale) + newPinchSessionTranslation.y) - 1
		const bottom = Math.floor(top + scaledHeight) + 1

		console.log("BANANA ", left, right, top, bottom)

		if (left >= 0) {
			console.log("BANANA left")
		}
		if (scaledWidth <= this.viewport.scrollWidth) {
			console.log("BANANA right")
		}
		if (top >= 0) {
			console.log("BANANA top")
		}
		if (scaledHeight <= this.viewport.scrollHeight) {
			console.log("BANANA bottom")
		}

		return {
			newTransformOrigin,
			horizontalTransformationAllowed: true,
			verticalTransformationAllowed: true,
		}

		// transform-origin is meaningless at 1x zoom, and we end up dividing by zero
		if (newScale === 1) {
			newScale = 1.01
		}

		const viewportPosition = this.getViewportPosition()
		const contentsDimensions = this.getZoomableDimensionsUnscaled()
		const transformation = this.simulateTransformation(
			viewportPosition.width,
			viewportPosition.height,
			newTransformOrigin,
			newPinchSessionTranslation,
			viewportPosition,
			newScale,
		)

		this.pinchSessionTranslation = newPinchSessionTranslation

		// let min: { x: number; y: number }
		// let max: { x: number; y: number }

		const min = {
			x: this.pinchSessionTranslation.x / (newScale - 1),
			y: this.pinchSessionTranslation.y / (newScale - 1),
		}

		const max = {
			x: 1 / 0,
			y: 1 / 0,
		}

		// const b = {
		// 	x: contentsDimensions.width * newScale - viewportPosition.width - a.x,
		// 	y: contentsDimensions.height * newScale - viewportPosition.height - a.y,
		// }
		//
		// const min = a.x > b.x ? b : a
		// const max = a.x > b.x ? a : b

		const finalTransformOrigin = { ...newTransformOrigin }
		let verticalTransformationAllowed = true
		let horizontalTransformationAllowed = true

		if (finalTransformOrigin.x < min.x) {
			horizontalTransformationAllowed = false
			finalTransformOrigin.x = min.x
		} else if (finalTransformOrigin.x > max.x) {
			horizontalTransformationAllowed = false
			finalTransformOrigin.x = max.x
		}

		if (finalTransformOrigin.y < min.y) {
			verticalTransformationAllowed = false
			finalTransformOrigin.y = min.y
		} else if (finalTransformOrigin.y > max.y) {
			verticalTransformationAllowed = false
			finalTransformOrigin.y = max.y
		}

		return {
			verticalTransformationAllowed,
			horizontalTransformationAllowed,
			newTransformOrigin: finalTransformOrigin,
		}

		{
			const viewportBox = this.getViewportPosition()

			// keep the zooming factor within the defined boundaries
			const scaleDelta = newScale - this.currentScale

			const zoomableWidth = this.zoomable.scrollWidth
			const zoomableHeight = this.zoomable.scrollHeight
			const multiplier = scaleDelta > 0 ? scaleDelta : -1 / scaleDelta
			const zoomedBoxWidth = zoomableWidth * multiplier
			const zoomedBoxHeight = zoomableHeight * multiplier
			const zoomableBoxAfter = {
				left: newTransformOrigin.x,
				top: newTransformOrigin.y,
				right: newTransformOrigin.x + zoomedBoxWidth,
				bottom: newTransformOrigin.y + zoomedBoxHeight,
			}

			const correctLeft = zoomableBoxAfter.left > 0
			const correctTop = zoomableBoxAfter.top > 0
			const correctRight = zoomableBoxAfter.right < viewportBox.width
			const correctBottom = zoomableBoxAfter.bottom < viewportBox.height

			if (correctLeft) {
				newTransformOrigin.x -= zoomableBoxAfter.left
			}
			if (correctRight) {
				newTransformOrigin.x += zoomableBoxAfter.left
			}
			if (correctTop) {
				newTransformOrigin.y -= zoomableBoxAfter.top
			}
			if (correctBottom) {
				newTransformOrigin.y -= zoomableBoxAfter.top
			}

			return {
				horizontalTransformationAllowed: !correctLeft && !correctRight,
				verticalTransformationAllowed: !correctTop && !correctBottom,
				newTransformOrigin,
			}

			const viewportRect = this.getViewportPosition()

			// Since we don't round the screen coordinates, without adding a small tolerance (+-1) unwanted behavior shows up (e.g. tiny differences in the coordinates)
			const borders = {
				x: viewportRect.x - 1,
				y: viewportRect.y - 1,
				x2: viewportRect.x2 + 1,
				y2: viewportRect.y2 + 1,
			}

			// keep the zooming factor within the defined boundaries
			newScale = clamp(newScale, this.zoomBounds.min, this.zoomBounds.max)

			const targetedOutcome = this.simulateTransformation(
				viewportRect.x2 - viewportRect.x, // width
				viewportRect.y2 - viewportRect.y, // height
				newTransformOrigin,
				newPinchSessionTranslation,
				viewportRect,
				newScale,
			)

			const targetedHeight = targetedOutcome.y2 - targetedOutcome.y
			const targetedWidth = targetedOutcome.x2 - targetedOutcome.x

			const horizontal1Allowed = targetedOutcome.x <= borders.x
			const horizontal2Allowed = targetedOutcome.x2 >= borders.x2

			const vertical1Allowed = targetedOutcome.y <= borders.y
			const vertical2Allowed = targetedOutcome.y2 >= borders.y2

			const horizontalTransformationAllowed = horizontal1Allowed && horizontal2Allowed
			const verticalTransformationAllowed = vertical1Allowed && vertical2Allowed

			// find out which operation would be illegal and calculate the adjusted transformOrigin
			let targetX = !horizontal1Allowed ? borders.x : !horizontal2Allowed ? borders.x2 - targetedWidth : targetedOutcome.x
			let targetY = !vertical1Allowed ? borders.y : !vertical2Allowed ? borders.y2 - targetedHeight : targetedOutcome.y

			if (!horizontalTransformationAllowed || !verticalTransformationAllowed) {
				newTransformOrigin = this.calculateTransformOriginFromTarget(
					{
						x: targetX - viewportRect.x,
						y: targetY - viewportRect.y,
					},
					newPinchSessionTranslation,
					newScale,
				)
			}

			// FIXME
			if (newScale === this.zoomBounds.min) {
				// not initially scaled email is back in the original state
				this.pinchSessionTranslation = { x: 0, y: 0 }
			} else {
				this.pinchSessionTranslation = newPinchSessionTranslation
			}
			this.currentScale = newScale

			return {
				verticalTransformationAllowed,
				horizontalTransformationAllowed,
				newTransformOrigin,
			}
		}
	}

	/**
	 * calculate the outcome of the css transformation
	 * this is used to check the boundaries before actually applying the transformation
	 */
	private simulateTransformation(
		originalWidth: number,
		originalHeight: number,
		transformOrigin: CoordinatePair,
		translation: CoordinatePair,
		viewportOrigin: CoordinatePair,
		scale: number,
	): { x: number; y: number; x2: number; y2: number } {
		return {
			x: transformOrigin.x - transformOrigin.x * scale + translation.x + viewportOrigin.x,
			y: transformOrigin.y - transformOrigin.y * scale + translation.y + viewportOrigin.y,
			x2: transformOrigin.x + (originalWidth - transformOrigin.x) * scale + translation.x + viewportOrigin.x,
			y2: transformOrigin.y + (originalHeight - transformOrigin.y) * scale + translation.y + viewportOrigin.y,
		}
	}

	private isZoomed(): boolean {
		return this.currentScale !== this.zoomBounds.min
	}
}
