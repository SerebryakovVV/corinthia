export type Camera = { x: number, y: number, zoom: number }
export type ViewSize = { width: number, height: number }
export type MapBounds = { left: number, top: number, right: number, bottom: number }

export const MIN_MAP_ZOOM = 0.005
export const MAX_MAP_ZOOM = 1.5

export function clampCamera(camera: Camera, size: ViewSize, bounds: MapBounds): Camera {
  // Half a viewport of breathing room lets every outer node reach the center.
  const marginX = size.width / 2 + 64
  const marginY = size.height / 2 + 64
  return {
    ...camera,
    x: Math.max(size.width - marginX - bounds.right * camera.zoom,
      Math.min(marginX - bounds.left * camera.zoom, camera.x)),
    y: Math.max(size.height - marginY - bounds.bottom * camera.zoom,
      Math.min(marginY - bounds.top * camera.zoom, camera.y)),
  }
}

export function zoomAt(camera: Camera, zoom: number, point: { x: number, y: number }): Camera {
  const next = Math.max(MIN_MAP_ZOOM, Math.min(MAX_MAP_ZOOM, zoom))
  const ratio = next / camera.zoom
  return { zoom: next, x: point.x - (point.x - camera.x) * ratio, y: point.y - (point.y - camera.y) * ratio }
}

export function panCamera(camera: Camera, dx: number, dy: number, size: ViewSize, bounds: MapBounds) {
  // Apply only the latest pointer delta. Discard overshoot instead of accumulating it.
  return clampCamera({ ...camera, x: camera.x + dx, y: camera.y + dy }, size, bounds)
}

export function fitCamera(size: ViewSize, bounds: MapBounds, maxZoom = 1): Camera {
  const zoom = Math.max(MIN_MAP_ZOOM, Math.min(maxZoom,
    Math.max(1, size.width - 80) / Math.max(1, bounds.right - bounds.left),
    Math.max(1, size.height - 80) / Math.max(1, bounds.bottom - bounds.top)))
  return { zoom, x: size.width / 2 - (bounds.left + bounds.right) / 2 * zoom,
    y: size.height / 2 - (bounds.top + bounds.bottom) / 2 * zoom }
}
