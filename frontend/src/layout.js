// Responsive table helpers: tables never scroll sideways. Each table measures the
// width it has, shows the columns that fit (most important first) and moves the
// rest into the row's expandable detail panel.
import { useEffect, useState } from 'react'

// Below this table width the detail panel uses compact padding (keep in sync with App.css)
export const COMPACT_TABLE = 700

// Current clientWidth of the element (excludes its vertical scrollbar)
export function useElementWidth(ref) {
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return width
}

// Rough table width before the first measurement, so the first paint is close
export function fallbackWidth() {
  if (typeof window === 'undefined') return 1200
  const w = window.innerWidth
  return w > 960 ? w - 256 - 20 : w
}

// A column is either fixed ({ width }) or flexible ({ flex: true, min }) and shares spare space
export function columnWidth(c) {
  return c.flex ? c.min : c.width
}

export function totalWidth(columns) {
  return columns.reduce((sum, c) => sum + columnWidth(c), 0)
}

// Keeps columns in rank order (1 = most important) until the next one would not fit.
// The top-ranked column is always kept. Returns both lists in display order.
export function fitColumns(columns, available) {
  const keep = new Set()
  let used = 0
  for (const c of [...columns].sort((a, b) => a.rank - b.rank)) {
    const w = columnWidth(c)
    if (keep.size > 0 && used + w > available) break
    keep.add(c.key)
    used += w
  }
  return {
    visible: columns.filter(c => keep.has(c.key)),
    hidden: columns.filter(c => !keep.has(c.key)),
  }
}

export function cellClass(column, row) {
  return [column.align === 'right' && 'num', column.className, column.cellClass?.(row)].filter(Boolean).join(' ')
}
