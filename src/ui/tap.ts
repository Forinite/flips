/**
 * Takes a canvas out of the browser's own gesture handling. Without this, lifting the pen after a quick stroke counts
 * as a fling, and the browser then ignores the next tap, wherever it lands. Double taps are reported by hand instead.
 */
export function ownTouches(el: HTMLElement, double: (e: PointerEvent) => void): () => void {
  let last = { t: 0, x: 0, y: 0 }, start = { t: 0, x: 0, y: 0 }
  const stop = (e: TouchEvent) => e.preventDefault()
  const down = (e: PointerEvent) => { start = { t: e.timeStamp, x: e.clientX, y: e.clientY } }
  const up = (e: PointerEvent) => {
    if (e.pointerType !== 'touch' || e.timeStamp - start.t > 260 || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 12) { last.t = 0; return }
    if (e.timeStamp - last.t < 340 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 26) { last.t = 0; double(e) } else last = { t: e.timeStamp, x: e.clientX, y: e.clientY }
  }
  el.addEventListener('touchstart', stop, { passive: false }); el.addEventListener('pointerdown', down); el.addEventListener('pointerup', up)
  return () => { el.removeEventListener('touchstart', stop); el.removeEventListener('pointerdown', down); el.removeEventListener('pointerup', up) }
}
/** The same protection for everything else that is dragged by hand: bar handles, sheet grabs, the floating preview. */
export function ownDragHandles(): () => void {
  const stop = (e: TouchEvent) => { const t = e.target as HTMLElement; if (t.closest?.('.handle,.sheet-grab,.m-pull,.m-mini') && !t.closest('button')) e.preventDefault() }
  document.addEventListener('touchstart', stop, { passive: false })
  return () => document.removeEventListener('touchstart', stop)
}
