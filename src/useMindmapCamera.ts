import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { Camera, clampCamera, fitCamera, MapBounds, panCamera, ViewSize, zoomAt } from "./mindmapCamera"

export function useMindmapCamera(bounds: MapBounds, ready: boolean) {
  const viewport = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const current = useRef<Camera>({ x: 0, y: 0, zoom: 1 })
  const target = useRef(current.current)
  const size = useRef<ViewSize>({ width: 0, height: 0 })
  const latestBounds = useRef(bounds)
  const frame = useRef(0)
  const initialized = useRef(false)
  const reducedMotion = useRef(false)
  const [zoom, setZoom] = useState(1)
  const [isPanning, setIsPanning] = useState(false)
  const pointer = useRef<{ id: number, x: number, y: number } | null>(null)
  latestBounds.current = bounds

  const paint = useCallback((value: Camera) => {
    current.current = value
    if (canvas.current) {
      // One atomic transform, with no scroll offsets or resized scroll surfaces.
      canvas.current.style.transform = `translate3d(${value.x}px, ${value.y}px, 0) scale(${value.zoom})`
    }
    setZoom(previous => Math.round(previous * 100) === Math.round(value.zoom * 100) ? previous : value.zoom)
  }, [])

  const stop = useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    target.current = current.current
  }, [])

  const moveTo = useCallback((value: Camera, animate = true) => {
    target.current = clampCamera(value, size.current, latestBounds.current)
    if (!animate || reducedMotion.current) {
      cancelAnimationFrame(frame.current)
      frame.current = 0
      paint(target.current)
      return
    }
    if (frame.current) return
    let last = performance.now()
    const tick = (time: number) => {
      const amount = 1 - Math.exp(-Math.min(50, time - last) / 48)
      last = time
      const from = current.current
      const to = target.current
      const next = { x: from.x + (to.x - from.x) * amount, y: from.y + (to.y - from.y) * amount,
        zoom: from.zoom + (to.zoom - from.zoom) * amount }
      if (Math.abs(to.x - next.x) + Math.abs(to.y - next.y) < 0.1 && Math.abs(to.zoom - next.zoom) < 0.0001) {
        paint(to)
        frame.current = 0
      } else {
        paint(next)
        frame.current = requestAnimationFrame(tick)
      }
    }
    frame.current = requestAnimationFrame(tick)
  }, [paint])

  const fit = useCallback((animate = true) => {
    moveTo(fitCamera(size.current, latestBounds.current), animate)
  }, [moveTo])

  useLayoutEffect(() => {
    const element = viewport.current
    if (!element) return
    const measure = () => {
      const next = { width: element.clientWidth, height: element.clientHeight }
      const previous = size.current
      if (next.width === previous.width && next.height === previous.height) return
      size.current = next
      if (initialized.current) moveTo({ ...current.current,
        x: current.current.x + (next.width - previous.width) / 2,
        y: current.current.y + (next.height - previous.height) / 2 }, false)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [moveTo])

  useLayoutEffect(() => {
    if (ready && !initialized.current && size.current.width) {
      initialized.current = true
      fit(false)
    }
  }, [ready, bounds, fit])

  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => { reducedMotion.current = media.matches }
    update()
    media.addEventListener("change", update)
    return () => { media.removeEventListener("change", update); stop() }
  }, [stop])

  const changeZoom = useCallback((factor: number, absolute = false) => {
    const point = { x: size.current.width / 2, y: size.current.height / 2 }
    moveTo(zoomAt(target.current, absolute ? factor : target.current.zoom * factor, point))
  }, [moveTo])

  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const wheel = (event: WheelEvent) => {
      // Forms have their own scroll area; keep long descriptions and attachments usable.
      if ((event.target as Element).closest(".mindmapNodeEditor")) {
        event.stopPropagation()
        return
      }
      event.preventDefault()
      if (pointer.current) return
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.current.height : 1)
      const rect = element.getBoundingClientRect()
      moveTo(zoomAt(target.current, target.current.zoom * Math.exp(-Math.max(-300, Math.min(300, delta)) * 0.002),
        { x: event.clientX - rect.left, y: event.clientY - rect.top }))
    }
    element.addEventListener("wheel", wheel, { passive: false })
    return () => element.removeEventListener("wheel", wheel)
  }, [moveTo])

  const focus = useCallback((rect: MapBounds, zoomIn = false, priority?: MapBounds) => {
    const maxZoom = zoomIn ? 1 : current.current.zoom
    const together = fitCamera(size.current, rect, maxZoom)
    const primary = priority ? fitCamera(size.current, priority, maxZoom) : together
    // A distant parent must not make the new task form too small to read.
    moveTo(together.zoom >= primary.zoom * 0.75 ? together : primary)
  }, [moveTo])

  const panBy = useCallback((dx: number, dy: number) => {
    stop()
    moveTo(panCamera(current.current, dx, dy, size.current, latestBounds.current), false)
  }, [moveTo, stop])

  return { viewport, canvas, zoom, isPanning, fit, focus, changeZoom, panBy,
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || (event.target as Element).closest(".mindmapNode")) return
      stop()
      pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
      event.currentTarget.setPointerCapture(event.pointerId)
      event.currentTarget.focus({ preventScroll: true })
      setIsPanning(true)
      event.preventDefault()
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      const previous = pointer.current
      if (!previous || previous.id !== event.pointerId) return
      panBy(event.clientX - previous.x, event.clientY - previous.y)
      pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
    },
    endPan: () => { pointer.current = null; setIsPanning(false) },
  }
}
