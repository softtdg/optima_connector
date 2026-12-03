// Shared UI building blocks for the dashboard. Presentation only: no data fetching here.
import { useEffect, useId, useRef } from 'react'
import { cellClass, totalWidth } from './layout'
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
  MagnifyingGlassIcon,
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
  const { label, tone } = SYNC_STATUS[status] || { label: status, tone: 'neutral' }
  return (
    <span className={`badge badge--${tone}`}>
      {status === 'syncing' ? <Spinner size={12} /> : <span className="badge__dot" />}
      {label}
    </span>
  )
}

export function Callout({ tone = 'info', icon: Icon, title, children, action, footer, onDismiss }) {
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
          <button type="button" className="icon-btn icon-btn--sm" aria-label="Dismiss" onClick={onDismiss}>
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
      {loading && <div className="loading-bar" role="progressbar" aria-label="Loading" />}
    </header>
  )
}

function isTypingTarget(el) {
  return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
}

// Search input with a "/" shortcut to focus it and Escape to clear it
export function SearchField({ value, onChange, placeholder, title, label = 'Search' }) {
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
        aria-label={title || placeholder || label}
      />
      {value ? (
        <button
          type="button"
          className="icon-btn search__clear"
          aria-label="Clear search"
          onClick={() => { onChange(''); inputRef.current?.focus() }}
        >
          <XIcon size={16} />
        </button>
      ) : (
        <span className="search__hint" aria-hidden="true">Press <kbd>/</kbd> to search</span>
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
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function RefreshButton({ onClick }) {
  return (
    <button type="button" className="icon-btn icon-btn--bordered" aria-label="Refresh" title="Refresh" onClick={onClick}>
      <ArrowsClockwiseIcon size={16} />
    </button>
  )
}

// Sortable column header. `sort` = { field, dir, onSort } from usePagedData.
export function SortTh({ field, sort, align, className = '', children }) {
  const active = field === sort.field
  const Icon = active ? (sort.dir === 'asc' ? CaretUpIcon : CaretDownIcon) : CaretUpDownIcon
  return (
    <th
      className={`${align === 'right' ? 'num ' : ''}${className}`.trim() || undefined}
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
    >
      <button type="button" className={`th-btn${active ? ' is-active' : ''}`} onClick={() => sort.onSort(field)}>
        <span>{children}</span>
        <Icon className="th-btn__icon" size={12} weight="bold" />
      </button>
    </th>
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

export function ColumnHeader({ column, sort }) {
  if (!column.sort) return <th className={column.align === 'right' ? 'num' : undefined}>{column.label}</th>
  return <SortTh field={column.sort} sort={sort} align={column.align}>{column.label}</SortTh>
}

// `ctx` is passed through to column.render(row, ctx), e.g. { q } for search highlighting
export function DataCell({ column, row, ctx }) {
  const title = column.title?.(row)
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
  return (
    <button
      type="button"
      className="expand-btn"
      aria-expanded={open}
      aria-label={`${open ? 'Hide' : 'Show'} ${label}`}
      onClick={e => { e.stopPropagation(); onToggle() }}
    >
      <CaretRightIcon size={14} weight="bold" />
    </button>
  )
}

export function Pager({ page, pages, total, onChange }) {
  if (!total) return null
  return (
    <footer className="pager">
      <span>{total.toLocaleString()} {total === 1 ? 'record' : 'records'}</span>
      {pages > 1 && (
        <div className="pager__controls">
          <button type="button" className="icon-btn icon-btn--bordered" aria-label="First page" disabled={page <= 1} onClick={() => onChange(1)}>
            <CaretDoubleLeftIcon size={14} />
          </button>
          <button type="button" className="icon-btn icon-btn--bordered" aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)}>
            <CaretLeftIcon size={14} />
          </button>
          <span className="pager__page">Page {page.toLocaleString()} of {pages.toLocaleString()}</span>
          <button type="button" className="icon-btn icon-btn--bordered" aria-label="Next page" disabled={page >= pages} onClick={() => onChange(page + 1)}>
            <CaretRightIcon size={14} />
          </button>
          <button type="button" className="icon-btn icon-btn--bordered" aria-label="Last page" disabled={page >= pages} onClick={() => onChange(pages)}>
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
