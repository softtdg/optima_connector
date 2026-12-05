// English / Polish for the dashboard.
//
// The app is written in English. PL gives the Polish version of each English text,
// keyed by that English text; a text missing from PL is shown in English.
// "Text|place" marks a text whose Polish depends on where it is shown; English shows
// the part before the "|".
//
// Data from Optima is shown as it is, with two exceptions:
//   - the few Optima values in VALUE_WORDS (payment terms, units, product types)
//   - Polish company forms, shortened in both languages ("Sp. z o.o.")
// Item names, descriptions, codes and addresses are never translated: people find
// parts by those exact words.
import { createContext, useContext } from 'react'

export const LANG_KEY = 'optima-lang'

const LOCALES = { en: 'en-GB', pl: 'pl-PL' }

const PL = {
  // Sidebar and app
  'Inventory': 'Magazyn',
  'Sales Orders': 'Zamówienia sprzedaży',
  'Purchase Orders': 'Zamówienia zakupu',
  // The sidebar is too narrow for "Zamówienia sprzedaży" on one line
  'Sales Orders|nav': 'Sprzedaż',
  'Purchase Orders|nav': 'Zakupy',
  'Open sales orders': 'Otwarte zamówienia sprzedaży',
  'Open purchase orders': 'Otwarte zamówienia zakupu',
  'Poland': 'Polska',
  'Main': 'Menu główne',
  'Open menu': 'Otwórz menu',
  'Close menu': 'Zamknij menu',
  'Imported data': 'Zaimportowane dane',
  'Imported: {when}': 'Zaimportowano: {when}',
  'Update now': 'Aktualizuj teraz',
  'Updating…': 'Aktualizowanie…',
  'Read the 3 files in {folder}': 'Wczytaj 3 pliki z folderu {folder}',
  'Set the folder in import.config.json': 'Ustaw folder w pliku import.config.json',
  'Daily at {time}': 'Codziennie o {time}',
  'Update failed': 'Aktualizacja nie powiodła się',
  'Light theme': 'Jasny motyw',
  'Dark theme': 'Ciemny motyw',
  'Language': 'Język',
  'Cannot reach the backend': 'Brak połączenia z serwerem',
  'Check that the Optima Connector server is running.': 'Sprawdź, czy serwer Optima Connector działa.',
  'just now': 'przed chwilą',
  '{n} min ago': '{n} min temu',
  '{n} h ago': '{n} godz. temu',
  'yesterday': 'wczoraj',
  '{n} days ago': '{n} dni temu',

  // Import status
  'No data': 'Brak danych',
  'Loaded': 'Wczytano',
  'Never synced': 'Nie synchronizowano',
  'Syncing': 'Synchronizacja',
  'Synced': 'Zsynchronizowano',
  'Sync error': 'Błąd synchronizacji',

  // Shared controls
  'Dismiss': 'Zamknij',
  'Loading': 'Ładowanie',
  'Search': 'Szukaj',
  'Clear search': 'Wyczyść wyszukiwanie',
  'Press': 'Naciśnij',
  'to search': 'aby szukać',
  'Refresh': 'Odśwież',
  'Details': 'Szczegóły',
  'Show {what}': 'Pokaż {what}',
  'Hide {what}': 'Ukryj {what}',
  'details for {name}': 'szczegóły: {name}',
  'details for order {number}': 'szczegóły zamówienia {number}',
  'Expand all': 'Rozwiń wszystko',
  'Collapse all': 'Zwiń wszystko',
  'First page': 'Pierwsza strona',
  'Previous page': 'Poprzednia strona',
  'Next page': 'Następna strona',
  'Last page': 'Ostatnia strona',
  'Page {page} of {pages}': 'Strona {page} z {pages}',

  // Column filters
  'Filters': 'Filtry',
  'Filter {label}': 'Filtruj: {label}',
  'Filter {label} (filtered)': 'Filtruj: {label} (filtr aktywny)',
  '{label} is filtered': '{label}: filtr aktywny',
  'Remove {label} filter': 'Usuń filtr: {label}',
  'Order lines': 'Pozycje zamówienia',
  'More columns': 'Więcej kolumn',
  'Columns': 'Kolumny',
  'Clear all filters': 'Wyczyść wszystkie filtry',
  'Sort A → Z': 'Sortuj od A do Z',
  'Sort Z → A': 'Sortuj od Z do A',
  'Sort smallest → largest': 'Sortuj rosnąco',
  'Sort largest → smallest': 'Sortuj malejąco',
  'Sort oldest → newest': 'Sortuj od najstarszych',
  'Sort newest → oldest': 'Sortuj od najnowszych',
  'Search {label}': 'Szukaj: {label}',
  'Search {label} values': 'Szukaj wartości: {label}',
  '{label} values': 'Wartości: {label}',
  'Loading values…': 'Wczytywanie wartości…',
  'Could not load the values. Try again.': 'Nie udało się wczytać wartości. Spróbuj ponownie.',
  'No values match your search.': 'Żadna wartość nie pasuje do wyszukiwania.',
  'No values.': 'Brak wartości.',
  '(Select all)': '(Zaznacz wszystko)',
  '(Select all search results)': '(Zaznacz wszystkie wyniki)',
  '(Blanks)': '(Puste)',
  'Showing the first {n} values. Search to find others.': 'Pokazano pierwsze {n} wartości. Wyszukaj, aby znaleźć pozostałe.',
  'From': 'Od',
  'To': 'Do',
  'Leave a box empty for no limit.': 'Puste pole oznacza brak limitu.',
  'Leave a date empty for no limit.': 'Pusta data oznacza brak limitu.',
  'Number of lines on the order. Leave a box empty for no limit.': 'Liczba pozycji na zamówieniu. Puste pole oznacza brak limitu.',
  '"From" must not be after "To".': 'Wartość „Od” nie może przekraczać „Do”.',
  'Enter numbers only.': 'Wpisz tylko liczby.',
  'Clear filter': 'Wyczyść filtr',
  'Cancel': 'Anuluj',
  'Apply': 'Zastosuj',
  '{n} selected': 'wybrano {n}',
  'not {value}': 'bez {value}',
  'all but {n}': 'wszystkie oprócz {n}',

  // Inventory
  'Search by item name, description or part number': 'Szukaj po nazwie towaru, opisie lub numerze części',
  'Export CSV': 'Eksportuj CSV',
  'Exports the rows that match your search and filters': 'Eksportuje wiersze pasujące do wyszukiwania i filtrów',
  'Exports every item': 'Eksportuje wszystkie towary',
  'No inventory yet': 'Brak danych magazynowych',
  'No items match these filters': 'Żaden towar nie pasuje do tych filtrów',
  'No items match your search': 'Żaden towar nie pasuje do wyszukiwania',
  'Import the Optima sheets to load inventory.': 'Zaimportuj pliki z Optimy, aby wczytać magazyn.',
  'Change or clear the filters above.': 'Zmień lub wyczyść filtry powyżej.',
  'Try a different item name, description or part number.': 'Spróbuj innej nazwy towaru, opisu lub numeru części.',
  'Rack locations and qty on hand': 'Lokalizacje i stany',
  'Out of stock': 'Brak na stanie',
  'At or below reorder point': 'Stan minimalny lub niższy',
  'Item Name': 'Nazwa towaru',
  'Category': 'Kategoria',
  'Description': 'Opis',
  'Part #': 'Nr części',
  'Sales Price': 'Cena sprzedaży',
  'Cost': 'Koszt',
  'Qty On Hand': 'Na stanie',
  'U/M': 'J.m.',
  'On SO': 'Rezerwacje',
  'On PO': 'Zamówione',
  'Reorder Pt': 'Stan min.',

  // Orders
  'Order status': 'Status zamówienia',
  'Open': 'Otwarte',
  'Closed': 'Zamknięte',
  'All': 'Wszystkie',
  'open': 'otwarte',
  'closed': 'zamknięte',
  'Search by order #, customer, fixture, item, or cust item #': 'Szukaj po nr zamówienia, kliencie, oprawie, towarze lub nr towaru klienta',
  'Search by order #, vendor, item, or mfgr part #': 'Szukaj po nr zamówienia, dostawcy, towarze lub nr producenta',
  'No matching orders': 'Brak pasujących zamówień',
  'No sales orders': 'Brak zamówień sprzedaży',
  'No open sales orders': 'Brak otwartych zamówień sprzedaży',
  'No closed sales orders': 'Brak zamkniętych zamówień sprzedaży',
  'No purchase orders': 'Brak zamówień zakupu',
  'No open purchase orders': 'Brak otwartych zamówień zakupu',
  'No closed purchase orders': 'Brak zamkniętych zamówień zakupu',
  'No orders match these filters. Change or clear them.': 'Żadne zamówienie nie pasuje do tych filtrów. Zmień je lub wyczyść.',
  'No open orders match these filters. Change or clear them, or try All.': 'Żadne otwarte zamówienie nie pasuje do tych filtrów. Zmień je lub wyczyść albo wybierz Wszystkie.',
  'No closed orders match these filters. Change or clear them, or try All.': 'Żadne zamknięte zamówienie nie pasuje do tych filtrów. Zmień je lub wyczyść albo wybierz Wszystkie.',
  'Try a different order number, name or item.': 'Spróbuj innego numeru zamówienia, nazwy lub towaru.',
  'Nothing in the database for this filter.': 'Brak danych dla tego filtra.',
  'No line items': 'Brak pozycji',
  'Showing {shown} of {lines}: the ones that match the order line filters': 'Pokazano {shown} z {total} pozycji: tylko te, które pasują do filtrów pozycji zamówienia',
  'Order #': 'Nr zam.',
  'Status': 'Status',
  'Customer': 'Klient',
  'Vendor': 'Dostawca',
  'Date': 'Data',
  'Ship Date': 'Data wysyłki',
  'Due Date': 'Termin',
  'Expected': 'Termin dostawy',
  'Currency': 'Waluta',
  'P.O.#': 'Zam. klienta',
  'Via': 'Transport',
  'FOB': 'FOB',
  'Printed': 'Wydrukowano',
  'Terms': 'Płatność',
  'Ship To': 'Dostawa do',
  'Lines': 'Pozycje',
  'Total': 'Wartość',
  'Balance': 'Saldo',
  'Customer code': 'Kod klienta',
  'Comments': 'Uwagi',
  'Memo': 'Notatka',
  'Buyer': 'Zamawiający',
  'PROJ/CUST': 'PROJ/CUST',
  'CONF': 'CONF',

  // Order lines
  'SKU': 'SKU',
  'Item': 'Towar',
  'PRGM/CONT': 'PRGM/CONT',
  'PLOC': 'PLOC',
  'MFGR PN#': 'Nr producenta',
  'Qty': 'Ilość',
  'Invoiced': 'Zafakt.',
  'Received': 'Przyjęto',
  'Backordered': 'Zaległe',
  'Rate': 'Cena',
  'Amount': 'Wartość',
}

// Messages from the import (backend/folderSync.js) are in English; these are the known ones
const PL_SERVER = [
  [/^Set "directory" in (.+)$/, 'Ustaw "directory" w pliku $1'],
  [/^Folder not found: (.+)$/, 'Nie znaleziono folderu: $1'],
  [/^Missing in (.+?): (.+)$/, 'Brak plików w folderze $1: $2'],
  [/^Cannot reach (.+?) from the server: (.+)$/, 'Serwer nie ma dostępu do $1: $2'],
  [/^No permission to open (.+?) from the server: (.+)$/, 'Serwer nie ma uprawnień do folderu $1: $2'],
  [/^File not found: (.+) \(the server cannot see "(.+)" in (.+): it is missing, or the server's Windows account has no access to it\)$/,
    'Nie znaleziono pliku: $1 (serwer nie widzi "$2" w $3: folder nie istnieje albo konto Windows serwera nie ma do niego dostępu)'],
  [/^File not found: (.+)$/, 'Nie znaleziono pliku: $1'],
  [/^An update is already running$/, 'Aktualizacja już trwa'],
]

// Counted nouns. English: one, other. Polish: one, few (2–4, 22–24…), many (5–21, 25…).
const NOUNS = {
  item:        { en: ['item', 'items'],               pl: ['towar', 'towary', 'towarów'] },
  match:       { en: ['match', 'matches'],            pl: ['wynik', 'wyniki', 'wyników'] },
  order:       { en: ['order', 'orders'],             pl: ['zamówienie', 'zamówienia', 'zamówień'] },
  openOrder:   { en: ['open order', 'open orders'],   pl: ['otwarte zamówienie', 'otwarte zamówienia', 'otwartych zamówień'] },
  closedOrder: { en: ['closed order', 'closed orders'], pl: ['zamknięte zamówienie', 'zamknięte zamówienia', 'zamkniętych zamówień'] },
  line:        { en: ['line', 'lines'],               pl: ['pozycja', 'pozycje', 'pozycji'] },
  record:      { en: ['record', 'records'],           pl: ['rekord', 'rekordy', 'rekordów'] },
}

// Optima values with an everyday word in the other language. Keys are lower case.
// A value not listed here is shown exactly as Optima exported it.
const VALUE_WORDS = {
  // Payment terms on purchase orders; some are already "Polish/English"
  terms: {
    en: { 'przelew': 'Bank transfer', 'gotówka': 'Cash', 'bon/credit': 'Credit', 'karta/payment card': 'Payment card' },
    pl: { 'bon/credit': 'bon', 'karta/payment card': 'karta' },
  },
  // Units of measure
  uom: {
    en: { 'szt': 'pcs' },
    pl: { 'ea': 'szt', 'roll': 'rolka', 'reel': 'szpula' },
  },
  // Optima's product types, exported as codes
  category: {
    en: { 'tp': 'Product', 'tz': 'Assembly', 'up': 'Service' },
    pl: { 'tp': 'Towar prosty', 'tz': 'Towar złożony', 'up': 'Usługa' },
  },
}

// Payment terms like "NET 45" become "45 dni" in Polish
const PL_NET_TERMS = /^net\s*(\d+)$/i

// Polish legal forms, shortened to their usual abbreviations (in both languages).
// Longer forms first, so "komandytowo-akcyjna" is not read as "komandytowa".
const COMPANY_FORMS = [
  [/(?<!\p{L})spółka z ograniczoną odpowiedzialnością(?!\p{L})/giu, 'Sp. z o.o.'],
  [/(?<!\p{L})spółka komandytowo-akcyjna(?!\p{L})/giu, 'S.K.A.'],
  [/(?<!\p{L})spółka komandytowa(?!\p{L})/giu, 'Sp.k.'],
  [/(?<!\p{L})spółka jawna(?!\p{L})/giu, 'Sp.j.'],
  [/(?<!\p{L})spółka akcyjna(?!\p{L})/giu, 'S.A.'],
]

// Value kinds whose shown word can differ from Optima's own value. Filter lists show
// Optima's value next to the word, so both can be recognised.
export const WORD_KINDS = new Set(Object.keys(VALUE_WORDS))

const fill = (text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : text)

// Everything that changes with the language, for one language
export function makeI18n(lang) {
  const pl = lang === 'pl'
  const locale = LOCALES[pl ? 'pl' : 'en']
  const plural = new Intl.PluralRules(locale)
  const moneyFormats = new Map()

  const t = (text, vars) => fill((pl && PL[text]) || text.split('|')[0], vars)

  const num = (n, options) => Number(n).toLocaleString(locale, options)

  function count(n, noun) {
    const forms = NOUNS[noun][pl ? 'pl' : 'en']
    const rule = plural.select(n)
    const word = pl
      ? (rule === 'one' ? forms[0] : rule === 'few' ? forms[1] : forms[2])
      : (rule === 'one' ? forms[0] : forms[1])
    return `${num(n)} ${word}`
  }

  // An Optima value as it is shown in this language
  function value(kind, v) {
    if (v == null || v === '') return v
    const text = String(v)
    if (kind === 'company') return COMPANY_FORMS.reduce((s, [re, short]) => s.replace(re, short), text)
    const key = text.trim().toLowerCase()
    const word = VALUE_WORDS[kind]?.[pl ? 'pl' : 'en']?.[key]
    if (word) return word
    if (kind === 'terms' && pl) {
      const net = key.match(PL_NET_TERMS)
      if (net) return `${net[1]} dni`
    }
    return text
  }

  // A value in a filter list or chip: blanks get a name, as in Excel
  const label = (kind, v) => (v == null || v === '' ? t('(Blanks)') : value(kind, v))

  // Amounts in their own currency. Optima exports ISO codes (PLN, EUR, USD, CAD);
  // en-GB keeps every symbol unambiguous (€, PLN, US$, CA$), pl-PL writes 22 322,16 zł.
  // An amount with no currency is a plain number rather than a guessed currency.
  function moneyFormat(currency) {
    const code = String(currency ?? '').trim()
    if (!moneyFormats.has(code)) {
      const plain = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      let fmt = plain
      if (code) {
        try {
          fmt = new Intl.NumberFormat(locale, { style: 'currency', currency: code })
        } catch {
          // Not an ISO code: keep the label the export gave
          fmt = { format: n => `${plain.format(n)} ${code}` }
        }
      }
      moneyFormats.set(code, fmt)
    }
    return moneyFormats.get(code)
  }

  function moneyText(n, currency) {
    if (n == null || Number.isNaN(n)) return undefined
    return moneyFormat(currency).format(n)
  }

  function ago(when) {
    const ms = new Date(when).getTime()
    if (!Number.isFinite(ms)) return ''
    const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
    if (s < 45) return t('just now')
    const m = Math.round(s / 60)
    if (m < 60) return t('{n} min ago', { n: m })
    const h = Math.round(m / 60)
    if (h < 24) return t('{n} h ago', { n: h })
    const d = Math.round(h / 24)
    return d === 1 ? t('yesterday') : t('{n} days ago', { n: d })
  }

  // The daily import hour: 11:00 PM in English, 23:00 in Polish
  function hour(h) {
    const n = Number(h)
    return pl ? `${n}:00` : `${n % 12 || 12}:00 ${n >= 12 ? 'PM' : 'AM'}`
  }

  function serverMessage(message) {
    if (!pl || !message) return message
    if (PL[message]) return PL[message]
    const known = PL_SERVER.find(([re]) => re.test(message))
    return known ? message.replace(known[0], known[1]) : message
  }

  return { lang: pl ? 'pl' : 'en', locale, t, num, count, value, label, moneyText, ago, hour, serverMessage }
}

export function savedLang() {
  try { return localStorage.getItem(LANG_KEY) === 'pl' ? 'pl' : 'en' } catch { return 'en' }
}

export function saveLang(lang) {
  try { localStorage.setItem(LANG_KEY, lang) } catch { /* storage unavailable */ }
}

const I18nContext = createContext(makeI18n('en'))

export const I18nProvider = I18nContext.Provider

export function useI18n() {
  return useContext(I18nContext)
}
