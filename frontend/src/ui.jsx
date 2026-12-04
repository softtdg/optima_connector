// Shared UI building blocks for the dashboard. Presentation only: the one fetch here
// (a filter's value list) goes through the loadValues function the page passes in.
// Text goes through useI18n().t: each string is English, with its Polish in i18n.js.
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cellClass, totalWidth } from './layout'
import { WORD_KINDS, useI18n } from './i18n'
import {
  ArrowsClockwiseIcon,
  CaretDoubleLeftIcon,
  CaretDoubleRightIcon,
  CaretDownIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CaretUpDownIcon,
  CaretUpIcon,
  CircleNotchIcon,
  FunnelSimpleIcon,
  MagnifyingGlassIcon,
  SortAscendingIcon,
  SortDescendingIcon,
  XIcon,
} from '@phosphor-icons/react'

// Placeholder for an empty table cell
export function Nil() {
  return <span className="nil">-</span>
}

export function Spinner({ size = 16 }) {
  return <CircleNotchIcon className="spin" size={size} weight="bold" />
}

const SYNC_STATUS = {
  empty:        { label: 'No data',    tone: 'neutral' },
  loaded:       { label: 'Loaded',     tone: 'success' },
  never_synced: { label: 'Never synced', tone: 'neutral' },
  syncing:      { label: 'Syncing',    tone: 'info' },
  synced:       { label: 'Synced',     tone: 'success' },
  error:        { label: 'Sync error', tone: 'danger' },
}

export function StatusBadge({ status }) {
  const { t } = useI18n()
  const { label, tone } = SYNC_STATUS[status] || { label: status, tone: 'neutral' }
  return (
    <span className={`badge badge--${tone}`}>
      {status === 'syncing' ? <Spinner size={12} /> : <span className="badge__dot" />}
      {t(label)}
    </span>
  )
}

export function Callout({ tone = 'info', icon: Icon, title, children, action, footer, onDismiss }) {
  const { t } = useI18n()
  return (
    <section className={`callout callout--${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <div className="callout__head">
        {Icon && <Icon className="callout__icon" size={18} />}
        <div className="callout__body">
          {title && <p className="callout__title">{title}</p>}
          {children && <div className="callout__text">{children}</div>}
        </div>
        {action}
        {onDismiss && (
          <button type="button" className="icon-btn icon-btn--sm" aria-label={t('Dismiss')} onClick={onDismiss}>
            <XIcon size={14} />
          </button>
        )}
      </div>
      {footer}
    </section>
  )
}

export function Notices({ items }) {
  const list = items.filter(Boolean)
  if (!list.length) return null
  return <div className="notices">{list}</div>
}

// Title row (title, count, actions) with an optional full-width search row underneath
export function PageHeader({ title, meta, loading, actions, search }) {
  const { t } = useI18n()
  return (
    <header className="page-header">
      <div className="page-header__row">
        <div className="page-header__titles">
          <h1>{title}</h1>
          {meta && <p className="page-header__meta">{meta}</p>}
        </div>
        {actions && <div className="page-header__actions">{actions}</div>}
      </div>
      {search}
      {loading && <div className="loading-bar" role="progressbar" aria-label={t('Loading')} />}
    </header>
  )
}

function isTypingTarget(el) {
  return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
}

// Search input with a "/" shortcut to focus it and Escape to clear it
export function SearchField({ value, onChange, placeholder, title, label }) {
  const { t } = useI18n()
  const inputRef = useRef(null)

  useEffect(() => {
    function onKey(e) {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      if (isTypingTarget(e.target) || document.querySelector('[aria-modal="true"]')) return
      e.preventDefault()
      inputRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="search">
      <MagnifyingGlassIcon className="search__icon" size={20} />
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => { if (e.key === 'Escape' && value) { e.preventDefault(); onChange('') } }}
        placeholder={placeholder}
        title={title || placeholder}
        aria-label={title || placeholder || label || t('Search')}
      />
      {value ? (
        <button
          type="button"
          className="icon-btn search__clear"
          aria-label={t('Clear search')}
          onClick={() => { onChange(''); inputRef.current?.focus() }}
        >
          <XIcon size={16} />
        </button>
      ) : (
        <span className="search__hint" aria-hidden="true">{t('Press')} <kbd>/</kbd> {t('to search')}</span>
      )}
    </div>
  )
}

export function Segmented({ label, value, options, onChange }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          className={`segmented__btn${value === o.value ? ' is-active' : ''}`}
          aria-pressed={value === o.value}
          title={o.title}
          lang={o.lang}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function RefreshButton({ onClick }) {
  const { t } = useI18n()
  return (
    <button type="button" className="icon-btn icon-btn--bordered" aria-label={t('Refresh')} title={t('Refresh')} onClick={onClick}>
      <ArrowsClockwiseIcon size={16} />
    </button>
  )
}

// Clicking a column label sorts by it. `sort` = { field, dir, onSort } from usePagedData.
function SortButton({ field, sort, children }) {
  const active = field === sort.field
  const Icon = active ? (sort.dir === 'asc' ? CaretUpIcon : CaretDownIcon) : CaretUpDownIcon
  return (
    <button type="button" className={`th-btn${active ? ' is-active' : ''}`} onClick={() => sort.onSort(field)}>
      <span>{children}</span>
      <Icon className="th-btn__icon" size={12} weight="bold" />
    </button>
  )
}

// The funnel at the right of a column header that opens its filter menu
function FilterTrigger({ label, active, open, onOpen }) {
  const { t } = useI18n()
  return (
    <button
      type="button"
      className={`th-filter${active ? ' is-active' : ''}${open ? ' is-open' : ''}`}
      aria-label={t(active ? 'Filter {label} (filtered)' : 'Filter {label}', { label })}
      aria-haspopup="dialog"
      aria-expanded={open}
      title={t(active ? '{label} is filtered' : 'Filter {label}', { label })}
      onClick={e => { e.stopPropagation(); onOpen(e.currentTarget) }}
    >
      <FunnelSimpleIcon size={13} weight={active ? 'fill' : 'bold'} />
    </button>
  )
}

// ── Column-config tables (see layout.js) ──
export function ColGroup({ columns, lead, trail }) {
  return (
    <colgroup>
      {lead != null && <col style={{ width: lead }} />}
      {columns.map(c => <col key={c.key} style={c.flex ? undefined : { width: c.width }} />)}
      {trail != null && <col style={{ width: trail }} />}
    </colgroup>
  )
}

// `filter` = { active, open, onOpen(button) } adds the Excel-style filter button
export function ColumnHeader({ column, sort, filter }) {
  const sorted = column.sort && column.sort === sort.field
  const label = column.sort
    ? <SortButton field={column.sort} sort={sort}>{column.label}</SortButton>
    : <span className="th-label">{column.label}</span>
  return (
    <th
      className={column.align === 'right' ? 'num' : undefined}
      aria-sort={sorted ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
    >
      {filter ? (
        <div className="th-cell">
          {label}
          <FilterTrigger label={column.label} {...filter} />
        </div>
      ) : label}
    </th>
  )
}

// ── Column filters (see filters.js for the shapes) ──
const MENU_WIDTH = 288

const SORT_WORDS = {
  text:   ['Sort A → Z', 'Sort Z → A'],
  number: ['Sort smallest → largest', 'Sort largest → smallest'],
  date:   ['Sort oldest → newest', 'Sort newest → oldest'],
}

// Excel-style filter menu for one column, opened under the button that was clicked.
// field = { key, label, type: 'text' | 'number' | 'date' | 'count', sort?, kind? }
// kind (see i18n.js) says how values are shown, e.g. 'uom' shows ROLL as "rolka" in Polish.
// sortDir is this column's current sort ('asc' | 'desc' | null). onApply(null) clears.
export function FilterMenu({ anchor, field, value, sortDir, loadValues, onApply, onSort, onClose }) {
  const { t } = useI18n()
  const ref = useRef(null)

  // Close on a click elsewhere, Escape, or when the page scrolls the anchor away
  useEffect(() => {
    function onDown(e) {
      if (!ref.current?.contains(e.target) && !anchor.contains(e.target)) onClose()
    }
    function onKey(e) {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
      anchor.focus()
    }
    function onScroll(e) {
      if (!ref.current?.contains(e.target)) onClose()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onClose)
    }
  }, [anchor, onClose])

  useEffect(() => { ref.current?.querySelector('input')?.focus() }, [])

  // Right-aligned under the anchor, kept inside the window
  const rect = anchor.getBoundingClientRect()
  const left = Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8))
  const top = rect.bottom + 6
  const maxHeight = Math.max(220, window.innerHeight - top - 12)

  const sortWords = SORT_WORDS[field.type]
  const done = filter => { onApply(filter); anchor.focus() }

  return createPortal(
    <div
      ref={ref}
      className="filter-menu"
      role="dialog"
      aria-label={t('Filter {label}', { label: field.label })}
      style={{ left, top, maxHeight, width: MENU_WIDTH }}
    >
      {field.sort && sortWords && (
        <div className="filter-menu__sort">
          {['asc', 'desc'].map((dir, i) => (
            <button
              key={dir}
              type="button"
              className={`filter-menu__sort-btn${sortDir === dir ? ' is-active' : ''}`}
              aria-pressed={sortDir === dir}
              onClick={() => { onSort(dir); anchor.focus() }}
            >
              {dir === 'asc' ? <SortAscendingIcon size={16} /> : <SortDescendingIcon size={16} />}
              {t(sortWords[i])}
            </button>
          ))}
        </div>
      )}
      {field.type === 'text'
        ? <TextFilter field={field} value={value} loadValues={loadValues} onApply={done} onCancel={onClose} />
        : <RangeFilter field={field} value={value} onApply={done} onCancel={onClose} />}
    </div>,
    document.body
  )
}

function initialSelection(options, value) {
  const all = options.map(o => o.value)
  if (!value) return new Set(all)
  if (value.in) { const keep = new Set(value.in); return new Set(all.filter(v => keep.has(v))) }
  const drop = new Set(value.nin)
  return new Set(all.filter(v => !drop.has(v)))
}

function matchesSearch(option, term, labelOf) {
  return String(labelOf(option.value)).toLowerCase().includes(term)
    || String(option.value ?? '').toLowerCase().includes(term)
}

// Checkbox list of the column's values, with a search box. As in Excel, searching
// narrows the list and Apply then keeps only the ticked values that match the search.
function TextFilter({ field, value, loadValues, onApply, onCancel }) {
  const i18n = useI18n()
  const { t } = i18n
  const labelOf = v => i18n.label(field.kind, v)
  // A translated word (e.g. "rolka") also shows Optima's own value (ROLL)
  const withOriginal = v => WORD_KINDS.has(field.kind) && v != null && labelOf(v) !== v
  const [state, setState] = useState({ options: null, truncated: false, error: null })
  const [selected, setSelected] = useState(() => new Set())
  const [search, setSearch] = useState('')

  useEffect(() => {
    let live = true
    loadValues(field.key)
      .then(json => {
        if (!live) return
        const options = json.values || []
        setState({ options, truncated: !!json.truncated, error: null })
        setSelected(initialSelection(options, value))
      })
      .catch(() => { if (live) setState({ options: [], truncated: false, error: true }) })
    return () => { live = false }
  }, [field.key, loadValues, value])

  const { truncated, error } = state
  // The server sorts Optima's values; shown words may sort differently. Blanks stay last.
  const options = state.options && field.kind
    ? [...state.options].sort((a, b) => (a.value == null) - (b.value == null)
        || String(labelOf(a.value)).localeCompare(String(labelOf(b.value)), i18n.locale, { numeric: true, sensitivity: 'base' }))
    : state.options
  const term = search.trim().toLowerCase()
  const visible = options ? (term ? options.filter(o => matchesSearch(o, term, labelOf)) : options) : []
  const visibleOn = visible.filter(o => selected.has(o.value)).length
  const allOn = visible.length > 0 && visibleOn === visible.length

  function onSearch(text) {
    setSearch(text)
    // New search results start ticked, as in Excel
    const found = text.trim().toLowerCase()
    if (found && options) setSelected(prev => new Set([...prev, ...options.filter(o => matchesSearch(o, found, labelOf)).map(o => o.value)]))
  }

  function toggle(v) {
    setSelected(prev => { const next = new Set(prev); next.has(v) ? next.delete(v) : next.add(v); return next })
  }

  function toggleAll() {
    setSelected(prev => {
      const next = new Set(prev)
      visible.forEach(o => (allOn ? next.delete(o.value) : next.add(o.value)))
      return next
    })
  }

  const chosen = visible.filter(o => selected.has(o.value)).map(o => o.value)

  function apply(e) {
    e.preventDefault()
    if (!options || chosen.length === 0) return
    if (chosen.length === options.length) return onApply(null)
    // Send whichever list is shorter; "everything except" is only safe on a full list
    if (!truncated && chosen.length > options.length / 2) {
      const keep = new Set(chosen)
      return onApply({ nin: options.map(o => o.value).filter(v => !keep.has(v)) })
    }
    onApply({ in: chosen })
  }

  return (
    <form className="filter-menu__form" onSubmit={apply}>
      <div className="filter-menu__body">
        <div className="filter-menu__search">
          <MagnifyingGlassIcon size={15} aria-hidden="true" />
          <input
            type="search"
            className="input"
            value={search}
            onChange={e => onSearch(e.target.value)}
            placeholder={t('Search {label}', { label: field.label })}
            aria-label={t('Search {label} values', { label: field.label })}
          />
        </div>
        {!options ? (
          <p className="filter-menu__note"><Spinner size={14} /> {t('Loading values…')}</p>
        ) : error ? (
          <p className="filter-menu__note filter-menu__note--error">{t('Could not load the values. Try again.')}</p>
        ) : visible.length === 0 ? (
          <p className="filter-menu__note">{t(options.length ? 'No values match your search.' : 'No values.')}</p>
        ) : (
          <div className="filter-menu__list" role="group" aria-label={t('{label} values', { label: field.label })}>
            <label className="filter-menu__option filter-menu__option--all">
              <input
                type="checkbox"
                checked={allOn}
                ref={el => { if (el) el.indeterminate = visibleOn > 0 && !allOn }}
                onChange={toggleAll}
              />
              <span>{t(term ? '(Select all search results)' : '(Select all)')}</span>
            </label>
            {visible.map(o => (
              <label key={o.value ?? '\u0000blank'} className={`filter-menu__option${o.value == null ? ' is-blank' : ''}`}>
                <input type="checkbox" checked={selected.has(o.value)} onChange={() => toggle(o.value)} />
                <span className="filter-menu__value" title={withOriginal(o.value) ? `${labelOf(o.value)} (${o.value})` : labelOf(o.value)}>
                  {labelOf(o.value)}
                  {withOriginal(o.value) && <span className="filter-menu__orig">{o.value}</span>}
                </span>
                <span className="filter-menu__count">{i18n.num(o.count)}</span>
              </label>
            ))}
          </div>
        )}
        {truncated && <p className="filter-menu__note">{t('Showing the first {n} values. Search to find others.', { n: i18n.num(options.length) })}</p>}
      </div>
      <MenuFooter canClear={!!value} canApply={!!options && chosen.length > 0} onClear={() => onApply(null)} onCancel={onCancel} />
    </form>
  )
}

const RANGE_WORDS = {
  number: { hint: 'Leave a box empty for no limit.' },
  count:  { hint: 'Number of lines on the order. Leave a box empty for no limit.' },
  date:   { hint: 'Leave a date empty for no limit.' },
}

// From / To boxes for numbers, dates and line counts (both ends inclusive)
function RangeFilter({ field, value, onApply, onCancel }) {
  const { t } = useI18n()
  const isDate = field.type === 'date'
  const [min, setMin] = useState(value?.min ?? '')
  const [max, setMax] = useState(value?.max ?? '')
  const ids = useId()

  const read = v => (v === '' ? undefined : isDate ? v : Number(v))
  const lo = read(min)
  const hi = read(max)
  const badNumber = !isDate && [lo, hi].some(v => v !== undefined && !Number.isFinite(v))
  const reversed = !badNumber && lo !== undefined && hi !== undefined && lo > hi
  const invalid = badNumber || reversed

  function apply(e) {
    e.preventDefault()
    if (invalid) return
    if (lo === undefined && hi === undefined) return onApply(null)
    onApply({ ...(lo !== undefined && { min: lo }), ...(hi !== undefined && { max: hi }) })
  }

  const inputProps = isDate
    ? { type: 'date' }
    : { type: 'number', step: 'any', inputMode: 'decimal', className: 'input input--num' }

  return (
    <form className="filter-menu__form" onSubmit={apply}>
      <div className="filter-menu__body">
        <div className="filter-menu__range">
          <label htmlFor={`${ids}-min`}>{t('From')}</label>
          <input id={`${ids}-min`} className="input" {...inputProps} value={min} onChange={e => setMin(e.target.value)} />
          <label htmlFor={`${ids}-max`}>{t('To')}</label>
          <input id={`${ids}-max`} className="input" {...inputProps} value={max} onChange={e => setMax(e.target.value)} />
        </div>
        {invalid
          ? <p className="filter-menu__note filter-menu__note--error">{t(reversed ? '"From" must not be after "To".' : 'Enter numbers only.')}</p>
          : <p className="filter-menu__note">{t(RANGE_WORDS[field.type]?.hint ?? '')}</p>}
      </div>
      <MenuFooter canClear={!!value} canApply={!invalid} onClear={() => onApply(null)} onCancel={onCancel} />
    </form>
  )
}

function MenuFooter({ canClear, canApply, onClear, onCancel }) {
  const { t } = useI18n()
  return (
    <div className="filter-menu__footer">
      {canClear && <button type="button" className="btn btn--ghost btn--xs filter-menu__clear" onClick={onClear}>{t('Clear filter')}</button>}
      <button type="button" className="btn btn--ghost btn--xs" onClick={onCancel}>{t('Cancel')}</button>
      <button type="submit" className="btn btn--primary btn--xs" disabled={!canApply}>{t('Apply')}</button>
    </div>
  )
}

// One filter as a chip: opens its menu; when active it shows the filter and an X to remove it
function FilterChip({ label, summary, open, onOpen, onRemove }) {
  const { t } = useI18n()
  return (
    <span className={`filter-chip${summary ? ' is-active' : ''}`}>
      <button
        type="button"
        className="filter-chip__main"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={summary ? `${label}: ${summary}` : t('Filter {label}', { label })}
        onClick={e => onOpen(e.currentTarget)}
      >
        <FunnelSimpleIcon size={13} weight={summary ? 'fill' : 'bold'} aria-hidden="true" />
        <span className="filter-chip__text">
          {label}{summary && <>: <strong>{summary}</strong></>}
        </span>
        {!summary && <CaretDownIcon size={12} aria-hidden="true" />}
      </button>
      {summary && (
        <button type="button" className="filter-chip__remove" aria-label={t('Remove {label} filter', { label })} onClick={onRemove}>
          <XIcon size={12} />
        </button>
      )}
    </span>
  )
}

// Filters that have no column header on screen (order-line fields, and columns moved
// into the row details on narrow screens) in labelled groups, then the active filters
// of the visible columns, then Clear all.
// groups = [{ label, items: [{ key, label, summary }] }], applied = [{ key, label, summary }]
export function FilterBar({ groups, applied, openKey, onOpen, onRemove, onClearAll }) {
  const { t } = useI18n()
  const shownGroups = groups.filter(g => g.items.length)
  const anyActive = applied.length > 0 || shownGroups.some(g => g.items.some(i => i.summary))
  if (!shownGroups.length && !applied.length) return null

  const chip = item => (
    <FilterChip
      key={item.key}
      label={item.label}
      summary={item.summary}
      open={openKey === item.key}
      onOpen={el => onOpen(item.key, el)}
      onRemove={() => onRemove(item.key)}
    />
  )

  return (
    <div className="filter-bar" role="group" aria-label={t('Filters')}>
      {shownGroups.map(g => (
        <div key={g.label} className="filter-bar__group">
          <span className="filter-bar__label">{g.label}</span>
          {g.items.map(chip)}
        </div>
      ))}
      {applied.length > 0 && (
        <div className="filter-bar__group">
          {shownGroups.length > 0 && <span className="filter-bar__label">{t('Columns')}</span>}
          {applied.map(chip)}
        </div>
      )}
      {anyActive && (
        <button type="button" className="btn btn--ghost btn--xs filter-bar__clear" onClick={onClearAll}>
          <XIcon size={12} />
          {t('Clear all filters')}
        </button>
      )}
    </div>
  )
}

// `ctx` is passed through to column.render(row, ctx), e.g. { q } for search highlighting
export function DataCell({ column, row, ctx }) {
  const title = column.title?.(row, ctx)
  return (
    <td className={cellClass(column, row) || undefined} title={title || undefined}>
      {column.render(row, ctx)}
    </td>
  )
}

// Label/value grid used in expanded rows: fields = [{ key, label, value }]
export function DetailFields({ fields }) {
  if (!fields.length) return null
  return (
    <dl className="detail__fields">
      {fields.map(f => (
        <div key={f.key} className="detail__field">
          <dt>{f.label}</dt>
          <dd>{f.value}</dd>
        </div>
      ))}
    </dl>
  )
}

// Order line items: a table when every column fits in `width`, stacked cards otherwise
export function LineItems({ rows, columns, width, titleKey, amountKey, ctx }) {
  if (width >= totalWidth(columns)) {
    return (
      <div className="sub-table-wrap">
        <table className="sub-table">
          <ColGroup columns={columns} />
          <thead>
            <tr>
              {columns.map(c => <th key={c.key} className={c.align === 'right' ? 'num' : undefined}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>{columns.map(c => <DataCell key={c.key} column={c} row={r} ctx={ctx} />)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
  const title = columns.find(c => c.key === titleKey)
  const amount = columns.find(c => c.key === amountKey)
  const rest = columns.filter(c => c !== title && c !== amount)
  return (
    <ul className="line-cards">
      {rows.map((r, i) => (
        <li key={i} className="line-card">
          <div className="line-card__head">
            <span className="line-card__title">{title.render(r, ctx)}</span>
            <span className="line-card__amount">{amount.render(r, ctx)}</span>
          </div>
          <dl className="line-card__fields">
            {rest.map(c => (
              <div key={c.key}>
                <dt>{c.label}</dt>
                <dd className={c.cellClass?.(r) || undefined}>{c.render(r, ctx)}</dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  )
}

export function ExpandButton({ open, onToggle, label }) {
  const { t } = useI18n()
  return (
    <button
      type="button"
      className="expand-btn"
      aria-expanded={open}
      aria-label={t(open ? 'Hide {what}' : 'Show {what}', { what: label })}
      onClick={e => { e.stopPropagation(); onToggle() }}
    >
      <CaretRightIcon size={14} weight="bold" />
    </button>
  )
}

export function Pager({ page, pages, total, onChange }) {
  const { t, num, count } = useI18n()
  if (!total) return null
  return (
    <footer className="pager">
      <span>{count(total, 'record')}</span>
      {pages > 1 && (
        <div className="pager__controls">
          <button type="button" className="icon-btn icon-btn--bordered" aria-label={t('First page')} disabled={page <= 1} onClick={() => onChange(1)}>
            <CaretDoubleLeftIcon size={14} />
          </button>
          <button type="button" className="icon-btn icon-btn--bordered" aria-label={t('Previous page')} disabled={page <= 1} onClick={() => onChange(page - 1)}>
            <CaretLeftIcon size={14} />
          </button>
          <span className="pager__page">{t('Page {page} of {pages}', { page: num(page), pages: num(pages) })}</span>
          <button type="button" className="icon-btn icon-btn--bordered" aria-label={t('Next page')} disabled={page >= pages} onClick={() => onChange(page + 1)}>
            <CaretRightIcon size={14} />
          </button>
          <button type="button" className="icon-btn icon-btn--bordered" aria-label={t('Last page')} disabled={page >= pages} onClick={() => onChange(pages)}>
            <CaretDoubleRightIcon size={14} />
          </button>
        </div>
      )}
    </footer>
  )
}

export function EmptyState({ icon: Icon, title, text }) {
  return (
    <div className="empty">
      {Icon && <div className="empty__icon"><Icon size={20} /></div>}
      <p className="empty__title">{title}</p>
      {text && <p className="empty__text">{text}</p>}
    </div>
  )
}

export function EmptyRow({ cols, ...props }) {
  return (
    <tr className="empty-row">
      <td colSpan={cols}><EmptyState {...props} /></td>
    </tr>
  )
}

export function SkeletonRows({ cols, rows = 8 }) {
  return Array.from({ length: rows }, (_, r) => (
    <tr key={r} className="skeleton-row" aria-hidden="true">
      {Array.from({ length: cols }, (_, c) => (
        <td key={c}>
          {c > 0 && <span className="skeleton" style={{ width: `${35 + ((r * 7 + c * 13) % 50)}%` }} />}
        </td>
      ))}
    </tr>
  ))
}

export function Field({ label, htmlFor, required, optional, hint, help, children }) {
  return (
    <div className="field">
      <label className="field__label" htmlFor={htmlFor}>
        {label}
        {hint && <span className="field__muted">({hint})</span>}
        {optional && <span className="field__muted">(optional)</span>}
        {required && <span className="field__required" aria-hidden="true">*</span>}
      </label>
      {children}
      {help && <p className="field__help">{help}</p>}
    </div>
  )
}

export function SelectInput({ id, value, onChange, children }) {
  return (
    <div className="select-wrap">
      <select id={id} className="input select" value={value} onChange={onChange} aria-required="true">
        {children}
      </select>
      <CaretDownIcon className="select-wrap__icon" size={14} />
    </div>
  )
}

// Dialog shell. Pass onClose={undefined} to lock it open (e.g. while a request is in flight).
export function Modal({ title, onClose, footer, children }) {
  const titleId = useId()

  useEffect(() => {
    if (!onClose) return
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose?.() }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="modal__header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-btn icon-btn--sm" aria-label="Close" onClick={onClose} disabled={!onClose}>
            <XIcon size={16} />
          </button>
        </header>
        <div className="modal__body">{children}</div>
        {footer && <footer className="modal__footer">{footer}</footer>}
      </div>
    </div>
  )
}
