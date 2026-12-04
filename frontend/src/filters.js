// Excel-style column filters: the shapes the backend understands (see db.js) and the
// small helpers the tables use to describe and apply them.
//   text   { in: [...] } or { nin: [...] }; null stands for a blank cell
//   number { min, max }, date { min, max } (YYYY-MM-DD), count { min, max } lines
// Either end of a range may be left out. Filters always hold Optima's own values;
// only what is shown is translated (see i18n.js).

const norm = v => (v == null || v === '' ? null : String(v))

// Does a single value pass a text filter? Used to show only the matching order lines.
export function passesText(filter, value) {
  const v = norm(value)
  return filter.in ? filter.in.includes(v) : !filter.nin.includes(v)
}

// Short description of an active filter for its chip, e.g. "ROLL", "3 selected", "≥ 1,000".
// field = { type, kind? }; i18n from useI18n()
export function filterSummary(field, filter, i18n) {
  if (!filter) return ''
  const { t } = i18n
  if (field.type === 'text') {
    const label = v => i18n.label(field.kind, v)
    if (filter.in) return filter.in.length === 1 ? label(filter.in[0]) : t('{n} selected', { n: filter.in.length })
    return filter.nin.length === 1 ? t('not {value}', { value: label(filter.nin[0]) }) : t('all but {n}', { n: filter.nin.length })
  }
  const fmt = field.type === 'date' ? v => v : v => i18n.num(v, { maximumFractionDigits: 4 })
  const { min, max } = filter
  if (min !== undefined && max !== undefined) return min === max ? fmt(min) : `${fmt(min)} – ${fmt(max)}`
  return min !== undefined ? `≥ ${fmt(min)}` : `≤ ${fmt(max)}`
}

export const hasFilters = filters => Object.keys(filters).length > 0
