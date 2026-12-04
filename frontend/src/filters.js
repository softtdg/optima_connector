// Excel-style column filters: the shapes the backend understands (see db.js) and the
// small helpers the tables use to describe and apply them.
//   text   { in: [...] } or { nin: [...] }; null stands for a blank cell
//   number { min, max }, date { min, max } (YYYY-MM-DD), count { min, max } lines
// Either end of a range may be left out.

// What a blank looks like in a value list, as in Excel
export const valueLabel = v => (v == null ? '(Blanks)' : v)

const norm = v => (v == null || v === '' ? null : String(v))

// Does a single value pass a text filter? Used to show only the matching order lines.
export function passesText(filter, value) {
  const v = norm(value)
  return filter.in ? filter.in.includes(v) : !filter.nin.includes(v)
}

const fmtNumber = v => Number(v).toLocaleString('en-GB', { maximumFractionDigits: 4 })

// Short description of an active filter for its chip, e.g. "ROLL", "3 selected", "≥ 1,000"
export function filterSummary(type, filter) {
  if (!filter) return ''
  if (type === 'text') {
    if (filter.in) return filter.in.length === 1 ? valueLabel(filter.in[0]) : `${filter.in.length} selected`
    return filter.nin.length === 1 ? `not ${valueLabel(filter.nin[0])}` : `all but ${filter.nin.length}`
  }
  const fmt = type === 'date' ? v => v : fmtNumber
  const { min, max } = filter
  if (min !== undefined && max !== undefined) return min === max ? fmt(min) : `${fmt(min)} – ${fmt(max)}`
  return min !== undefined ? `≥ ${fmt(min)}` : `≤ ${fmt(max)}`
}

export const hasFilters = filters => Object.keys(filters).length > 0
