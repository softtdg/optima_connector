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
import qbLogo from './assets/quickbooks-1.svg'
import {
  Callout,
  ColGroup,
  ColumnHeader,
  DataCell,
  DetailFields,
  EmptyRow,
  ExpandButton,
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

const API = '/api'

// ── Formatting helpers ────────────────────────────────────────────────────────
function money(n) {
  if (n == null || Number.isNaN(n)) return <Nil />
  return `$${n.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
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
function usePagedData(endpoint, defaultExtra = {}) {
  const [data,       setData]       = useState([])
  const [meta,       setMeta]       = useState({ total: 0, page: 1, pages: 1, limit: 50 })
  const [search,     setSearch]     = useState('')
  const [page,       setPage]       = useState(1)
  const [sortField,  setSortField]  = useState('')
  const [sortDir,    setSortDir]    = useState('asc')
  const [extra,      setExtra]      = useState(defaultExtra)
  const [loading,    setLoading]    = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const debounce = useRef(null)

  const load = useCallback(async (p, q, sf, sd, ex) => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: p, limit: 50 })
      if (q)  params.set('q', q)
      if (sf) { params.set('sort', sf); params.set('dir', sd) }
      Object.entries(ex || {}).forEach(([k, v]) => { if (v) params.set(k, v) })
      const res = await fetch(`${API}/${endpoint}?${params}`)
      const json = await res.json()
      setData(json.data || [])
      setMeta({ total: json.total, page: json.page, pages: json.pages, limit: json.limit })
    } catch { /* ignore */ }
    setLoading(false)
  }, [endpoint])

  useEffect(() => { load(page, search, sortField, sortDir, extra) }, [page, sortField, sortDir, extra, load, refreshKey])

  function onSearch(q) {
    setSearch(q)
    setPage(1)
    clearTimeout(debounce.current)
    debounce.current = setTimeout(() => load(1, q, sortField, sortDir, extra), 350)
  }

  function onPage(p) { setPage(p); load(p, search, sortField, sortDir, extra) }

  function onSort(field) {
    if (field === sortField) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortField(field); setSortDir('asc') }
    setPage(1)
  }

  function setFilter(key, value) {
    setExtra(prev => ({ ...prev, [key]: value }))
    setPage(1)
  }

  const reload = useCallback(() => setRefreshKey(k => k + 1), [])

  return { data, meta, search, loading, onSearch, onPage, reload, sortField, sortDir, onSort, extra, setFilter }
}

// ── Table columns ─────────────────────────────────────────────────────────────
// Display order is array order. `rank` decides what stays visible on narrow screens
// (1 = always shown); columns that do not fit move into the row's detail panel.
// render(row, ctx) receives ctx = { q } so searchable fields can highlight matches.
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
  { key: 'name',         label: 'Item Name',   sort: 'name',         rank: 1,  flex: true, min: 150, className: 'cell-strong cell-wrap', render: (i, ctx) => hl(i.name, ctx) },
  { key: 'category',     label: 'Category',    sort: 'category',     rank: 10, width: 100, render: i => orEmpty(i.category), title: i => i.category },
  { key: 'description',  label: 'Description', sort: 'description',  rank: 9,  flex: true, min: 130, render: (i, ctx) => hl(i.description, ctx), title: i => i.description },
  { key: 'partNo',       label: 'Part #',      sort: 'partNo',       rank: 3,  width: 100, className: 'mono', render: (i, ctx) => hl(i.partNo, ctx), title: i => i.partNo },
  { key: 'salesPrice',   label: 'Sales Price', sort: 'salesPrice',   rank: 8,  width: 96,  align: 'right', render: i => money(i.salesPrice) },
  { key: 'cost',         label: 'Cost',        sort: 'cost',         rank: 7,  width: 88,  align: 'right', render: i => money(i.cost) },
  { key: 'qtyOnHand',    label: 'Qty On Hand', sort: 'qtyOnHand',    rank: 2,  width: 108, align: 'right', render: i => <QtyPill item={i} /> },
  { key: 'qtyOnSO',      label: 'On SO',       sort: 'qtyOnSO',      rank: 4,  width: 76,  align: 'right', render: i => i.qtyOnSO },
  { key: 'qtyOnOrder',   label: 'On PO',       sort: 'qtyOnOrder',   rank: 5,  width: 76,  align: 'right', render: i => i.qtyOnOrder },
  { key: 'reorderPoint', label: 'Reorder Pt',  sort: 'reorderPoint', rank: 6,  width: 92,  align: 'right', render: i => i.reorderPoint || <Nil /> },
]

const orderNumber = o => o.SOP || o.number

const SALES_COLUMNS = [
  { key: 'number',     label: 'Order #',   sort: 'number',           rank: 1,  width: 96,  className: 'cell-strong mono', render: (o, ctx) => hl(orderNumber(o), ctx), title: orderNumber },
  { key: 'status',     label: 'Status',    sort: 'status',           rank: 4,  width: 84,  render: o => <OrderStatus status={o.status} /> },
  { key: 'customer',   label: 'Customer',  sort: 'tdgProject',       rank: 2,  flex: true, min: 144, className: 'cell-strong', render: (o, ctx) => hl(o.tdgProject, ctx), title: o => o.tdgProject },
  { key: 'date',       label: 'Date',      sort: 'date',             rank: 8,  width: 104, render: o => orEmpty(o.date) },
  { key: 'shipDate',   label: 'Ship Date', sort: 'shipDate',         rank: 7,  width: 104, render: o => orEmpty(o.ODD) },
  { key: 'dueDate',    label: 'Due Date',  sort: 'dueDate',          rank: 6,  width: 104, render: o => orEmpty(o.dueDate) },
  { key: 'currency',   label: 'Currency',  sort: 'currency',         rank: 12, width: 84,  render: o => orEmpty(o.currency) },
  { key: 'poNumber',   label: 'P.O.#',     sort: 'poNumber',         rank: 9,  width: 96,  render: o => orEmpty(o.po), title: o => o.po },
  { key: 'via',        label: 'Via',       sort: 'shipMethod',       rank: 11, width: 100, render: o => orEmpty(o.via), title: o => o.via },
  { key: 'fob',        label: 'FOB',       sort: 'fob',              rank: 13, width: 72,  render: o => orEmpty(o.fob), title: o => o.fob },
  { key: 'printed',    label: 'Printed',   sort: 'printed',          rank: 14, width: 76,  render: o => orEmpty(o.printed) },
  { key: 'lines',      label: 'Lines',                               rank: 10, width: 60,  align: 'right', render: o => o.lines?.length ?? 0 },
  { key: 'total',      label: 'Total',     sort: 'total',            rank: 3,  width: 104, align: 'right', className: 'cell-strong', render: o => money(o.total) },
  { key: 'balance',    label: 'Balance',   sort: 'balanceRemaining', rank: 5,  width: 104, align: 'right', className: 'cell-strong', render: o => money(o.openBalance ?? o.total) },
]

// Also used for TDG purchase orders: same document shape, same columns
const PURCHASE_COLUMNS = [
  { key: 'number',   label: 'Order #',  sort: 'number',      rank: 1,  width: 96,  className: 'cell-strong mono', render: (o, ctx) => hl(orderNumber(o), ctx), title: orderNumber },
  { key: 'status',   label: 'Status',   sort: 'status',      rank: 4,  width: 84,  render: o => <OrderStatus status={o.status} /> },
  { key: 'vendor',   label: 'Vendor',   sort: 'vendor',      rank: 2,  flex: true, min: 144, className: 'cell-strong', render: (o, ctx) => hl(o.vendor, ctx), title: o => o.vendor },
  { key: 'date',     label: 'Date',     sort: 'date',        rank: 6,  width: 104, render: o => orEmpty(o.date) },
  { key: 'dueDate',  label: 'Expected', sort: 'dueDate',     rank: 5,  width: 104, render: o => orEmpty(o.dueDate) },
  { key: 'currency', label: 'Currency', sort: 'currency',    rank: 10, width: 84,  render: o => orEmpty(o.currency) },
  { key: 'terms',    label: 'Terms',    sort: 'terms',       rank: 8,  width: 88,  render: o => orEmpty(o.terms), title: o => o.terms },
  { key: 'shipTo',   label: 'Ship To',  sort: 'shipToAddr2', rank: 9,  width: 140, render: o => orEmpty(o.shipToAddr2), title: o => o.shipToAddr2 },
  { key: 'lines',    label: 'Lines',                         rank: 7,  width: 60,  align: 'right', render: o => o.lines?.length ?? 0 },
  { key: 'total',    label: 'Total',    sort: 'total',       rank: 3,  width: 104, align: 'right', className: 'cell-strong', render: o => money(o.total) },
]

const backorderedClass = l => (l.backordered > 0 ? 'text-alert' : '')

const SALES_LINE_COLUMNS = [
  { key: 'tdgItemNo',   label: 'SKU', width: 112, className: 'mono cell-strong', render: (l, ctx) => hl(l.tdgItemNo, ctx), title: l => l.tdgItemNo },
  { key: 'item',        label: 'Item',         flex: true, min: 120, className: 'cell-strong', render: (l, ctx) => hl(l.item, ctx), title: l => l.item },
  { key: 'description', label: 'Description',  flex: true, min: 140, render: l => orEmpty(l.description), title: l => l.description },
  { key: 'prgmCont',    label: 'PRGM/CONT',    width: 104, render: l => orEmpty(l.prgmCont), title: l => l.prgmCont },
  { key: 'ploc',        label: 'PLOC',         width: 60,  render: l => orEmpty(l.ploc) },
  { key: 'um',          label: 'U/M',          width: 52,  render: l => orEmpty(l.unitOfMeasure) },
  { key: 'qty',         label: 'Qty',          width: 56,  align: 'right', render: l => l.qty },
  { key: 'invoiced',    label: 'Invoiced',     width: 76,  align: 'right', render: l => l.invoiced ?? 0 },
  { key: 'backordered', label: 'Backordered',  width: 100, align: 'right', cellClass: backorderedClass, render: l => l.backordered ?? 0 },
  { key: 'rate',        label: 'Rate',         width: 88,  align: 'right', render: l => money(l.rate) },
  { key: 'amount',      label: 'Amount',       width: 100, align: 'right', className: 'cell-strong', render: l => money(l.amount) },
]

const PURCHASE_LINE_COLUMNS = [
  { key: 'mfgrPartNo',  label: 'MFGR PN#',    width: 112, className: 'mono', render: (l, ctx) => hl(l.mfgrPartNo, ctx), title: l => l.mfgrPartNo },
  { key: 'item',        label: 'Item',        flex: true, min: 120, className: 'cell-strong', render: (l, ctx) => hl(l.item, ctx), title: l => l.item },
  { key: 'description', label: 'Description', flex: true, min: 140, render: l => orEmpty(l.description), title: l => l.description },
  { key: 'um',          label: 'U/M',         width: 52,  render: l => orEmpty(l.unitOfMeasure) },
  { key: 'qty',         label: 'Qty',         width: 56,  align: 'right', render: l => l.qty },
  { key: 'received',    label: 'Received',    width: 80,  align: 'right', render: l => l.received ?? 0 },
  { key: 'backordered', label: 'Backordered', width: 100, align: 'right', cellClass: backorderedClass, render: l => l.backordered ?? 0 },
  { key: 'rate',        label: 'Rate',        width: 88,  align: 'right', render: l => money(l.rate) },
  { key: 'amount',      label: 'Amount',      width: 100, align: 'right', className: 'cell-strong', render: l => money(l.amount) },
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
  const { data: items, meta, search, loading, onSearch, onPage, reload, sortField, sortDir, onSort } = usePagedData('inventory')
  const [expanded, setExpanded] = useState(new Set())
  const scrollRef = useRef(null)
  const tableWidth = useElementWidth(scrollRef) || fallbackWidth()

  // Reload inventory table when a sync completes (lastSync changes)
  const lastSyncRef = useRef(lastSync)
  useEffect(() => {
    if (lastSyncRef.current !== lastSync) {
      lastSyncRef.current = lastSync
      reload()
    }
  }, [lastSync, reload])

  function toggle(id) {
    setExpanded(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  function goToPage(p) {
    onPage(p)
    scrollRef.current?.scrollTo({ top: 0 })
  }

  const sort = { field: sortField, dir: sortDir, onSort }
  const ctx = { q: search }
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
        meta={search ? plural(meta.total, 'match', 'matches') : plural(meta.total, 'item', 'items')}
        loading={loading}
        search={
          <SearchField
            value={search}
            onChange={onSearch}
            placeholder="Search by item name, description or part number"
          />
        }
        actions={<>
          {expandableIds.length > 0 && <ExpandAllButton allExpanded={allExpanded} onClick={toggleAll} />}
          <a href={`${API}/inventory/export`} download className="btn btn--secondary">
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
              {visible.map(c => <ColumnHeader key={c.key} column={c} sort={sort} />)}
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              loading ? <SkeletonRows cols={colCount} /> : (
                <EmptyRow
                  cols={colCount}
                  icon={PackageIcon}
                  title={totalCount === 0 ? 'No inventory yet' : 'No items match your search'}
                  text={totalCount === 0 ? 'Import the Optima sheets to load inventory.' : 'Try a different item name, description or part number.'}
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

  const soHook = usePagedData('sales-orders', { status: 'open' })
  const poHook = usePagedData('purchase-orders', { status: 'open' })

  const isSales = subTab === 'sales'
  const hook = isSales ? soHook : poHook
  const lastSyncRef = useRef(lastSync)
  useEffect(() => {
    if (lastSyncRef.current === lastSync) return
    lastSyncRef.current = lastSync
    soHook.reload()
    poHook.reload()
  }, [lastSync, soHook.reload, poHook.reload])
  const title   = ORDER_TITLES[subTab]
  const placeholder = isSales
    ? 'Search by order #, customer, fixture, item, or cust item #'
    : 'Search by order #, vendor, item, or mfgr part #'
  const statusFilter = hook.extra.status || 'all'
  const sort = { field: hook.sortField, dir: hook.sortDir, onSort: hook.onSort }
  const ctx = { q: hook.search }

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
  const headerMeta = hook.search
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
        search={<SearchField value={hook.search} onChange={hook.onSearch} placeholder={placeholder} />}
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
              {visible.map(c => <ColumnHeader key={c.key} column={c} sort={sort} />)}
            </tr>
          </thead>
          <tbody>
            {hook.data.length === 0 ? (
              hook.loading ? <SkeletonRows cols={colCount} /> : (
                <EmptyRow
                  cols={colCount}
                  icon={isSales ? ReceiptIcon : TruckIcon}
                  title={hook.search ? 'No matching orders' : `No ${statusFilter === 'all' ? '' : `${statusFilter} `}${title.toLowerCase()}`}
                  text={hook.search ? 'Try a different order number, name or item.' : 'Nothing in the database for this filter.'}
                />
              )
            ) : hook.data.map(order => {
              const isOpen = expanded.has(order.id)
              const extra = (isSales
                ? [['Customer code', order.customer], ['Comments', order.comments], ['Memo', order.memo]]
                : [['PROJ/CUST', order.projCust], ['CONF', order.conf], ['Buyer', order.buyer], ['Comments', order.comments]]
              ).filter(([, v]) => v).map(([label, value]) => ({ key: label, label, value }))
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
                          {!order.lines?.length ? (
                            <p className="detail__empty">No line items</p>
                          ) : (
                            <LineItems
                              rows={order.lines}
                              columns={lineColumns}
                              width={detailWidth}
                              titleKey="item"
                              amountKey="amount"
                              ctx={ctx}
                            />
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
        <img src={qbLogo} alt="" className="brand__logo" />
        <div className="brand__text">
          <p className="brand__name">Optima Dashboard</p>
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

  const fetchMeta = useCallback(async () => {
    try {
      const res = await fetch(`${API}/data`)
      if (!res.ok) throw new Error()
      setMeta(await res.json())
      setError(null)
    } catch {
      setError('Is server.js running on port 3005?')
    }
  }, [])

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
            <img src={qbLogo} alt="" className="topbar__logo" />
            <span className="topbar__title">Optima Dashboard</span>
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
