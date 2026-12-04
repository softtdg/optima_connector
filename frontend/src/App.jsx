import { Fragment, useState, useEffect, useCallback, useRef } from 'react'
import {
  IconContext,
  ArrowsClockwiseIcon,
  ArrowsInLineVerticalIcon,
  ArrowsOutLineVerticalIcon,
  DownloadSimpleIcon,
  ListIcon,
  MapPinIcon,
  MoonIcon,
  PackageIcon,
  ReceiptIcon,
  SunIcon,
  TruckIcon,
  WarningCircleIcon,
  XIcon,
} from '@phosphor-icons/react'
import './App.css'
import logo from './assets/logo.svg'
import {
  Callout,
  ColGroup,
  ColumnHeader,
  DataCell,
  DetailFields,
  EmptyRow,
  ExpandButton,
  FilterBar,
  FilterMenu,
  LineItems,
  Nil,
  Notices,
  PageHeader,
  Pager,
  RefreshButton,
  SearchField,
  Segmented,
  SkeletonRows,
  StatusBadge,
} from './ui'
import { COMPACT_TABLE, fallbackWidth, fitColumns, useElementWidth } from './layout'
import { filterSummary, hasFilters, passesText } from './filters'

const API = '/api'

// ── Formatting helpers ────────────────────────────────────────────────────────
// Amounts are shown in their own currency. Optima exports ISO codes (PLN, EUR, USD, CAD);
// en-GB keeps every symbol unambiguous: €22,322.16, PLN 22,322.16, US$…, CA$…
// An amount with no currency is shown as a plain number rather than guessing one.
const PLAIN_NUMBER = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const moneyFormats = new Map()

function moneyFormat(currency) {
  const code = String(currency ?? '').trim()
  if (!moneyFormats.has(code)) {
    let fmt = PLAIN_NUMBER
    if (code) {
      try {
        fmt = new Intl.NumberFormat('en-GB', { style: 'currency', currency: code })
      } catch {
        // Not an ISO code: keep the label the export gave
        fmt = { format: n => `${PLAIN_NUMBER.format(n)} ${code}` }
      }
    }
    moneyFormats.set(code, fmt)
  }
  return moneyFormats.get(code)
}

// Plain text, for title tooltips on cells too narrow for a large amount
function moneyText(n, currency) {
  if (n == null || Number.isNaN(n)) return undefined
  return moneyFormat(currency).format(n)
}

function money(n, currency) {
  return moneyText(n, currency) ?? <Nil />
}

function timeAgo(value) {
  const t = new Date(value).getTime()
  if (!Number.isFinite(t)) return ''
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

function plural(n, one, many) {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`
}

const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Wraps each occurrence of the active search term in <mark>. The backend also searches
// nested line items, where the reason a row matched is otherwise invisible, so this is
// applied to every field that is actually searchable, top-level and line-level alike.
function Highlight({ text, q }) {
  const str = text == null ? '' : String(text)
  const term = (q || '').trim()
  if (!term || !str) return str
  const parts = str.split(new RegExp('(' + escapeRegex(term) + ')', 'ig'))
  return parts.map((part, i) =>
    part.toLowerCase() === term.toLowerCase()
      ? <mark key={i} className="hl">{part}</mark>
      : part
  )
}

// Searchable field: highlighted text, or the empty-cell marker
const hl = (value, ctx) => (value === '' || value == null ? <Nil /> : <Highlight text={value} q={ctx?.q} />)
const orEmpty = v => (v === '' || v == null ? <Nil /> : v)

// ── Data hook ─────────────────────────────────────────────────────────────────
// One paged, searchable, sortable list. `version` is anything that changes when the
// data behind the list changes (the last import time): a new value refetches the page.
const EMPTY_PAGE = { key: null, data: [], meta: { total: 0, page: 1, pages: 1, limit: 50 } }

// `filters` holds the Excel-style column filters, keyed by column (shapes in filters.js).
// They live only as long as the page is open: nothing is remembered between visits.
function usePagedData(endpoint, { initialFilters = {}, version = null } = {}) {
  const [search,     setSearch]     = useState('')   // what is typed in the search box
  const [query,      setQuery]      = useState('')   // the search the rows on screen are for
  const [page,       setPage]       = useState(1)
  const [sortField,  setSortField]  = useState('')
  const [sortDir,    setSortDir]    = useState('asc')
  const [extra,      setExtra]      = useState(initialFilters)
  const [filters,    setFilters]    = useState({})
  const [refreshKey, setRefreshKey] = useState(0)
  const [result,     setResult]     = useState(EMPTY_PAGE)

  // Everything that decides which rows match, without paging (also used by the CSV export)
  const listParams = new URLSearchParams()
  if (query) listParams.set('q', query)
  if (sortField) { listParams.set('sort', sortField); listParams.set('dir', sortDir) }
  Object.entries(extra).forEach(([k, v]) => { if (v) listParams.set(k, v) })
  if (hasFilters(filters)) listParams.set('filters', JSON.stringify(filters))
  const listQuery = listParams.toString()
  const url = `${API}/${endpoint}?page=${page}&limit=50${listQuery ? `&${listQuery}` : ''}`
  // The same URL is fetched again after Refresh or a new import
  const key = `${url}#${refreshKey}#${version ?? ''}`
  const loading = result.key !== key

  useEffect(() => {
    // Aborting the previous request means a slow, outdated response can never
    // overwrite the rows for what is being asked for now
    const ctrl = new AbortController()
    fetch(url, { signal: ctrl.signal })
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(json => setResult({
        key,
        data: json.data || [],
        meta: { total: json.total ?? 0, page: json.page ?? 1, pages: json.pages ?? 1, limit: json.limit ?? 50 },
      }))
      // A failed request keeps the rows already shown; the backend notice says why
      .catch(err => { if (err.name !== 'AbortError') setResult(prev => ({ ...prev, key })) })
    return () => ctrl.abort()
  }, [url, key])

  // Search as you type, but only send the request once typing pauses
  useEffect(() => {
    const id = setTimeout(() => setQuery(search), 350)
    return () => clearTimeout(id)
  }, [search])

  function onSearch(q) {
    setSearch(q)
    setPage(1)
  }

  function onPage(p) { setPage(p) }

  function onSort(field) {
    if (field === sortField) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortField(field); setSortDir('asc') }
    setPage(1)
  }

  function setSort(field, dir) {
    setSortField(field)
    setSortDir(dir)
    setPage(1)
  }

  function setFilter(key, value) {
    setExtra(prev => ({ ...prev, [key]: value }))
    setPage(1)
  }

  // One column filter; null removes it
  function setColumnFilter(key, filter) {
    setFilters(prev => {
      const next = { ...prev }
      if (filter) next[key] = filter
      else delete next[key]
      return next
    })
    setPage(1)
  }

  function clearFilters() {
    setFilters({})
    setPage(1)
  }

  // A column's value list for its filter menu, under the current search, status and
  // every OTHER column filter (the column's own filter is left out, as in Excel)
  const loadValues = useCallback(column => {
    const params = new URLSearchParams({ column })
    if (query) params.set('q', query)
    Object.entries(extra).forEach(([k, v]) => { if (v) params.set(k, v) })
    const others = { ...filters }
    delete others[column]
    if (hasFilters(others)) params.set('filters', JSON.stringify(others))
    return fetch(`${API}/${endpoint}/values?${params}`)
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
  }, [endpoint, query, extra, filters])

  const reload = useCallback(() => setRefreshKey(k => k + 1), [])

  return {
    data: result.data, meta: result.meta, search, query, loading, listQuery,
    onSearch, onPage, reload, sortField, sortDir, onSort, setSort, extra, setFilter,
    filters, setColumnFilter, clearFilters, loadValues,
  }
}

// ── Filter menus ──────────────────────────────────────────────────────────────
// Which filter menu is open on a page, and what it is anchored to. Opening the one
// that is already open closes it, so the funnel toggles like Excel's dropdown.
function useFilterMenu() {
  const [menu, setMenu] = useState(null)   // { field, anchor }
  const close = useCallback(() => setMenu(null), [])
  const open = useCallback((field, anchor) => {
    setMenu(current => (current?.field.key === field.key ? null : { field, anchor }))
  }, [])
  return { menu, open, close }
}

const filterField = c => ({ key: c.key, label: c.label, type: c.filter, sort: c.sort })

// Everything a table needs for filtering: header buttons, the filter bar, the menu.
// `lineFields` are order-line filters, which have no header of their own.
function TableFilters({ hook, menu, visible, hidden, lineFields = [] }) {
  const fields = [...visible, ...hidden].filter(c => c.filter).map(filterField).concat(lineFields)
  const byKey = Object.fromEntries(fields.map(f => [f.key, f]))
  const item = f => ({ key: f.key, label: f.label, summary: filterSummary(f.type, hook.filters[f.key]) })

  const groups = [
    { label: 'Order lines', items: lineFields.map(item) },
    { label: 'More columns', items: hidden.filter(c => c.filter).map(c => item(filterField(c))) },
  ]
  const applied = visible.filter(c => c.filter && hook.filters[c.key]).map(c => item(filterField(c)))
  const open = menu.menu

  return (
    <>
      <FilterBar
        groups={groups}
        applied={applied}
        openKey={open?.field.key}
        onOpen={(key, el) => menu.open(byKey[key], el)}
        onRemove={key => hook.setColumnFilter(key, null)}
        onClearAll={hook.clearFilters}
      />
      {open && (
        <FilterMenu
          key={open.field.key}
          anchor={open.anchor}
          field={open.field}
          value={hook.filters[open.field.key]}
          sortDir={open.field.sort && hook.sortField === open.field.sort ? hook.sortDir : null}
          loadValues={hook.loadValues}
          onApply={filter => { hook.setColumnFilter(open.field.key, filter); menu.close() }}
          onSort={dir => { hook.setSort(open.field.sort, dir); menu.close() }}
          onClose={menu.close}
        />
      )}
    </>
  )
}

// Header filter button props for one column (none for columns without a filter)
function headerFilter(column, hook, menu) {
  if (!column.filter) return undefined
  return {
    active: !!hook.filters[column.key],
    open: menu.menu?.field.key === column.key,
    onOpen: el => menu.open(filterField(column), el),
  }
}

// ── Table columns ─────────────────────────────────────────────────────────────
// Display order is array order. `rank` decides what stays visible on narrow screens
// (1 = always shown); columns that do not fit move into the row's detail panel.
// render(row, ctx) receives ctx = { q } so searchable fields can highlight matches.
// `filter` is the column's filter type ('text' | 'number' | 'date' | 'count'); the
// backend has a matching entry for every key (db.js *_FILTER_FIELDS).
const EXPAND_W = 40

function QtyPill({ item }) {
  const low = item.reorderPoint > 0 && item.qtyOnHand <= item.reorderPoint
  const cls = item.qtyOnHand === 0 ? ' qty--zero' : low ? ' qty--low' : ''
  return (
    <span className={`qty${cls}`} title={item.qtyOnHand === 0 ? 'Out of stock' : low ? 'At or below reorder point' : undefined}>
      {item.qtyOnHand}
    </span>
  )
}

function OrderStatus({ status }) {
  if (!status) return <Nil />
  return <span className={`badge badge--${status === 'closed' ? 'neutral' : 'success'} badge--cap`}>{status}</span>
}

const INVENTORY_COLUMNS = [
  { key: 'name',         label: 'Item Name',   sort: 'name',         filter: 'text',   rank: 1,  flex: true, min: 150, className: 'cell-strong cell-wrap', render: (i, ctx) => hl(i.name, ctx) },
  { key: 'category',     label: 'Category',    sort: 'category',     filter: 'text',   rank: 10, width: 116, render: i => orEmpty(i.category), title: i => i.category },
  { key: 'description',  label: 'Description', sort: 'description',  filter: 'text',   rank: 9,  flex: true, min: 130, render: (i, ctx) => hl(i.description, ctx), title: i => i.description },
  { key: 'partNo',       label: 'Part #',      sort: 'partNo',       filter: 'text',   rank: 3,  width: 100, className: 'mono', render: (i, ctx) => hl(i.partNo, ctx), title: i => i.partNo },
  // The exports carry no currency for sales prices, so none is shown
  { key: 'salesPrice',   label: 'Sales Price', sort: 'salesPrice',   filter: 'number', rank: 8,  width: 120, align: 'right', render: i => money(i.salesPrice) },
  { key: 'cost',         label: 'Cost',        sort: 'cost',         filter: 'number', rank: 7,  width: 112, align: 'right', render: i => money(i.cost, i.costCurrency), title: i => moneyText(i.cost, i.costCurrency) },
  { key: 'qtyOnHand',    label: 'Qty On Hand', sort: 'qtyOnHand',    filter: 'number', rank: 2,  width: 132, align: 'right', render: i => <QtyPill item={i} /> },
  // The unit the item is stocked in; orders can use other units (see the order lines)
  { key: 'uom',          label: 'U/M',         sort: 'uom',          filter: 'text',   rank: 2.5, width: 84, render: i => orEmpty(i.uom), title: i => i.uom },
  { key: 'qtyOnSO',      label: 'On SO',       sort: 'qtyOnSO',      filter: 'number', rank: 4,  width: 92,  align: 'right', render: i => i.qtyOnSO },
  { key: 'qtyOnOrder',   label: 'On PO',       sort: 'qtyOnOrder',   filter: 'number', rank: 5,  width: 92,  align: 'right', render: i => i.qtyOnOrder },
  { key: 'reorderPoint', label: 'Reorder Pt',  sort: 'reorderPoint', filter: 'number', rank: 6,  width: 124, align: 'right', render: i => i.reorderPoint || <Nil /> },
]

const orderNumber = o => o.SOP || o.number

// Status has no column filter: the Open / Closed / All switch above the table is that filter
const SALES_COLUMNS = [
  { key: 'number',     label: 'Order #',   sort: 'number',           filter: 'text',   rank: 1,  width: 104, className: 'cell-strong mono', render: (o, ctx) => hl(orderNumber(o), ctx), title: orderNumber },
  { key: 'status',     label: 'Status',    sort: 'status',                             rank: 4,  width: 84,  render: o => <OrderStatus status={o.status} /> },
  { key: 'customer',   label: 'Customer',  sort: 'tdgProject',       filter: 'text',   rank: 2,  flex: true, min: 144, className: 'cell-strong', render: (o, ctx) => hl(o.tdgProject, ctx), title: o => o.tdgProject },
  { key: 'date',       label: 'Date',      sort: 'date',             filter: 'date',   rank: 8,  width: 104, render: o => orEmpty(o.date) },
  { key: 'shipDate',   label: 'Ship Date', sort: 'shipDate',         filter: 'date',   rank: 7,  width: 116, render: o => orEmpty(o.ODD) },
  { key: 'dueDate',    label: 'Due Date',  sort: 'dueDate',          filter: 'date',   rank: 6,  width: 116, render: o => orEmpty(o.dueDate) },
  { key: 'currency',   label: 'Currency',  sort: 'currency',         filter: 'text',   rank: 12, width: 112, render: o => orEmpty(o.currency) },
  { key: 'poNumber',   label: 'P.O.#',     sort: 'poNumber',         filter: 'text',   rank: 9,  width: 96,  render: o => orEmpty(o.po), title: o => o.po },
  { key: 'via',        label: 'Via',       sort: 'shipMethod',       filter: 'text',   rank: 11, width: 100, render: o => orEmpty(o.via), title: o => o.via },
  { key: 'fob',        label: 'FOB',       sort: 'fob',              filter: 'text',   rank: 13, width: 84,  render: o => orEmpty(o.fob), title: o => o.fob },
  { key: 'printed',    label: 'Printed',   sort: 'printed',          filter: 'text',   rank: 14, width: 104, render: o => orEmpty(o.printed) },
  { key: 'lines',      label: 'Lines',                               filter: 'count',  rank: 10, width: 80,  align: 'right', render: o => o.lines?.length ?? 0 },
  { key: 'total',      label: 'Total',     sort: 'total',            filter: 'number', rank: 3,  width: 128, align: 'right', className: 'cell-strong', render: o => money(o.total, o.currency), title: o => moneyText(o.total, o.currency) },
  { key: 'balance',    label: 'Balance',   sort: 'balanceRemaining', filter: 'number', rank: 5,  width: 128, align: 'right', className: 'cell-strong', render: o => money(o.openBalance ?? o.total, o.currency), title: o => moneyText(o.openBalance ?? o.total, o.currency) },
]

// Also used for TDG purchase orders: same document shape, same columns
const PURCHASE_COLUMNS = [
  { key: 'number',   label: 'Order #',  sort: 'number',      filter: 'text',   rank: 1,  width: 104, className: 'cell-strong mono', render: (o, ctx) => hl(orderNumber(o), ctx), title: orderNumber },
  { key: 'status',   label: 'Status',   sort: 'status',                        rank: 4,  width: 84,  render: o => <OrderStatus status={o.status} /> },
  { key: 'vendor',   label: 'Vendor',   sort: 'vendor',      filter: 'text',   rank: 2,  flex: true, min: 144, className: 'cell-strong', render: (o, ctx) => hl(o.vendor, ctx), title: o => o.vendor },
  { key: 'date',     label: 'Date',     sort: 'date',        filter: 'date',   rank: 6,  width: 104, render: o => orEmpty(o.date) },
  { key: 'dueDate',  label: 'Expected', sort: 'dueDate',     filter: 'date',   rank: 5,  width: 116, render: o => orEmpty(o.dueDate) },
  { key: 'currency', label: 'Currency', sort: 'currency',    filter: 'text',   rank: 10, width: 112, render: o => orEmpty(o.currency) },
  { key: 'terms',    label: 'Terms',    sort: 'terms',       filter: 'text',   rank: 8,  width: 96,  render: o => orEmpty(o.terms), title: o => o.terms },
  { key: 'shipTo',   label: 'Ship To',  sort: 'shipToAddr2', filter: 'text',   rank: 9,  width: 140, render: o => orEmpty(o.shipToAddr2), title: o => o.shipToAddr2 },
  { key: 'lines',    label: 'Lines',                         filter: 'count',  rank: 7,  width: 80,  align: 'right', render: o => o.lines?.length ?? 0 },
  { key: 'total',    label: 'Total',    sort: 'total',       filter: 'number', rank: 3,  width: 128, align: 'right', className: 'cell-strong', render: o => money(o.total, o.currency), title: o => moneyText(o.total, o.currency) },
]

// Filters on order lines: an order is shown when one of its lines matches all of them,
// and its expanded detail then lists only those matching lines. `prop` is the line field.
const SALES_LINE_FILTERS = [
  { key: 'line.sku',      label: 'SKU',       type: 'text', prop: 'tdgItemNo' },
  { key: 'line.item',     label: 'Item',      type: 'text', prop: 'item' },
  { key: 'line.uom',      label: 'U/M',       type: 'text', prop: 'unitOfMeasure' },
  { key: 'line.prgmCont', label: 'PRGM/CONT', type: 'text', prop: 'prgmCont' },
]
const PURCHASE_LINE_FILTERS = [
  { key: 'line.mfgrPartNo', label: 'MFGR PN#', type: 'text', prop: 'mfgrPartNo' },
  { key: 'line.item',       label: 'Item',     type: 'text', prop: 'item' },
  { key: 'line.uom',        label: 'U/M',      type: 'text', prop: 'unitOfMeasure' },
]

const backorderedClass = l => (l.backordered > 0 ? 'text-alert' : '')

// Line rows carry their order's currency (added where the lines are rendered)
const lineMoney = key => ({
  render: l => money(l[key], l.currency),
  title: l => moneyText(l[key], l.currency),
})

const SALES_LINE_COLUMNS = [
  { key: 'tdgItemNo',   label: 'SKU', width: 112, className: 'mono cell-strong', render: (l, ctx) => hl(l.tdgItemNo, ctx), title: l => l.tdgItemNo },
  { key: 'item',        label: 'Item',         flex: true, min: 120, className: 'cell-strong', render: (l, ctx) => hl(l.item, ctx), title: l => l.item },
  { key: 'description', label: 'Description',  flex: true, min: 140, render: l => orEmpty(l.description), title: l => l.description },
  { key: 'prgmCont',    label: 'PRGM/CONT',    width: 104, render: l => orEmpty(l.prgmCont), title: l => l.prgmCont },
  { key: 'ploc',        label: 'PLOC',         width: 60,  render: l => orEmpty(l.ploc) },
  { key: 'um',          label: 'U/M',          width: 64,  render: l => orEmpty(l.unitOfMeasure) },
  { key: 'qty',         label: 'Qty',          width: 56,  align: 'right', render: l => l.qty },
  { key: 'invoiced',    label: 'Invoiced',     width: 76,  align: 'right', render: l => l.invoiced ?? 0 },
  { key: 'backordered', label: 'Backordered',  width: 100, align: 'right', cellClass: backorderedClass, render: l => l.backordered ?? 0 },
  { key: 'rate',        label: 'Rate',         width: 112, align: 'right', ...lineMoney('rate') },
  { key: 'amount',      label: 'Amount',       width: 128, align: 'right', className: 'cell-strong', ...lineMoney('amount') },
]

const PURCHASE_LINE_COLUMNS = [
  { key: 'mfgrPartNo',  label: 'MFGR PN#',    width: 112, className: 'mono', render: (l, ctx) => hl(l.mfgrPartNo, ctx), title: l => l.mfgrPartNo },
  { key: 'item',        label: 'Item',        flex: true, min: 120, className: 'cell-strong', render: (l, ctx) => hl(l.item, ctx), title: l => l.item },
  { key: 'description', label: 'Description', flex: true, min: 140, render: l => orEmpty(l.description), title: l => l.description },
  { key: 'um',          label: 'U/M',         width: 64,  render: l => orEmpty(l.unitOfMeasure) },
  { key: 'qty',         label: 'Qty',         width: 56,  align: 'right', render: l => l.qty },
  { key: 'received',    label: 'Received',    width: 80,  align: 'right', render: l => l.received ?? 0 },
  { key: 'backordered', label: 'Backordered', width: 100, align: 'right', cellClass: backorderedClass, render: l => l.backordered ?? 0 },
  { key: 'rate',        label: 'Rate',        width: 112, align: 'right', ...lineMoney('rate') },
  { key: 'amount',      label: 'Amount',      width: 128, align: 'right', className: 'cell-strong', ...lineMoney('amount') },
]

// Hidden columns rendered as label/value pairs for the detail panel
const hiddenFields = (columns, row, ctx) => columns.map(c => ({ key: c.key, label: c.label, value: c.render(row, ctx) }))

function ExpandAllButton({ allExpanded, onClick }) {
  return (
    <button type="button" className="btn btn--ghost" onClick={onClick}>
      {allExpanded ? <ArrowsInLineVerticalIcon /> : <ArrowsOutLineVerticalIcon />}
      {allExpanded ? 'Collapse all' : 'Expand all'}
    </button>
  )
}

// ── Inventory page ────────────────────────────────────────────────────────────
function InventoryPage({ totalCount, lastSync, notices, onRefresh }) {
  // Passing lastSync as the version reloads the table when an import completes
  const hook = usePagedData('inventory', { version: lastSync })
  const { data: items, meta, search, query, loading, onSearch, onPage, reload, sortField, sortDir, onSort } = hook
  const menu = useFilterMenu()
  const [expanded, setExpanded] = useState(new Set())
  const scrollRef = useRef(null)
  const tableWidth = useElementWidth(scrollRef) || fallbackWidth()
  const filtered = hasFilters(hook.filters)

  function toggle(id) {
    setExpanded(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  function goToPage(p) {
    onPage(p)
    scrollRef.current?.scrollTo({ top: 0 })
  }

  const sort = { field: sortField, dir: sortDir, onSort }
  const ctx = { q: query }
  const { visible, hidden } = fitColumns(INVENTORY_COLUMNS, tableWidth - EXPAND_W)
  const colCount = visible.length + 1

  // Expand/collapse acts on the rows currently rendered. The table is paginated,
  // so this is the page you are looking at, not all matching records.
  const expandableIds = items.filter(i => i.sites?.length > 0 || hidden.length > 0).map(i => i.id)
  const allExpanded   = expandableIds.length > 0 && expandableIds.every(id => expanded.has(id))

  function toggleAll() {
    setExpanded(allExpanded ? new Set() : new Set(expandableIds))
  }

  return (
    <div className="page">
      <PageHeader
        title="Inventory"
        meta={query || filtered ? plural(meta.total, 'match', 'matches') : plural(meta.total, 'item', 'items')}
        loading={loading}
        search={<>
          <SearchField
            value={search}
            onChange={onSearch}
            placeholder="Search by item name, description or part number"
          />
          <TableFilters hook={hook} menu={menu} visible={visible} hidden={hidden} />
        </>}
        actions={<>
          {expandableIds.length > 0 && <ExpandAllButton allExpanded={allExpanded} onClick={toggleAll} />}
          <a
            href={`${API}/inventory/export${hook.listQuery ? `?${hook.listQuery}` : ''}`}
            download
            className="btn btn--secondary"
            title={query || filtered ? 'Exports the rows that match your search and filters' : 'Exports every item'}
          >
            <DownloadSimpleIcon />
            Export CSV
          </a>
          <RefreshButton onClick={() => { reload(); onRefresh() }} />
        </>}
      />

      <Notices items={notices} />

      <div className="table-scroll" ref={scrollRef}>
        <table className="data-table">
          <ColGroup columns={visible} lead={EXPAND_W} />
          <thead>
            <tr>
              <th className="col-expand"><span className="sr-only">Details</span></th>
              {visible.map(c => <ColumnHeader key={c.key} column={c} sort={sort} filter={headerFilter(c, hook, menu)} />)}
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              loading ? <SkeletonRows cols={colCount} /> : (
                <EmptyRow
                  cols={colCount}
                  icon={PackageIcon}
                  title={totalCount === 0 ? 'No inventory yet' : filtered ? 'No items match these filters' : 'No items match your search'}
                  text={totalCount === 0
                    ? 'Import the Optima sheets to load inventory.'
                    : filtered ? 'Change or clear the filters above.' : 'Try a different item name, description or part number.'}
                />
              )
            ) : items.map(i => {
              const hasSites   = i.sites?.length > 0
              const expandable = hasSites || hidden.length > 0
              const isOpen     = expandable && expanded.has(i.id)
              return (
                <Fragment key={i.id}>
                  <tr
                    className={`row${expandable ? ' is-clickable' : ''}${isOpen ? ' is-open' : ''}`}
                    onClick={expandable ? () => toggle(i.id) : undefined}
                  >
                    <td className="col-expand">
                      {expandable && <ExpandButton open={isOpen} onToggle={() => toggle(i.id)} label={`details for ${i.name}`} />}
                    </td>
                    {visible.map(c => <DataCell key={c.key} column={c} row={i} ctx={ctx} />)}
                  </tr>
                  {isOpen && (
                    <tr className="detail-row">
                      <td colSpan={colCount}>
                        <div className="detail">
                          <DetailFields fields={hiddenFields(hidden, i, ctx)} />
                          {hasSites && (
                            <div className="detail__group">
                              <p className="detail__title"><MapPinIcon size={14} />Rack locations and qty on hand</p>
                              <ul className="site-list">
                                {i.sites.map((s, idx) => (
                                  <li key={idx} className="site-chip">
                                    <span>{s.siteName}</span>
                                    <span className="site-chip__qty">{s.qty}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      <Pager page={meta.page} pages={meta.pages} total={meta.total} onChange={goToPage} />
    </div>
  )
}

// ── Orders page (sales, purchase and TDG purchase orders share one instance so each keeps its filters) ──
const STATUS_OPTIONS = [
  { value: 'open',   label: 'Open' },
  { value: 'closed', label: 'Closed' },
  { value: 'all',    label: 'All' },
]

const ORDER_TITLES = { sales: 'Sales Orders', purchase: 'Purchase Orders' }

function OrdersPage({ subTab, notices, onRefresh, lastSync }) {
  const [expanded, setExpanded] = useState(new Set())
  const scrollRef = useRef(null)
  const tableWidth = useElementWidth(scrollRef) || fallbackWidth()

  // Passing lastSync as the version reloads both lists when an import completes
  const soHook = usePagedData('sales-orders', { initialFilters: { status: 'open' }, version: lastSync })
  const poHook = usePagedData('purchase-orders', { initialFilters: { status: 'open' }, version: lastSync })

  const isSales = subTab === 'sales'
  const hook = isSales ? soHook : poHook
  const menu = useFilterMenu()
  const lineFilters = isSales ? SALES_LINE_FILTERS : PURCHASE_LINE_FILTERS
  const activeLineFilters = lineFilters.filter(f => hook.filters[f.key])
  const filtered = hasFilters(hook.filters)
  const title   = ORDER_TITLES[subTab]
  const placeholder = isSales
    ? 'Search by order #, customer, fixture, item, or cust item #'
    : 'Search by order #, vendor, item, or mfgr part #'
  const statusFilter = hook.extra.status || 'all'
  const sort = { field: hook.sortField, dir: hook.sortDir, onSort: hook.onSort }
  const ctx = { q: hook.query }

  const { visible, hidden } = fitColumns(isSales ? SALES_COLUMNS : PURCHASE_COLUMNS, tableWidth - EXPAND_W)
  const colCount = visible.length + 1
  const lineColumns = isSales ? SALES_LINE_COLUMNS : PURCHASE_LINE_COLUMNS
  // Detail panel padding (see .detail-row in App.css) and the line table's own border
  const detailWidth = tableWidth - (tableWidth < COMPACT_TABLE ? 24 : 78) - 2

  function toggle(id) {
    setExpanded(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  // Expand/collapse acts on the rows currently rendered. The table is paginated,
  // so this is the page you are looking at, not all matching records.
  const expandableIds = hook.data.map(o => o.id)
  const allExpanded   = expandableIds.length > 0 && expandableIds.every(id => expanded.has(id))

  function toggleAll() {
    setExpanded(allExpanded ? new Set() : new Set(expandableIds))
  }

  function goToPage(p) {
    hook.onPage(p)
    scrollRef.current?.scrollTo({ top: 0 })
  }

  const total = hook.meta.total
  const headerMeta = hook.query || filtered
    ? plural(total, 'match', 'matches')
    : statusFilter === 'all'
      ? plural(total, 'order', 'orders')
      : plural(total, `${statusFilter} order`, `${statusFilter} orders`)

  return (
    <div className="page">
      <PageHeader
        title={title}
        meta={headerMeta}
        loading={hook.loading}
        search={<>
          <SearchField value={hook.search} onChange={hook.onSearch} placeholder={placeholder} />
          <TableFilters hook={hook} menu={menu} visible={visible} hidden={hidden} lineFields={lineFilters} />
        </>}
        actions={<>
          {expandableIds.length > 0 && <ExpandAllButton allExpanded={allExpanded} onClick={toggleAll} />}
          <Segmented
            label="Order status"
            value={statusFilter}
            options={STATUS_OPTIONS}
            onChange={v => hook.setFilter('status', v === 'all' ? '' : v)}
          />
          <RefreshButton onClick={() => { hook.reload(); onRefresh() }} />
        </>}
      />

      <Notices items={notices} />

      <div className="table-scroll" ref={scrollRef}>
        <table className="data-table">
          <ColGroup columns={visible} lead={EXPAND_W} />
          <thead>
            <tr>
              <th className="col-expand"><span className="sr-only">Details</span></th>
              {visible.map(c => <ColumnHeader key={c.key} column={c} sort={sort} filter={headerFilter(c, hook, menu)} />)}
            </tr>
          </thead>
          <tbody>
            {hook.data.length === 0 ? (
              hook.loading ? <SkeletonRows cols={colCount} /> : (
                <EmptyRow
                  cols={colCount}
                  icon={isSales ? ReceiptIcon : TruckIcon}
                  title={hook.query || filtered ? 'No matching orders' : `No ${statusFilter === 'all' ? '' : `${statusFilter} `}${title.toLowerCase()}`}
                  text={filtered
                    ? `No ${statusFilter === 'all' ? '' : `${statusFilter} `}orders match these filters. Change or clear them, or try All.`
                    : hook.query ? 'Try a different order number, name or item.' : 'Nothing in the database for this filter.'}
                />
              )
            ) : hook.data.map(order => {
              const isOpen = expanded.has(order.id)
              const extra = (isSales
                ? [['Customer code', order.customer], ['Comments', order.comments], ['Memo', order.memo]]
                : [['PROJ/CUST', order.projCust], ['CONF', order.conf], ['Buyer', order.buyer], ['Comments', order.comments]]
              ).filter(([, v]) => v).map(([label, value]) => ({ key: label, label, value }))
              const allLines = order.lines || []
              // With line filters on, the detail lists only the lines that matched them
              const lines = activeLineFilters.length
                ? allLines.filter(l => activeLineFilters.every(f => passesText(hook.filters[f.key], l[f.prop])))
                : allLines
              return (
                <Fragment key={order.id}>
                  <tr className={`row is-clickable${isOpen ? ' is-open' : ''}`} onClick={() => toggle(order.id)}>
                    <td className="col-expand">
                      <ExpandButton open={isOpen} onToggle={() => toggle(order.id)} label={`details for order ${orderNumber(order)}`} />
                    </td>
                    {visible.map(c => <DataCell key={c.key} column={c} row={order} ctx={ctx} />)}
                  </tr>
                  {isOpen && (
                    <tr className="detail-row">
                      <td colSpan={colCount}>
                        <div className="detail">
                          <DetailFields fields={[...hiddenFields(hidden, order, ctx), ...extra]} />
                          {!allLines.length ? (
                            <p className="detail__empty">No line items</p>
                          ) : (
                            <>
                              {lines.length < allLines.length && (
                                <p className="detail__title">
                                  Showing {lines.length} of {plural(allLines.length, 'line', 'lines')}: the ones that match the order line filters
                                </p>
                              )}
                              <LineItems
                                rows={lines.map(l => ({ ...l, currency: order.currency }))}
                                columns={lineColumns}
                                width={detailWidth}
                                titleKey="item"
                                amountKey="amount"
                                ctx={ctx}
                              />
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      <Pager page={hook.meta.page} pages={hook.meta.pages} total={total} onChange={goToPage} />
    </div>
  )
}

// ── Sidebar ───────────────────────────────────────────────────────────────────
const NAV = [
  { id: 'inventory', label: 'Inventory',       icon: PackageIcon, countKey: 'inventory' },
  { id: 'sales',     label: 'Sales Orders',    icon: ReceiptIcon, countKey: 'salesOrders',    countTitle: 'Open sales orders' },
  { id: 'purchase',  label: 'Purchase Orders', icon: TruckIcon,   countKey: 'purchaseOrders', countTitle: 'Open purchase orders' },
]

function formatHour(hour) {
  const h = Number(hour)
  const suffix = h >= 12 ? 'PM' : 'AM'
  return `${h % 12 || 12}:00 ${suffix}`
}

function Sidebar({ view, onNavigate, counts, status, lastSync, importHour, importFolder, importing, importError, onUpdate, dark, onToggleTheme, onClose }) {
  return (
    <aside className="sidebar" id="sidebar">
      <div className="brand">
        <img src={logo} alt="" className="brand__logo" />
        <div className="brand__text">
          <p className="brand__name">Optima Connector</p>
          <p className="brand__sub">Poland</p>
        </div>
        <button type="button" className="icon-btn sidebar__close" aria-label="Close menu" onClick={onClose}>
          <XIcon size={18} />
        </button>
      </div>

      <nav className="nav" aria-label="Main">
        {NAV.map(({ id, label, icon: Icon, countKey, countTitle }) => (
          <button
            key={id}
            type="button"
            className={`nav__item${view === id ? ' is-active' : ''}`}
            aria-current={view === id ? 'page' : undefined}
            onClick={() => onNavigate(id)}
          >
            <Icon size={18} />
            <span>{label}</span>
            {countKey && <span className="nav__count" title={countTitle}>{(counts[countKey] ?? 0).toLocaleString()}</span>}
          </button>
        ))}
      </nav>

      <section className="sync-panel" aria-label="Imported data">
        <div className="sync-panel__head">
          <StatusBadge status={status} />
          {lastSync && (
            <time className="sync-panel__when" dateTime={lastSync} title={`Imported: ${new Date(lastSync).toLocaleString()}`}>
              {timeAgo(lastSync)}
            </time>
          )}
        </div>
        <button
          type="button"
          className="btn btn--secondary btn--block"
          onClick={onUpdate}
          disabled={importing}
          title={importFolder ? `Read the 3 files in ${importFolder}` : 'Set the folder in import.config.json'}
        >
          <ArrowsClockwiseIcon className={importing ? 'spin' : undefined} />
          {importing ? 'Updating…' : 'Update now'}
        </button>
        <p className="sync-panel__note">Daily at {formatHour(importHour ?? 23)}</p>
        {importError && <p className="sync-panel__error">{importError}</p>}
      </section>

      <button type="button" className="btn btn--ghost btn--sm theme-toggle" onClick={onToggleTheme}>
        {dark ? <SunIcon /> : <MoonIcon />}
        {dark ? 'Light theme' : 'Dark theme'}
      </button>
    </aside>
  )
}

// ── Theme ─────────────────────────────────────────────────────────────────────
const THEME_KEY = 'optima-theme'

function effectiveTheme() {
  const pinned = document.documentElement.dataset.theme
  if (pinned === 'light' || pinned === 'dark') return pinned
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

const ICON_DEFAULTS = { size: 16, 'aria-hidden': true }

// ── App ───────────────────────────────────────────────────────────────────────
export default function App() {
  const [meta,    setMeta]    = useState({ status: 'empty', lastSync: null, importHour: 23, importFolder: '', counts: { inventory: 0, salesOrders: 0, purchaseOrders: 0 } })
  const [error,   setError]   = useState(null)
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState(null)
  const [view,    setView]    = useState('inventory')
  const [navOpen, setNavOpen] = useState(false)
  const [dark,    setDark]    = useState(() => effectiveTheme() === 'dark')

  // State is only set once the response arrives, so polling from an effect is safe
  const fetchMeta = useCallback(() =>
    fetch(`${API}/data`)
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(json => { setMeta(json); setError(null) })
      .catch(() => setError('Is server.js running on port 3005?'))
  , [])

  useEffect(() => {
    fetchMeta()
    const id = setInterval(fetchMeta, 3000)
    return () => clearInterval(id)
  }, [fetchMeta])

  // Escape closes the mobile navigation drawer
  useEffect(() => {
    if (!navOpen) return
    function onKey(e) { if (e.key === 'Escape') setNavOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navOpen])

  const { status, lastSync, counts, importHour, importFolder } = meta

  async function updateNow() {
    setImporting(true)
    setImportError(null)
    try {
      const res = await fetch(`${API}/import`, { method: 'POST' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Update failed')
      await fetchMeta()
    } catch (e) {
      setImportError(e.message)
    } finally {
      setImporting(false)
    }
  }

  function navigate(id) {
    setView(id)
    setNavOpen(false)
  }

  function toggleTheme() {
    const next = effectiveTheme() === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem(THEME_KEY, next) } catch { /* storage unavailable */ }
    setDark(next === 'dark')
  }

  // Status messages shown under the page header on every page
  const notices = [
    error && (
      <Callout key="backend-error" tone="danger" icon={WarningCircleIcon} title="Cannot reach the backend">
        {error}
      </Callout>
    ),
  ].filter(Boolean)

  return (
    <IconContext.Provider value={ICON_DEFAULTS}>
      <div className={`shell${navOpen ? ' nav-open' : ''}`}>
        <Sidebar
          view={view}
          onNavigate={navigate}
          counts={counts}
          status={status}
          lastSync={lastSync}
          importHour={importHour}
          importFolder={importFolder}
          importing={importing}
          importError={importError}
          onUpdate={updateNow}
          dark={dark}
          onToggleTheme={toggleTheme}
          onClose={() => setNavOpen(false)}
        />
        <div className="nav-backdrop" onClick={() => setNavOpen(false)} aria-hidden="true" />

        <div className="main">
          <header className="topbar">
            <button
              type="button"
              className="icon-btn"
              aria-label="Open menu"
              aria-expanded={navOpen}
              aria-controls="sidebar"
              onClick={() => setNavOpen(true)}
            >
              <ListIcon size={20} />
            </button>
            <img src={logo} alt="" className="topbar__logo" />
            <span className="topbar__title">Optima Connector</span>
            <StatusBadge status={status} />
          </header>

          {view === 'inventory' && (
            <InventoryPage totalCount={counts.inventory} lastSync={lastSync} notices={notices} onRefresh={fetchMeta} />
          )}
          {(view === 'sales' || view === 'purchase') && (
            <OrdersPage subTab={view} notices={notices} onRefresh={fetchMeta} lastSync={lastSync} />
          )}
        </div>
      </div>
    </IconContext.Provider>
  )
}
