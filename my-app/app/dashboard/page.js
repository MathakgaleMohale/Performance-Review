'use client'

import { useEffect, useState, useRef } from 'react'
import ExcelJS from 'exceljs/dist/exceljs.min.js'
import { supabase } from '@/lib/supabase'
import { ZA_ZM_PROVINCES } from './za_zm_provinces'
import { BW_PROVINCES } from './botswana_provinces'
import CableSizingTool from './CableSizingTool'
import BoqTool from './BoqTool'
import TemplatesTool from './TemplatesTool'
import DocumentLibrary from './DocumentLibrary'
import ProjectsTool from './ProjectsTool'
import DesignPackHost from './DesignPackHost'
import StockTakeTool from './StockTakeTool'
import DownloadsPage from './DownloadsPage'

// Parses semicolon-delimited CSV with quoted multiline fields
function parseCSV(text) {
  const rows = []
  let row = [], field = '', inQuotes = false
  text = text.replace(/^\uFEFF/, '')
  const firstLine = text.slice(0, text.indexOf('\n') >= 0 ? text.indexOf('\n') : text.length)
  const counts = { ';': (firstLine.match(/;/g) || []).length, ',': (firstLine.match(/,/g) || []).length, '\t': (firstLine.match(/\t/g) || []).length }
  const delim = counts[';'] >= counts[','] && counts[';'] >= counts['\t'] ? ';' : (counts['\t'] > counts[','] ? '\t' : ',')
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ }
        else inQuotes = false
      } else field += ch
    } else {
      if (ch === '"') inQuotes = true
      else if (ch === delim) { row.push(field); field = '' }
      else if (ch === '\n') { row.push(field); field = ''; if (row.some(f => f.trim())) rows.push(row); row = [] }
      else if (ch !== '\r') field += ch
    }
  }
  if (field || row.length) { row.push(field); if (row.some(f => f.trim())) rows.push(row) }
  return rows
}

const MONTH_MAP = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 }

function parseMonthYear(raw) {
  const parts = (raw || '').trim().split('-')
  if (parts.length !== 2) return [null, null]
  const m = MONTH_MAP[parts[0].toLowerCase()]
  const y = parts[1].length === 2 ? parseInt('20' + parts[1]) : parseInt(parts[1])
  return m && y ? [m, y] : [null, null]
}

function parseNum(val) {
  const v = (val || '').trim().replace('%', '').replace(',', '.')
  if (!v || v.toLowerCase() === 'null' || v === 'N/A') return null
  const n = parseFloat(v)
  return isNaN(n) ? null : n
}

function cleanStr(val) {
  const v = (val || '').trim()
  return !v || v.toLowerCase() === 'null' || v === 'N/A' ? null : v
}

function rawStr(val) {
  const v = (val ?? '').trim()
  return v === '' ? null : v
}

// Parses a site date that may be DD/MM/YYYY, YYYY/MM/DD (slash, dash or dot
// separated), tolerates 2-digit years, and returns a clean ISO YYYY-MM-DD.
// Anything it can't make sense of (blank, "null", "N/A", month 16, etc.) → null,
// so a single bad date never breaks the whole upload batch.
function parseFlexDate(raw) {
  const s = (raw ?? '').trim()
  if (!s || s.toLowerCase() === 'null' || s.toLowerCase() === 'n/a') return null
  const p = s.split(/[\/\-.]/).map(x => x.trim()).filter(Boolean)
  if (p.length !== 3) return null
  let y, m, d
  if (p[0].length === 4) { y = +p[0]; m = +p[1]; d = +p[2] }          // YYYY/MM/DD
  else { d = +p[0]; m = +p[1]; y = +p[2]; if (p[2].length === 2) y = 2000 + y } // DD/MM/YYYY
  if (!y || !m || !d) return null
  if (m > 12 && d <= 12) { const t = m; m = d; d = t }                // swap if month/day flipped
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

const THEMES = {
  dark: {
    bgBase:    '#222e40',
    bgPanel:   '#2a3950',
    bgPanelAlt:'#253348',
    bgRow:     '#2e3e57',
    bgInput:   '#1f2c3e',
    bgMuted:   '#263448',
    border:    '#3c4f6a',
    borderBright: '#2B7FD4',
    blue:      '#2B7FD4',
    blueBright:'#3d8fe0',
    yellow:    '#F5D000',
    green:     '#7DC242',
    orange:    '#f0a500',
    red:       '#ef4444',
    grey:      '#AFAFAF',
    textPrimary: '#e8f0fb',
    textSecondary:'#9ab4cf',
    textMuted:  '#6b87a5',
    textWhite:  '#ffffff',
    glowBlue:  'rgba(43,127,212,0.15)',
    glowGreen: 'rgba(125,194,66,0.08)',
    glowYellow:'rgba(245,208,0,0.08)',
    isDark: true,
  },
  light: {
    bgBase:    '#f4f7fb',
    bgPanel:   '#ffffff',
    bgPanelAlt:'#ffffff',
    bgRow:     '#eef4fb',
    bgInput:   '#f4f7fb',
    bgMuted:   '#eef2f8',
    border:    '#dbe3ee',
    borderBright: '#2B7FD4',
    blue:      '#1E6FC4',
    blueBright:'#2B7FD4',
    yellow:    '#E8B400',
    green:     '#5FA82E',
    orange:    '#e08600',
    red:       '#d93a3a',
    grey:      '#505050',
    textPrimary: '#1a2a4a',
    textSecondary:'#4a5f7a',
    textMuted:  '#8698ad',
    textWhite:  '#1a2a4a',
    glowBlue:  'rgba(43,127,212,0.10)',
    glowGreen: 'rgba(125,194,66,0.06)',
    glowYellow:'rgba(245,208,0,0.06)',
    isDark: false,
  },
}

const T = { ...THEMES.light }
function applyTheme(name) { Object.assign(T, THEMES[name] || THEMES.light) }

export default function DashboardPage() {
  const [theme, setTheme] = useState('light')
  applyTheme(theme)
  const [sites, setSites] = useState([])
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [activePage, setActivePage] = useState('overview')
  const [searchQuery, setSearchQuery] = useState('')
  const [filterType, setFilterType] = useState('')
  const [filterContract, setFilterContract] = useState('')
  const [filterProvince, setFilterProvince] = useState('')
  const [siteInvestor, setSiteInvestor] = useState('')
  const [filterPowerLimit, setFilterPowerLimit] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [siteSort, setSiteSort] = useState({ key: 'name', dir: 'asc' })
  const [activeInvTab, setActiveInvTab] = useState('all')
  const [provMetric, setProvMetric] = useState('count')
  const [chartReady, setChartReady] = useState(false)
  const [geoReady, setGeoReady] = useState(false)
  const [filterInvestor, setFilterInvestor] = useState('')
  const [filterInstaller, setFilterInstaller] = useState('')
  const [filterOverviewContract, setFilterOverviewContract] = useState('')
  const [perfData, setPerfData] = useState([])
  const [perfLoading, setPerfLoading] = useState(false)
  const [pfFilterInvestor, setPfFilterInvestor] = useState('')
  const [pfFilterDate, setPfFilterDate] = useState('')
  const [pfFilterBand, setPfFilterBand] = useState('')
  const [pfFilterDiscussion, setPfFilterDiscussion] = useState('')
  const [pfSort, setPfSort] = useState({ key: 'date', dir: 'desc' })
  const [spSite, setSpSite] = useState('')
  const [spSearch, setSpSearch] = useState('')
  const [spInvestor, setSpInvestor] = useState('')
  const [spYear, setSpYear] = useState('')
  const [spYearA, setSpYearA] = useState('')
  const [spYearB, setSpYearB] = useState('')
  const [spCommentDate, setSpCommentDate] = useState('')
  const [upPerf, setUpPerf] = useState(null)
  const [upSites, setUpSites] = useState(null)
  const [upComments, setUpComments] = useState(null)
  const [upOg, setUpOg] = useState(null)
  const [repType, setRepType] = useState('install')
  const [engTool, setEngTool] = useState(null)
  const [mobileMore, setMobileMore] = useState(false) // phone "More" sheet
  const [isPhone, setIsPhone] = useState(false)         // ≤ 640 px, kept in sync with the screen width
  const [spPickerOpen, setSpPickerOpen] = useState(false) // Site Performance site list on phones
  const [repShow, setRepShow] = useState(50)             // Reports: cards shown on phones
  const [repInvestor, setRepInvestor] = useState('')
  const [repDate, setRepDate] = useState('')
  const [upMsg, setUpMsg] = useState('')
  const [upBusy, setUpBusy] = useState(false)
  const [ogData, setOgData] = useState([])
  const [ogLoading, setOgLoading] = useState(false)
  const [ogSearch, setOgSearch] = useState('')
  const [ogFilterStatus, setOgFilterStatus] = useState('')
  const [ogInvestor, setOgInvestor] = useState('')
  const [ogSort, setOgSort] = useState({ key: 'shortfall', dir: 'asc' })
  const [ogSelected, setOgSelected] = useState(null)
  const [ogOverview, setOgOverview] = useState(false)
  const [equipment, setEquipment] = useState([])
  const [equipmentLoaded, setEquipmentLoaded] = useState(false)
  const [eqLoading, setEqLoading] = useState(false)
  const [eqSearch, setEqSearch] = useState('')
  const [eqCategory, setEqCategory] = useState('')
  const [eqModal, setEqModal] = useState(null) // { mode: 'add' | 'edit', form, file, saving, error }
  const [eqDeleteId, setEqDeleteId] = useState(null)
  const [eqDeleting, setEqDeleting] = useState(false)
  const chartsRef = useRef({})
  // Live refresh (Supabase Realtime): only reload what has been loaded already
  const perfLoadedRef = useRef(false)
  const ogLoadedRef = useRef(false)
  const [liveStatus, setLiveStatus] = useState('connecting')
  const [liveUpdatedAt, setLiveUpdatedAt] = useState(null)

  const EQUIPMENT_CATEGORIES = ['Inverters', 'PV Modules', 'Batteries', 'Meters', 'Electrical BOS', 'Structural BOS', 'Civil BOS', 'Containers', 'Other Accessories']
  const CURRENCY_SYMBOLS = { ZAR: 'R', USD: '$', EUR: '€', GBP: '£' }

  function formatCost(cost, currency) {
    if (cost == null || cost === '') return '—'
    const sym = CURRENCY_SYMBOLS[currency] || (currency ? `${currency} ` : '')
    return `${sym}${Number(cost).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
  }

  async function loadEquipment() {
    setEqLoading(true)
    const { data, error } = await supabase.from('equipment_inventory').select('*').order('category').order('name')
    if (!error) setEquipment(data || [])
    setEquipmentLoaded(true)
    setEqLoading(false)
  }

  function openAddEquipment() {
    setEqModal({
      mode: 'add',
      form: { category: EQUIPMENT_CATEGORIES[0], name: '', description: '', technical_spec: '', cost: '', currency: 'ZAR' },
      file: null,
      saving: false,
      error: '',
    })
  }

  function openEditEquipment(item) {
    setEqModal({
      mode: 'edit',
      id: item.id,
      form: {
        category: item.category || EQUIPMENT_CATEGORIES[0],
        name: item.name || '',
        description: item.description || '',
        technical_spec: item.technical_spec || '',
        cost: item.cost != null ? String(item.cost) : '',
        currency: item.currency || 'ZAR',
      },
      existingDatasheetUrl: item.datasheet_url || '',
      existingDatasheetFilename: item.datasheet_filename || '',
      file: null,
      saving: false,
      error: '',
    })
  }

  async function saveEquipment() {
    if (!eqModal) return
    const f = eqModal.form
    if (!f.name.trim()) {
      setEqModal(m => ({ ...m, error: 'Equipment name is required.' }))
      return
    }
    setEqModal(m => ({ ...m, saving: true, error: '' }))

    let datasheet_url = eqModal.existingDatasheetUrl || null
    let datasheet_filename = eqModal.existingDatasheetFilename || null

    if (eqModal.file) {
      const safeName = eqModal.file.name.replace(/[^a-zA-Z0-9.\-_]/g, '_')
      const path = `${Date.now()}-${safeName}`
      const { error: upErr } = await supabase.storage.from('equipment-datasheets').upload(path, eqModal.file, { upsert: false })
      if (upErr) {
        setEqModal(m => ({ ...m, saving: false, error: `Datasheet upload failed: ${upErr.message}` }))
        return
      }
      const { data: pub } = supabase.storage.from('equipment-datasheets').getPublicUrl(path)
      datasheet_url = pub?.publicUrl || null
      datasheet_filename = eqModal.file.name
    }

    const payload = {
      category: f.category,
      name: f.name.trim(),
      description: f.description.trim() || null,
      technical_spec: f.technical_spec.trim() || null,
      cost: f.cost !== '' ? Number(f.cost) : null,
      currency: f.currency || 'ZAR',
      datasheet_url,
      datasheet_filename,
    }

    let error
    if (eqModal.mode === 'add') {
      ;({ error } = await supabase.from('equipment_inventory').insert([payload]))
    } else {
      ;({ error } = await supabase.from('equipment_inventory').update(payload).eq('id', eqModal.id))
    }

    if (error) {
      setEqModal(m => ({ ...m, saving: false, error: error.message }))
      return
    }
    setEqModal(null)
    loadEquipment()
  }

  async function deleteEquipment(item) {
    setEqDeleting(true)
    await supabase.from('equipment_inventory').delete().eq('id', item.id)
    if (item.datasheet_url && item.datasheet_url.includes('/equipment-datasheets/')) {
      const path = item.datasheet_url.split('/equipment-datasheets/')[1]
      if (path) await supabase.storage.from('equipment-datasheets').remove([decodeURIComponent(path)])
    }
    setEqDeleting(false)
    setEqDeleteId(null)
    loadEquipment()
  }

  useEffect(() => {
    function loadGeo() {
      if (window.ChartGeo && window._zaFeatures) { setGeoReady(true); return }
      const geoScript = document.createElement('script')
      geoScript.src = 'https://cdn.jsdelivr.net/npm/chartjs-chart-geo@4.3.4/build/index.umd.min.js'
      geoScript.onload = async () => {
        try {
          const features = [...ZA_ZM_PROVINCES.features, ...BW_PROVINCES]
          if (!features || features.length === 0) throw new Error('No geo data available')
          window._zaFeatures = features
          setGeoReady(true)
        } catch (e) { console.error('Geo map data failed to load, falling back to bar chart', e) }
      }
      document.head.appendChild(geoScript)
    }
    if (window.Chart) { setChartReady(true); loadGeo(); return }
    const script = document.createElement('script')
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.js'
    script.onload = () => { setChartReady(true); loadGeo() }
    document.head.appendChild(script)
  }, [])

  useEffect(() => {
    async function loadData() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { window.location.href = '/login'; return }
      const { data: profile } = await supabase.from('users').select('*').eq('id', user.id).single()
      if (profile?.role !== 'employee') { window.location.href = '/login'; return }
      setUser({ ...user, ...profile })
      const { data: sitesData } = await supabase.from('sites').select('*').order('name')
      setSites(sitesData || [])
      setLoading(false)
    }
    loadData()
  }, [])

  useEffect(() => {
    if ((activePage === 'performance' || activePage === 'siteperf' || activePage === 'report' || activePage === 'offtake') && perfData.length === 0) {
      loadPerformance()
    }
  }, [activePage])

  useEffect(() => {
    if (activePage === 'offtake' && ogData.length === 0) {
      loadOfftake()
    }
  }, [activePage])

  useEffect(() => {
    if (activePage === 'engineering' && (engTool === 'inventory' || engTool === 'boq') && !equipmentLoaded) {
      loadEquipment()
    }
  }, [activePage, engTool])

  async function loadOfftake(opts = {}) {
    if (!opts.silent) setOgLoading(true)
    const { data, error } = await supabase
      .from('offtake_guarantees')
      .select('*')
      .order('site_name')
    if (error) console.error('Failed to load offtake guarantees', error)
    if (error && opts.silent) return
    ogLoadedRef.current = true
    setOgData(data || [])
    setOgLoading(false)
  }

  async function loadPerformance(opts = {}) {
    if (!opts.silent) setPerfLoading(true)
    let allData = []
    let from = 0
    const batchSize = 1000
    while (true) {
      const { data, error } = await supabase
        .from('performance')
        .select('*')
        .order('year', { ascending: false })
        .order('month', { ascending: false })
        .order('site_name', { ascending: true }) // tie-breaker: without it Postgres can repeat/skip rows between pages
        .range(from, from + batchSize - 1)
      if (error || !data || data.length === 0) break
      allData = [...allData, ...data]
      if (data.length < batchSize) break
      from += batchSize
    }
    // Safety net: drop any row that came back twice (same site + month + year)
    const seen = new Set()
    allData = allData.filter(p => {
      const k = `${(p.site_name || '').trim().toLowerCase()}|${parseInt(p.year)}|${parseInt(p.month)}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    if (opts.silent && allData.length === 0) return allData // keep what is on screen if the reload failed
    perfLoadedRef.current = true
    setPerfData(allData)
    setPerfLoading(false)
    return allData
  }

  // ── Live refresh: when Data.xlsx is synced (or anyone uploads), Supabase Realtime
  // notifies every open dashboard and the changed tables are reloaded quietly.
  useEffect(() => {
    if (!user?.id) return
    const timers = {}
    const later = (key, fn) => { clearTimeout(timers[key]); timers[key] = setTimeout(fn, 2000) }
    const channel = supabase
      .channel('live-portfolio-data')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sites' }, () => later('sites', async () => {
        const { data, error } = await supabase.from('sites').select('*').order('name')
        if (!error && data) { setSites(data); setLiveUpdatedAt(new Date()) }
      }))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'performance' }, () => later('perf', async () => {
        if (!perfLoadedRef.current) return
        await loadPerformance({ silent: true })
        setLiveUpdatedAt(new Date())
      }))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'offtake_guarantees' }, () => later('og', async () => {
        if (!ogLoadedRef.current) return
        await loadOfftake({ silent: true })
        setLiveUpdatedAt(new Date())
      }))
      .subscribe(status => setLiveStatus(status === 'SUBSCRIBED' ? 'live' : status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' ? 'offline' : 'connecting'))
    return () => { Object.values(timers).forEach(clearTimeout); supabase.removeChannel(channel) }
  }, [user?.id])

  useEffect(() => {
    if (!loading && sites.length > 0 && chartReady && activePage === 'overview') {
      setTimeout(() => buildCharts(filteredOverview), 100)
    }
  }, [loading, sites, activePage, chartReady, geoReady, filterInvestor, filterInstaller, filterOverviewContract, theme, provMetric])

  useEffect(() => {
    if (activePage === 'investor' && chartReady) setTimeout(() => buildCharts(invSites), 100)
  }, [activePage, activeInvTab, chartReady])

  useEffect(() => {
    if (activePage === 'performance' && chartReady && perfData.length > 0) {
      setTimeout(() => buildPerfCharts(filteredPerf), 100)
    }
  }, [activePage, chartReady, perfData, pfFilterInvestor, pfFilterDate, pfFilterBand, pfFilterDiscussion, theme])

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(max-width: 640px)')
    const on = () => setIsPhone(mq.matches)
    on()
    mq.addEventListener ? mq.addEventListener('change', on) : mq.addListener(on)
    return () => { mq.removeEventListener ? mq.removeEventListener('change', on) : mq.removeListener(on) }
  }, [])
  useEffect(() => { setRepShow(50) }, [repType, repInvestor, repDate])

  // Phones: start each page/tool at the top and close the More sheet
  useEffect(() => {
    setMobileMore(false)
    if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)').matches) window.scrollTo(0, 0)
  }, [activePage, engTool])

  function signOut() { supabase.auth.signOut().then(() => { window.location.href = '/login' }) }

  const slug = (s) => (s || '').toString().trim().replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'All'

  // Fetches the Sosimple logo once and caches it so every export reuses the
  // same bytes instead of re-fetching per download.
  async function getLogoBuffer() {
    if (getLogoBuffer._cache) return getLogoBuffer._cache
    const res = await fetch('/sosimple-icon.png')
    getLogoBuffer._cache = await res.arrayBuffer()
    return getLogoBuffer._cache
  }

  function autoWidths(headers, rows) {
    return headers.map((h, i) => {
      const maxLen = Math.max(h.length, ...rows.map(r => (r[i] == null ? 0 : String(r[i]).length)))
      return Math.min(Math.max(maxLen + 2, 10), 48)
    })
  }

  // Builds one branded worksheet: Sosimple logo top-left, bold blue company
  // name + green tagline, right-aligned meta lines (generated date, filters),
  // then a solid-blue bold header row and zebra-striped data rows beneath it.
  function addBrandedSheet(workbook, logoImageId, { sheetName, metaLines, headers, dataRows }) {
    const ws = workbook.addWorksheet(sheetName.slice(0, 31))
    const widths = autoWidths(headers, dataRows)
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w })

    ws.addImage(logoImageId, { tl: { col: 0, row: 0 }, ext: { width: 62, height: 70 } })
    ws.getRow(1).height = 20
    ws.getRow(2).height = 16

    const titleCell = ws.getCell(1, 3)
    titleCell.value = 'Sosimple Energy'
    titleCell.font = { bold: true, size: 15, color: { argb: 'FF2B7FD4' } }

    const taglineCell = ws.getCell(2, 3)
    taglineCell.value = 'Cheap energy. Clean business.'
    taglineCell.font = { bold: true, size: 9, color: { argb: 'FF7DC242' } }

    const lastCol = Math.max(headers.length, 6)
    metaLines.forEach((line, i) => {
      const cell = ws.getCell(i + 1, lastCol)
      cell.value = line
      cell.font = { size: 8, color: { argb: 'FF8A9AAE' } }
      cell.alignment = { horizontal: 'right' }
    })

    const headerRowIdx = 4
    headers.forEach((h, i) => {
      const cell = ws.getCell(headerRowIdx, i + 1)
      cell.value = h
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2B7FD4' } }
      cell.alignment = { vertical: 'middle', wrapText: true }
    })

    dataRows.forEach((rowArr, idx) => {
      const r = headerRowIdx + 1 + idx
      rowArr.forEach((val, i) => {
        const cell = ws.getCell(r, i + 1)
        cell.value = val ?? ''
        if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7FAFD' } }
      })
    })

    ws.views = [{ state: 'frozen', ySplit: headerRowIdx }]
    return ws
  }

  async function downloadWorkbook(workbook, fileName) {
    const buffer = await workbook.xlsx.writeBuffer()
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const genDateStr = () => new Date().toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })

  // Renders a Chart.js chart on an offscreen canvas (reusing the Chart.js
  // instance already loaded for the dashboard) and returns a PNG data URL.
  // Resolves to null if Chart.js isn't available, so the export still works.
  function renderChartImage({ type, data, options, width = 640, height = 320 }) {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !window.Chart) { resolve(null); return }
      try {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const chart = new window.Chart(canvas.getContext('2d'), {
          type, data, options: { ...options, responsive: false, animation: false },
        })
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const url = canvas.toDataURL('image/png')
          chart.destroy()
          resolve(url)
        }))
      } catch (e) { console.error('Chart render failed', e); resolve(null) }
    })
  }

  // Branded 2-sheet workbook for one site: "Overview" (technical info +
  // cumulative totals + two charts) and "Monthly History" (every month in the
  // operating window, oldest → newest, with running cumulative columns).
  async function exportSiteExcel(siteName) {
    const key = (siteName || '').trim().toLowerCase()
    if (!key) return
    // Performance data only loads on the performance pages, so fetch it here
    // if the user exports from All Sites before visiting those pages.
    const allPerf = perfData.length > 0 ? perfData : (await loadPerformance()) || []
    const site = sites.find(s => s.name?.trim().toLowerCase() === key)
    let recs = [...allPerf.filter(p => p.site_name?.trim().toLowerCase() === key)]
      .sort((a, b) => (parseInt(a.year) - parseInt(b.year)) || (parseInt(a.month) - parseInt(b.month)))

    // Restrict to the operating window: commissioning month (or, if no
    // commissioned_date is on file, the first month with a measured value)
    // through the current month.
    const now = new Date()
    const curKey = now.getFullYear() * 100 + (now.getMonth() + 1)
    let startKey = null
    if (site?.commissioned_date) {
      const c = new Date(site.commissioned_date)
      if (!isNaN(c)) startKey = c.getFullYear() * 100 + (c.getMonth() + 1)
    }
    if (startKey == null) {
      const firstMeasured = recs.find(p => p.kwh_produced != null)
      if (firstMeasured) startKey = parseInt(firstMeasured.year) * 100 + parseInt(firstMeasured.month)
    }
    recs = recs.filter(p => {
      const k = parseInt(p.year) * 100 + parseInt(p.month)
      return (startKey == null || k >= startKey) && k <= curKey
    })

    if (!site && recs.length === 0) { alert(`No data found for "${siteName}".`); return }

    const totMeas = recs.reduce((s, p) => s + (p.kwh_produced || 0), 0)
    const totExp = recs.reduce((s, p) => s + (p.expected_kwh || 0), 0)
    const delta = totExp > 0 ? +(((totMeas - totExp) / totExp) * 100).toFixed(1) : ''
    const perfVals = recs.filter(p => p.performance_pct != null)
    const avgPerf = perfVals.length > 0 ? +(perfVals.reduce((s, p) => s + p.performance_pct, 0) / perfVals.length).toFixed(1) : ''
    const firstPeriod = recs.length > 0 ? fmtDate(recs[0].month, recs[0].year) : ''
    const lastPeriod = recs.length > 0 ? fmtDate(recs[recs.length - 1].month, recs[recs.length - 1].year) : ''

    const overviewHeaders = ['Site Name', 'Investor', 'Province', 'Location', 'Capacity (kWp)', 'BESS (kWh)', 'Contract', 'Business Type', 'Installer', 'Commissioned', 'Status', 'Records (months)', 'First Period', 'Last Period', 'Cumulative Measured kWh', 'Cumulative Expected kWh', 'Cumulative Delta %', 'Average Performance %']
    const overviewRows = [[
      site?.name || siteName, site?.investment_party || '', site?.province || '', site?.location || '',
      site?.capacity_kw != null ? site.capacity_kw : '', site?.battery_size_wh > 0 ? +(site.battery_size_wh / 1000).toFixed(2) : '',
      site?.system_type || '', site?.business_type || '', site?.installer_name || '', site?.commissioned_date || '', site?.status || '',
      recs.length, firstPeriod, lastPeriod, totMeas, totExp, delta, avgPerf,
    ]]

    let cumMeas = 0, cumExp = 0
    const periods = [], measSeries = [], expSeries = [], cumMeasSeries = [], cumExpSeries = []
    const monthlyHeaders = ['Period', 'Measured kWh', 'Expected kWh', 'Delta %', 'Performance %', 'PF Band', 'Availability', 'Downtime (days)', 'Cause of Downtime', 'Technical Events', 'Energy Impact', 'Other Comments', 'Cumulative Measured kWh', 'Cumulative Expected kWh']
    const monthlyRows = recs.length > 0 ? recs.map(p => {
      cumMeas += p.kwh_produced || 0
      cumExp += p.expected_kwh || 0
      periods.push(fmtDate(p.month, p.year))
      measSeries.push(p.kwh_produced || 0)
      expSeries.push(p.expected_kwh || 0)
      cumMeasSeries.push(cumMeas)
      cumExpSeries.push(cumExp)
      const d = (p.kwh_produced != null && p.expected_kwh) ? +(((p.kwh_produced - p.expected_kwh) / p.expected_kwh) * 100).toFixed(1) : ''
      return [
        fmtDate(p.month, p.year), p.kwh_produced != null ? p.kwh_produced : '', p.expected_kwh != null ? p.expected_kwh : '', d,
        p.performance_pct != null ? p.performance_pct : '', p.pf_band || '', p.availability || '', p.downtime_days || '',
        p.cause_of_downtime || '', p.technical_events || '', p.energy_impact || '', p.other_comments || p.comment || '',
        cumMeas, cumExp,
      ]
    }) : [['No performance data recorded', '', '', '', '', '', '', '', '', '', '', '', '', '']]

    const logoBuf = await getLogoBuffer()
    const workbook = new ExcelJS.Workbook()
    workbook.creator = 'Sosimple Energy'
    const logoId = workbook.addImage({ buffer: logoBuf, extension: 'png' })
    const meta = [`Generated: ${genDateStr()}`, `Site: ${site?.name || siteName}`]
    const overviewWs = addBrandedSheet(workbook, logoId, { sheetName: 'Overview', metaLines: meta, headers: overviewHeaders, dataRows: overviewRows })
    addBrandedSheet(workbook, logoId, { sheetName: 'Monthly History', metaLines: meta, headers: monthlyHeaders, dataRows: monthlyRows })

    if (periods.length > 0) {
      const [barImg, lineImg] = await Promise.all([
        renderChartImage({
          type: 'bar',
          data: { labels: periods, datasets: [
            { label: 'Measured (kWh)', data: measSeries, backgroundColor: '#2B7FD4' },
            { label: 'Expected (kWh)', data: expSeries, backgroundColor: '#8a9aae' },
          ] },
          options: { plugins: { title: { display: true, text: 'Monthly Measured vs Expected (kWh)', font: { size: 14 } }, legend: { position: 'top' } } },
        }),
        renderChartImage({
          type: 'line',
          data: { labels: periods, datasets: [
            { label: 'Cumulative Measured (kWh)', data: cumMeasSeries, borderColor: '#2B7FD4', backgroundColor: '#2B7FD4', fill: false, tension: 0.15 },
            { label: 'Cumulative Expected (kWh)', data: cumExpSeries, borderColor: '#7DC242', backgroundColor: '#7DC242', fill: false, tension: 0.15 },
          ] },
          options: { plugins: { title: { display: true, text: 'Cumulative Measured vs Expected (kWh)', font: { size: 14 } }, legend: { position: 'top' } } },
        }),
      ])
      const chartStartRow = 4 + overviewRows.length + 2
      if (barImg) {
        const barId = workbook.addImage({ base64: barImg, extension: 'png' })
        overviewWs.addImage(barId, { tl: { col: 0, row: chartStartRow }, ext: { width: 480, height: 240 } })
      }
      if (lineImg) {
        const lineId = workbook.addImage({ base64: lineImg, extension: 'png' })
        overviewWs.addImage(lineId, { tl: { col: 0, row: chartStartRow + 14 }, ext: { width: 480, height: 240 } })
      }
    }

    await downloadWorkbook(workbook, `Sosimple_SiteReport_${slug(site?.name || siteName)}.xlsx`)
  }

  async function exportInstallExcel() {
    const rSites = sites.filter(s => !repInvestor || s.investment_party === repInvestor)
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    if (rSites.length === 0) { alert('Nothing to export for the current filters.'); return }

    const totCap = rSites.reduce((s, x) => s + (x.capacity_kw || 0), 0)
    const totBess = rSites.reduce((s, x) => s + (x.battery_size_wh || 0), 0)
    const active = rSites.filter(s => s.status === 'active').length
    const ppa = rSites.filter(s => s.system_type === 'PPA').length
    const rto = rSites.filter(s => s.system_type === 'RTO').length

    const summaryHeaders = ['Investment Party', 'Total Sites', 'Active', 'Capacity (MWp)', 'BESS (MWh)', 'PPA Sites', 'RTO Sites']
    const summaryRows = [[repInvestor || 'All investment parties', rSites.length, active, +(totCap / 1000).toFixed(2), +(totBess / 1000000).toFixed(2), ppa, rto]]

    const detailHeaders = ['Site Name', 'Capacity (kWp)', 'PV Inverter (kW)', 'BESS (kWh)', 'Battery', 'Battery Inverter Size', 'Generator', 'Genset Kit', 'Country', 'Province', 'Location', 'Meter', 'Contract', 'Business Type', 'Operational Status', 'Sales Type', 'Investor', 'Project #', 'Commissioned', 'Installer', 'Platform', 'Offtake Guarantee', 'Age (yrs)', 'Soiling', 'Shading', 'Power Limit', 'Status']
    const detailRows = rSites.map(s => [
      s.name || '', s.capacity_kw != null ? s.capacity_kw : '', s.pv_inverter_kw != null ? s.pv_inverter_kw : '',
      s.battery_size_wh > 0 ? +(s.battery_size_wh / 1000).toFixed(2) : '', s.inverter_brand || '', s.battery_inverter_size || '',
      s.generator_size || '', s.genset_setpoint_kit || '', s.country || '', s.province || '', s.location || '', s.meter || '',
      s.system_type || '', s.business_type || '', s.operational_status || '', s.sales_type || '', s.investment_party || '',
      s.project_number || '', s.commissioned_date || '', s.installer_name || '', s.platform || '', s.offtake_guarantee || '',
      s.age_years != null ? s.age_years : '', s.soiling_intensity || '', s.shading || '', s.power_limit || '', s.status || '',
    ])

    const logoBuf = await getLogoBuffer()
    const workbook = new ExcelJS.Workbook()
    workbook.creator = 'Sosimple Energy'
    const logoId = workbook.addImage({ buffer: logoBuf, extension: 'png' })
    const meta = [`Generated: ${genDateStr()}`, `Investment Party: ${repInvestor || 'All investment parties'}`]
    addBrandedSheet(workbook, logoId, { sheetName: 'Summary', metaLines: meta, headers: summaryHeaders, dataRows: summaryRows })
    addBrandedSheet(workbook, logoId, { sheetName: 'Installations', metaLines: meta, headers: detailHeaders, dataRows: detailRows })
    await downloadWorkbook(workbook, `Sosimple_InstallationOverview_${slug(repInvestor)}.xlsx`)
  }

  async function exportPerfExcel() {
    const filtered = perfData.filter(p => {
      const mI = !repInvestor || getInvestor(p) === repInvestor
      const mD = !repDate || dateKey(p) === repDate
      return mI && mD
    })
    if (filtered.length === 0) { alert('Nothing to export for the current filters.'); return }

    const sorted = [...filtered].sort((a, b) => (parseInt(b.year) - parseInt(a.year)) || (parseInt(b.month) - parseInt(a.month)) || (a.site_name || '').localeCompare(b.site_name || ''))
    const period = repDate ? (() => { const [y, m] = repDate.split('-'); return `${monthNames[parseInt(m)-1]}-${y.slice(2)}` })() : 'AllPeriods'

    const totMeas = filtered.reduce((s, p) => s + (p.kwh_produced || 0), 0)
    const totExp = filtered.reduce((s, p) => s + (p.expected_kwh || 0), 0)
    const delta = totExp > 0 ? +(((totMeas - totExp) / totExp) * 100).toFixed(1) : ''
    const bandExp = filtered.filter(p => (p.pf_band || '').trim() === 'Expected').length
    const bandMod = filtered.filter(p => (p.pf_band || '').trim() === 'Moderate').length
    const bandPoor = filtered.filter(p => (p.pf_band || '').trim() === 'Poor').length

    const summaryHeaders = ['Investment Party', 'Period', 'Records', 'Measured kWh', 'Expected kWh', 'Delta %', 'Expected Band', 'Moderate Band', 'Poor Band']
    const summaryRows = [[repInvestor || 'All investment parties', repDate ? period : 'All periods', filtered.length, totMeas, totExp, delta, bandExp, bandMod, bandPoor]]

    const detailHeaders = ['Site Name', 'Investor', 'Period', 'Measured kWh', 'Expected kWh', 'Delta %', 'Performance %', 'PF Band', 'Availability', 'Downtime (days)', 'Cause of Downtime', 'Technical Events', 'Energy Impact', 'Other Comments']
    const detailRows = sorted.map(p => {
      const d = (p.kwh_produced != null && p.expected_kwh) ? +(((p.kwh_produced - p.expected_kwh) / p.expected_kwh) * 100).toFixed(1) : ''
      return [
        p.site_name || '', getInvestor(p) || '', fmtDate(p.month, p.year), p.kwh_produced != null ? p.kwh_produced : '',
        p.expected_kwh != null ? p.expected_kwh : '', d, p.performance_pct != null ? p.performance_pct : '', p.pf_band || '',
        p.availability || '', p.downtime_days || '', p.cause_of_downtime || '', p.technical_events || '', p.energy_impact || '',
        p.other_comments || p.comment || '',
      ]
    })

    const logoBuf = await getLogoBuffer()
    const workbook = new ExcelJS.Workbook()
    workbook.creator = 'Sosimple Energy'
    const logoId = workbook.addImage({ buffer: logoBuf, extension: 'png' })
    const meta = [`Generated: ${genDateStr()}`, `Investment Party: ${repInvestor || 'All investment parties'}`, `Period: ${repDate ? period : 'All periods'}`]
    addBrandedSheet(workbook, logoId, { sheetName: 'Summary', metaLines: meta, headers: summaryHeaders, dataRows: summaryRows })
    addBrandedSheet(workbook, logoId, { sheetName: 'Performance', metaLines: meta, headers: detailHeaders, dataRows: detailRows })
    await downloadWorkbook(workbook, `Sosimple_SitePerformance_${slug(repInvestor)}_${slug(period)}.xlsx`)
  }

  const investors = [...new Set(sites.map(s => s.investment_party).filter(Boolean))].sort()
  const installers = [...new Set(sites.map(s => s.installer_name).filter(Boolean))].sort()

  function siteAge(site) {
    if (site?.commissioned_date) {
      const c = new Date(site.commissioned_date)
      if (!isNaN(c)) {
        const yrs = (Date.now() - c.getTime()) / (1000 * 60 * 60 * 24 * 365.25)
        if (yrs >= 0) return yrs
      }
    }
    if (site?.age_years != null && !isNaN(parseFloat(site.age_years))) return parseFloat(site.age_years)
    return null
  }
  function fmtAge(site) {
    const a = siteAge(site)
    if (a == null) return '—'
    if (a < 1) {
      const months = Math.max(0, Math.round(a * 12))
      return months <= 0 ? '<1 mo' : `${months} mo`
    }
    return `${a.toFixed(1)} yr`
  }
  const activeSites = sites.filter(s => s.status === 'active')
  const totalCap = activeSites.reduce((sum, s) => sum + (s.capacity_kw || 0), 0)
  const ppaCount = sites.filter(s => s.system_type === 'PPA').length
  const rtoCount = sites.filter(s => s.system_type === 'RTO').length
  const totalBessWh = sites.reduce((sum, s) => sum + (s.battery_size_wh || 0), 0)
  const totalBessMwh = (totalBessWh / 1000000).toFixed(2)

  const filteredOverview = sites.filter(s => {
    const mI = !filterInvestor || s.investment_party === filterInvestor
    const mIn = !filterInstaller || s.installer_name === filterInstaller
    const mC = !filterOverviewContract || s.system_type === filterOverviewContract
    return mI && mIn && mC
  })

  const filteredSites = sites.filter(s => {
    const q = searchQuery.toLowerCase()
    const matchQ = !q || s.name?.toLowerCase().includes(q) || s.location?.toLowerCase().includes(q)
    const matchType = !filterType || s.business_type === filterType
    const matchContract = !filterContract || s.system_type === filterContract
    const matchProvince = !filterProvince || s.province === filterProvince
    const matchInvestor = !siteInvestor || s.investment_party === siteInvestor
    const matchPower = !filterPowerLimit || s.power_limit === filterPowerLimit
    const matchStatus = !filterStatus || s.status === filterStatus
    return matchQ && matchType && matchContract && matchProvince && matchInvestor && matchPower && matchStatus
  }).sort((a, b) => {
    const dir = siteSort.dir === 'asc' ? 1 : -1
    const val = (s) => {
      switch (siteSort.key) {
        case 'name': return (s.name || '').toLowerCase()
        case 'province': return (s.province || '').toLowerCase()
        case 'capacity': return s.capacity_kw != null ? parseFloat(s.capacity_kw) : null
        case 'bess': return s.battery_size_wh != null ? parseFloat(s.battery_size_wh) : null
        case 'type': return (s.business_type || '').toLowerCase()
        case 'contract': return (s.system_type || '').toLowerCase()
        case 'investor': return (s.investment_party || '').toLowerCase()
        case 'age': return siteAge(s)
        case 'power': return (s.power_limit || '').toLowerCase()
        case 'soiling': return (s.soiling_intensity || '').toLowerCase()
        case 'shading': return (s.shading || '').toLowerCase()
        case 'status': return (s.status || '').toLowerCase()
        default: return ''
      }
    }
    const va = val(a), vb = val(b)
    if (va == null && vb == null) return 0
    if (va == null) return 1
    if (vb == null) return -1
    if (va < vb) return -1 * dir
    if (va > vb) return 1 * dir
    return 0
  })

  function toggleSiteSort(key) {
    setSiteSort(s => s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' })
  }
  const siteProvinces = [...new Set(sites.map(s => s.province).filter(Boolean))].sort()
  const sitePowerLimits = [...new Set(sites.map(s => s.power_limit).filter(Boolean))].sort()
  const sitesInvestorList = [...new Set(sites.map(s => s.investment_party).filter(Boolean))].sort()

  const invSites = activeInvTab === 'all' ? sites : sites.filter(s => s.investment_party === activeInvTab)

  useEffect(() => {
    let t
    const onResize = () => {
      clearTimeout(t)
      t = setTimeout(() => {
        if (loading || !chartReady) return
        if (activePage === 'overview') buildCharts(filteredOverview)
        else if (activePage === 'investor') buildCharts(invSites)
      }, 250)
    }
    window.addEventListener('resize', onResize)
    return () => { window.removeEventListener('resize', onResize); clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, chartReady, activePage, sites, activeInvTab, filterInvestor, filterInstaller, filterOverviewContract])

  const dateKey = (p) => `${parseInt(p.year)}-${String(parseInt(p.month)).padStart(2, '0')}`
  const perfDates = [...new Set(perfData.map(p => dateKey(p)))].sort().reverse()

  function getInvestor(p) {
    const site = sites.find(s => (p.site_id && s.id === p.site_id) || s.name?.trim().toLowerCase() === p.site_name?.trim().toLowerCase())
    return site?.investment_party || ''
  }

  // Robust truth test for the "discussion" flag — handles boolean true, or the
  // string/number forms a database or CSV can produce ("YES", "true", "t", 1, …).
  const isDiscuss = (p) => {
    const v = p == null ? null : p.discussion
    if (v === true) return true
    if (typeof v === 'number') return v === 1
    if (typeof v === 'string') return ['yes', 'true', 't', 'y', '1'].includes(v.trim().toLowerCase())
    return false
  }

  const filteredPerf = perfData.filter(p => {
    const mI = !pfFilterInvestor || getInvestor(p) === pfFilterInvestor
    const mD = !pfFilterDate || dateKey(p) === pfFilterDate
    const mB = !pfFilterBand || (p.pf_band || '').trim() === pfFilterBand
    const mDisc = !pfFilterDiscussion || (pfFilterDiscussion === 'yes' ? isDiscuss(p) : !isDiscuss(p))
    return mI && mD && mB && mDisc
  })

  const sortedPerf = [...filteredPerf].sort((a, b) => {
    const dir = pfSort.dir === 'asc' ? 1 : -1
    const val = (p) => {
      switch (pfSort.key) {
        case 'site': return (p.site_name || '').toLowerCase()
        case 'investor': return (getInvestor(p) || '').toLowerCase()
        case 'date': return parseInt(p.year) * 100 + parseInt(p.month)
        case 'measured': return p.kwh_produced != null ? parseFloat(p.kwh_produced) : null
        case 'expected': return p.expected_kwh != null ? parseFloat(p.expected_kwh) : null
        case 'perf': return p.performance_pct != null ? parseFloat(p.performance_pct) : null
        case 'band': return (p.pf_band || '').toLowerCase()
        case 'discussion': return isDiscuss(p) ? 1 : 0
        default: return 0
      }
    }
    const va = val(a), vb = val(b)
    if (va == null && vb == null) return 0
    if (va == null) return 1
    if (vb == null) return -1
    if (va < vb) return -1 * dir
    if (va > vb) return 1 * dir
    return 0
  })

  function togglePfSort(key) {
    setPfSort(s => s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'site' || key === 'investor' || key === 'band' ? 'asc' : 'desc' })
  }

  const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  function fmtDate(month, year) { return `${monthNames[parseInt(month)-1]}-${String(parseInt(year)).slice(2)}` }

  const ogInvestorFor = (name) => sites.find(s => s.name?.trim().toLowerCase() === (name || '').trim().toLowerCase())?.investment_party || null
  const ogInvestorList = [...new Set(sites.map(s => s.investment_party).filter(Boolean))].sort()
  const filteredOG = ogData.filter(g => {
    const q = ogSearch.toLowerCase()
    const mQ = !q || g.site_name?.toLowerCase().includes(q)
    const meeting = (g.shortfall_kwh ?? 0) >= 0
    const mS = !ogFilterStatus || (ogFilterStatus === 'meeting' ? meeting : !meeting)
    const mI = !ogInvestor || ogInvestorFor(g.site_name) === ogInvestor
    return mQ && mS && mI
  })

  const sortedOG = [...filteredOG].sort((a, b) => {
    const dir = ogSort.dir === 'asc' ? 1 : -1
    const val = (g) => {
      switch (ogSort.key) {
        case 'site': return (g.site_name || '').toLowerCase()
        case 'util': return g.expected_utilisation != null ? parseFloat(g.expected_utilisation) : null
        case 'degradation': return g.og_age != null ? parseFloat(g.og_age) : (g.degradation != null ? parseFloat(g.degradation) : null)
        case 'asbuilt': return g.as_built_kwh != null ? parseFloat(g.as_built_kwh) : null
        case 'guaranteed': return g.correct_kwh != null ? parseFloat(g.correct_kwh) : null
        case 'unavail': return g.unavailability_kwh != null ? parseFloat(g.unavailability_kwh) : null
        case 'actual': return g.actual_kwh != null ? parseFloat(g.actual_kwh) : null
        case 'achievement': return g.correct_kwh > 0 && g.actual_kwh != null ? g.actual_kwh / g.correct_kwh : null
        case 'shortfall': return g.shortfall_kwh != null ? parseFloat(g.shortfall_kwh) : null
        default: return 0
      }
    }
    const va = val(a), vb = val(b)
    if (va == null && vb == null) return 0
    if (va == null) return 1
    if (vb == null) return -1
    if (va < vb) return -1 * dir
    if (va > vb) return 1 * dir
    return 0
  })

  function toggleOgSort(key) {
    setOgSort(s => s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'site' ? 'asc' : key === 'shortfall' ? 'asc' : 'desc' })
  }

  const ogTotGuaranteed = filteredOG.reduce((s, g) => s + (g.correct_kwh || 0), 0)
  const ogTotActual = filteredOG.reduce((s, g) => s + (g.actual_kwh || 0), 0)
  const ogTotShortfall = filteredOG.reduce((s, g) => s + (g.shortfall_kwh || 0), 0)
  const ogMeetingCount = filteredOG.filter(g => (g.shortfall_kwh ?? 0) >= 0).length
  const ogAchievement = ogTotGuaranteed > 0 ? ((ogTotActual / ogTotGuaranteed) * 100).toFixed(1) : '—'

  const OG_PERIOD = Array.from({ length: 12 }, (_, i) => {
    const m = ((6 + i) % 12) + 1
    return { m, y: m >= 7 ? 2025 : 2026 }
  })

  function ogMonthlyRows(siteName) {
    const key = (siteName || '').trim().toLowerCase()
    return OG_PERIOD.map(({ m, y }) => {
      const rec = perfData.find(p => p.site_name?.trim().toLowerCase() === key && parseInt(p.month) === m && parseInt(p.year) === y)
      return { m, y, measured: rec?.kwh_produced ?? null, expected: rec?.expected_kwh ?? null,
        availability: rec?.availability ?? null, downtime_days: rec?.downtime_days ?? null,
        cause: rec?.cause_of_downtime ?? null, technical: rec?.technical_events ?? null,
        energy_impact: rec?.energy_impact ?? null, other: rec?.other_comments ?? null,
        comment: rec?.comment ?? null }
    })
  }

  const fmtMWh = (kwh) => kwh != null ? `${(kwh / 1000).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MWh` : '—'
  const fmtKWh = (kwh) => kwh != null ? `${Math.round(kwh).toLocaleString()} kWh` : '—'

  const hasCommentData = (p) => !!(p && (p.availability || p.downtime_days != null || p.cause_of_downtime || p.technical_events || p.energy_impact || p.other_comments || p.comment))
  const COMMENT_FIELDS = [
    { key: 'availability', label: 'Availability' },
    { key: 'downtime_days', label: 'Downtime (days)' },
    { key: 'cause_of_downtime', label: 'Cause of Downtime' },
    { key: 'technical_events', label: 'Technical Events' },
    { key: 'energy_impact', label: 'Energy Impact' },
    { key: 'other_comments', label: 'Other Comments' },
  ]

  function ogStatusBadge(g) {
    const meeting = (g.shortfall_kwh ?? 0) >= 0
    return (
      <span style={{
        display: 'inline-block', padding: '2px 8px', borderRadius: '4px', fontSize: '10px', fontWeight: 700, letterSpacing: '0.3px', textTransform: 'uppercase',
        background: 'transparent',
        color: meeting ? '#3a7a2e' : '#a83a3a',
        border: `1px solid ${meeting ? 'rgba(95,168,46,0.4)' : 'rgba(217,58,58,0.4)'}`,
      }}>
        {meeting ? 'Meeting' : 'Shortfall'}
      </span>
    )
  }

  function buildCharts(sitesData) {
    if (typeof window === 'undefined') return
    const Chart = window.Chart
    if (!Chart) return
    const destroy = (id) => { if (chartsRef.current[id]) { chartsRef.current[id].destroy(); delete chartsRef.current[id] } }
    const C = { blue: T.blue, yellow: T.yellow, green: T.green, orange: T.orange, gray: '#2a4a6a', purple: '#8b5cf6', red: T.red }
    const gridColor = T.isDark ? '#3c4f6a' : '#e6ecf4'
    const tickColor = T.isDark ? '#9ab4cf' : '#5a7290'
    const commonOpts = {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { labels: { color: T.textSecondary, font: { size: 11 }, boxWidth: 12 } } }
    }
    const darkScales = {
      x: { ticks: { color: tickColor, font: { size: 10 } }, grid: { color: gridColor } },
      y: { ticks: { color: tickColor }, grid: { color: gridColor } }
    }

    const types = ['Retail', 'Manufacture', 'Residential', 'Commercial', 'Agricultural']
    const tColors = [C.blue, C.yellow, C.green, C.orange, C.gray]
    const tCounts = types.map(t => sitesData.filter(s => s.business_type === t).length)
    destroy('bizChart')
    const bizEl = document.getElementById('bizChart')
    if (bizEl) chartsRef.current['bizChart'] = new Chart(bizEl, { type: 'doughnut', data: { labels: types, datasets: [{ data: tCounts, backgroundColor: tColors, borderWidth: 2, borderColor: T.bgPanel }] }, options: { ...commonOpts, cutout: '55%', plugins: { legend: { display: true, position: 'right', labels: { color: T.textSecondary, font: { size: 11 }, boxWidth: 12 } } } } })

    const alias = { 'kzn': 'KwaZulu-Natal', 'kwazulu-natal': 'KwaZulu-Natal', 'kwazulu natal': 'KwaZulu-Natal', 'free state': 'Free State', 'freestate': 'Free State', 'gauteng': 'Gauteng', 'limpopo': 'Limpopo', 'north west': 'North West', 'northwest': 'North West', 'western cape': 'Western Cape', 'mpumalanga': 'Mpumalanga', 'northern cape': 'Northern Cape', 'eastern cape': 'Eastern Cape', 'lusaka': 'Lusaka', 'zambia': 'Lusaka', 'copperbelt': 'Copperbelt', 'southern': 'Southern', 'central': 'Central', 'eastern': 'Eastern', 'northern': 'Northern', 'western': 'Western', 'north-western': 'North-Western', 'luapula': 'Luapula', 'muchinga': 'Muchinga', 'gaborone': 'South-East', 'south-east': 'South-East', 'south east': 'South-East', 'francistown': 'North-East', 'north-east': 'North-East', 'lobatse': 'South-East', 'selebi-phikwe': 'Central', 'jwaneng': 'Southern', 'ghanzi': 'Ghanzi', 'kgalagadi': 'Kgalagadi', 'kgatleng': 'Kgatleng', 'kweneng': 'Kweneng', 'north-west': 'North-West', 'northwest bw': 'North-West' }
    const featName = f => f.properties.NAME_1 || f.properties.name || ''
    const lerp = (a, b, t) => Math.round(a + (b - a) * t)
    const blueRamp = (t) => {
      const from = T.isDark ? [58, 78, 110] : [206, 226, 246]
      const to = [43, 127, 212]
      if (t <= 0) return T.isDark ? '#33445c' : '#e4eef9'
      return `rgb(${lerp(from[0], to[0], t)},${lerp(from[1], to[1], t)},${lerp(from[2], to[2], t)})`
    }

    function buildGeoMap(canvasId, rawMap, { decimals = 1, unit = 'MWp', country = null, showNames = false } = {}) {
      destroy(canvasId)
      const el = document.getElementById(canvasId)
      if (!el) return
      let features = window._zaFeatures
      if (country && features) features = features.filter(f => (f.properties.admin || f.properties.ADMIN) === country)
      const normMap = {}
      Object.entries(rawMap).forEach(([p, v]) => {
        const norm = alias[p.trim().toLowerCase()]
        if (norm) normMap[norm] = (normMap[norm] || 0) + v
      })
      if (features && features.length) {
        const labelPlugin = {
          id: canvasId + 'Labels',
          afterDatasetsDraw(chart) {
            const meta = chart.getDatasetMeta(0)
            const ds = chart.data.datasets[0]
            const { ctx } = chart
            const maxVal = Math.max(...ds.data.map(d => d.value), 0.001)
            const shortName = { 'KwaZulu-Natal': 'KZN', 'Northern Cape': 'N. Cape', 'Western Cape': 'W. Cape', 'Eastern Cape': 'E. Cape', 'North West': 'North West', 'Free State': 'Free State' }
            ctx.save()
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            meta.data.forEach((elm, i) => {
              const v = ds.data[i].value
              const cp = elm.getCenterPoint ? elm.getCenterPoint() : null
              if (!cp) return
              const t = v / maxVal
              const nm = featName(ds.data[i].feature)
              const label = shortName[nm] || nm
              const dark = t > 0.45
              const valStr = v <= 0 ? '0' : (decimals === 0 ? String(Math.round(v)) : v.toFixed(decimals))
              ctx.shadowColor = dark ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.6)'
              ctx.shadowBlur = 3
              ctx.fillStyle = dark ? '#ffffff' : (T.isDark ? '#c8d6e8' : '#33475f')
              ctx.font = '600 9px Segoe UI'
              if (showNames) ctx.fillText(label, cp.x, cp.y - 8)
              ctx.font = 'bold 15px Segoe UI'
              ctx.fillStyle = dark ? '#ffffff' : (v > 0 ? (T.isDark ? '#e8f0fb' : '#1a2a4a') : T.textMuted)
              ctx.fillText(valStr, cp.x, cp.y + (showNames ? 5 : 0))
            })
            ctx.shadowBlur = 0
            ctx.restore()
          }
        }
        const _dataVals = features.map(f => +((normMap[featName(f)] || 0)).toFixed(decimals))
        const _maxV = Math.max(..._dataVals, 0)
        chartsRef.current[canvasId] = new Chart(el, {
          type: 'choropleth',
          data: {
            labels: features.map(featName),
            datasets: [{
              outline: features,
              data: features.map(f => ({ feature: f, value: +((normMap[featName(f)] || 0)).toFixed(decimals) })),
              borderColor: T.isDark ? '#1a2536' : '#ffffff',
              borderWidth: 1.5,
            }]
          },
          plugins: [labelPlugin],
          options: {
            responsive: true, maintainAspectRatio: false,
            layout: { padding: 2 },
            plugins: {
              legend: { display: false },
              tooltip: { callbacks: { label: ctx => `${featName(ctx.raw.feature)}: ${ctx.raw.value} ${unit}` } },
            },
            scales: {
              projection: { axis: 'x', projection: 'mercator' },
              color: { axis: 'x', interpolate: blueRamp, min: 0, max: _maxV > 0 ? _maxV : 1, legend: { display: false } }
            }
          }
        })
      } else {
        const keys = Object.keys(rawMap).sort((a, b) => rawMap[b] - rawMap[a]).slice(0, 9)
        chartsRef.current[canvasId] = new Chart(el, { type: 'bar', data: { labels: keys, datasets: [{ data: keys.map(p => rawMap[p].toFixed(decimals)), backgroundColor: T.blue, borderRadius: 4 }] }, options: { ...commonOpts, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: tickColor, maxRotation: 40, font: { size: 9 } } }, y: { grid: { color: gridColor }, ticks: { color: tickColor, callback: v => v + ' ' + unit } } } } })
      }
    }

    const provCapMap = {}
    sitesData.forEach(s => { const p = s.province || 'Unknown'; provCapMap[p] = (provCapMap[p] || 0) + (s.capacity_kw || 0) / 1000 })

    const provCountMap = {}
    sitesData.forEach(s => { const p = s.province || 'Unknown'; provCountMap[p] = (provCountMap[p] || 0) + 1 })
    const provBessMwhMap = {}
    sitesData.forEach(s => { const p = s.province || 'Unknown'; if (s.battery_size_wh > 0) provBessMwhMap[p] = (provBessMwhMap[p] || 0) + (s.battery_size_wh || 0) / 1000000 })
    const _metricCfg = ({
      count: { map: provCountMap, decimals: 0, unit: 'sites' },
      mwp:   { map: provCapMap,   decimals: 1, unit: 'MWp' },
      bess:  { map: provBessMwhMap, decimals: 2, unit: 'MWh' },
    })[provMetric] || { map: provCountMap, decimals: 0, unit: 'sites' }
    buildGeoMap('provSitesChartZA', _metricCfg.map, { decimals: _metricCfg.decimals, unit: _metricCfg.unit, country: 'South Africa', showNames: true })
    buildGeoMap('provSitesChartZM', _metricCfg.map, { decimals: _metricCfg.decimals, unit: _metricCfg.unit, country: 'Zambia', showNames: true })
    buildGeoMap('provSitesChartBW', _metricCfg.map, { decimals: _metricCfg.decimals, unit: _metricCfg.unit, country: 'Botswana', showNames: true })

    const otherC = sitesData.filter(s => s.system_type !== 'PPA' && s.system_type !== 'RTO').length
    const ppa = sitesData.filter(s => s.system_type === 'PPA').length
    const rto = sitesData.filter(s => s.system_type === 'RTO').length
    destroy('contractChart')
    const conEl = document.getElementById('contractChart')
    if (conEl) chartsRef.current['contractChart'] = new Chart(conEl, { type: 'doughnut', data: { labels: ['PPA','RTO','Other'], datasets: [{ data: [ppa,rto,otherC], backgroundColor: [T.blue, T.green, C.gray], borderWidth: 2, borderColor: T.bgPanel }] }, options: { ...commonOpts, cutout: '60%', plugins: { legend: { display: true, position: 'right', labels: { color: T.textSecondary, font: { size: 11 }, boxWidth: 12 } } } } })

    const invList = ['SSI','Anuva','12B Fund']
    const invCounts = invList.map(inv => sitesData.filter(s => s.investment_party === inv).length)
    destroy('investorChart')
    const invEl = document.getElementById('investorChart')
    if (invEl) chartsRef.current['investorChart'] = new Chart(invEl, { type: 'doughnut', data: { labels: invList, datasets: [{ data: invCounts, backgroundColor: [T.blue, T.yellow, T.green], borderWidth: 2, borderColor: T.bgPanel }] }, options: { ...commonOpts, cutout: '60%', plugins: { legend: { display: true, position: 'right', labels: { color: T.textSecondary, font: { size: 11 }, boxWidth: 12 } } } } })

    const invCaps = invList.map(inv => (sitesData.filter(s => s.investment_party === inv).reduce((s,x) => s+(x.capacity_kw||0), 0)/1000).toFixed(2))
    destroy('invCapChart')
    const invCapEl = document.getElementById('invCapChart')
    if (invCapEl) chartsRef.current['invCapChart'] = new Chart(invCapEl, { type: 'bar', data: { labels: invList, datasets: [{ data: invCaps, backgroundColor: [T.blue, T.yellow, T.green], borderRadius: 8 }] }, options: { ...commonOpts, plugins: { legend: { display: false } }, scales: { y: { grid: { color: gridColor }, ticks: { color: tickColor, callback: v => v+' MWp' } } } } })
  }

  function handlePerfFile(e) {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const rows = parseCSV(reader.result)
      const headers = rows[0].map(h => h.trim().toLowerCase())
      const idx = {
        name: headers.findIndex(h => h.includes('site name')),
        date: headers.findIndex(h => h === 'date'),
        measured: headers.findIndex(h => h.includes('measured')),
        expected: headers.findIndex(h => h.includes('expected')),
        perf: headers.findIndex(h => h === 'performance'),
        band: headers.findIndex(h => h.includes('pf band')),
        discussion: headers.findIndex(h => h.includes('discussion')),
      }
      if (idx.name < 0 || idx.date < 0) { setUpMsg('Performance CSV must have "Site Name" and "Date" columns'); return }
      const parsed = [], errors = []
      rows.slice(1).forEach((r, i) => {
        const name = (r[idx.name] || '').trim()
        const [month, year] = parseMonthYear(r[idx.date])
        if (!name || !month) { errors.push(i + 2); return }
        const rec = { site_name: name, month, year }
        if (idx.measured >= 0) rec.kwh_produced = parseNum(r[idx.measured])
        if (idx.expected >= 0) rec.expected_kwh = parseNum(r[idx.expected])
        if (idx.perf >= 0) rec.performance_pct = parseNum(r[idx.perf])
        if (idx.band >= 0) rec.pf_band = cleanStr(r[idx.band])
        if (idx.discussion >= 0) rec.discussion = (r[idx.discussion] || '').trim().toUpperCase() === 'YES'
        parsed.push(rec)
      })
      const seen = new Map()
      parsed.forEach(rec => seen.set(`${rec.site_name.toLowerCase()}|${rec.month}|${rec.year}`, rec))
      const deduped = [...seen.values()]
      const dupCount = parsed.length - deduped.length
      setUpPerf({ rows: deduped, errors, fileName: file.name, dupCount })
      setUpMsg('')
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  function handleSitesFile(e) {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const rows = parseCSV(reader.result)
      const headers = rows[0].map(h => h.trim().toLowerCase())
      const find = (s) => headers.findIndex(h => h.includes(s))
      const idx = {
        name: find('site name'),
        capacity: find('pv capacity'),
        pv_inverter: find('pv inverter'),
        battery_wh: find('battery size'),
        battery_name: find('battery name'),
        battery_inv: find('battery inverter'),
        generator: find('generator'),
        genset: find('genset'),
        country: find('country'),
        province: find('province'),
        location: find('location'),
        meter: find('meter'),
        contract: find('contract type'),
        business: find('business type'),
        operational: find('operational'),
        sales: find('sales'),
        investor: find('investment party'),
        project: find('project number'),
        date: find('commisioned'),
        installer: find('installer'),
        platform: headers.findIndex(h => h === 'platform'),
        offtake: find('offtake'),
        age: find('age'),
        soiling: find('soiling'),
        shading: find('shading'),
        power_limit: find('power limit'),
      }
      if (idx.name < 0) { setUpMsg('Sites CSV must have a "Site Name" column'); return }
      const g = (r, i) => i >= 0 ? cleanStr(r[i]) : null
      const parsed = [], errors = []
      rows.slice(1).forEach((r, i) => {
        const name = (r[idx.name] || '').trim()
        if (!name) { errors.push(i + 2); return }
        const rec = {
          name,
          capacity_kw: idx.capacity >= 0 && parseNum(r[idx.capacity]) != null ? parseNum(r[idx.capacity]) / 1000 : null,
          pv_inverter_kw: idx.pv_inverter >= 0 ? parseNum(r[idx.pv_inverter]) : null,
          battery_size_wh: idx.battery_wh >= 0 ? parseNum(r[idx.battery_wh]) : null,
          inverter_brand: g(r, idx.battery_name),
          battery_inverter_size: g(r, idx.battery_inv),
          generator_size: g(r, idx.generator),
          genset_setpoint_kit: g(r, idx.genset),
          country: g(r, idx.country),
          province: g(r, idx.province),
          location: g(r, idx.location),
          meter: g(r, idx.meter),
          system_type: g(r, idx.contract),
          business_type: g(r, idx.business),
          operational_status: g(r, idx.operational),
          sales_type: g(r, idx.sales),
          investment_party: g(r, idx.investor),
          project_number: g(r, idx.project),
          installer_name: g(r, idx.installer),
          platform: g(r, idx.platform),
          offtake_guarantee: g(r, idx.offtake),
          age_years: idx.age >= 0 && parseNum(r[idx.age]) != null ? parseNum(r[idx.age]) : null,
          soiling_intensity: g(r, idx.soiling),
          shading: g(r, idx.shading),
          power_limit: g(r, idx.power_limit),
        }
        if (idx.date >= 0) {
          rec.commissioned_date = parseFlexDate(r[idx.date])
          rec.install_date = rec.commissioned_date
        }
        // Derive active/inactive from the raw operational status
        const opRaw = (idx.operational >= 0 ? (r[idx.operational] || '') : '').toLowerCase()
        rec.status = opRaw.includes('decommission') ? 'inactive' : 'active'
        parsed.push(rec)
      })
      setUpSites({ rows: parsed, errors, fileName: file.name })
      setUpMsg('')
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  async function uploadPerf() {
    if (!upPerf?.rows?.length) return
    setUpBusy(true)
    setUpMsg('Uploading performance data...')
    let done = 0, failed = 0, lastErr = ''
    for (let i = 0; i < upPerf.rows.length; i += 500) {
      const batch = upPerf.rows.slice(i, i + 500)
      const { error } = await supabase.from('performance').upsert(batch, { onConflict: 'site_name,month,year' })
      if (error) {
        console.error('Batch failed, retrying row-by-row:', error)
        lastErr = error.message || String(error)
        for (const row of batch) {
          const { error: rowErr } = await supabase.from('performance').upsert([row], { onConflict: 'site_name,month,year' })
          if (rowErr) { failed++; lastErr = rowErr.message || String(rowErr); console.error('Row failed:', row, rowErr) }
          else done++
          setUpMsg(`Uploading... ${done + failed}/${upPerf.rows.length}`)
        }
      } else {
        done += batch.length
        setUpMsg(`Uploading... ${done + failed}/${upPerf.rows.length}`)
      }
    }
    setUpMsg(failed === 0 ? `${done} performance records uploaded successfully` : `${done} uploaded, ${failed} failed. Reason: ${lastErr || 'see console (F12)'}`)
    setUpPerf(null)
    setPerfData([])
    setUpBusy(false)
  }

  async function uploadSites() {
    if (!upSites?.rows?.length) return
    setUpBusy(true)
    setUpMsg('Uploading site data...')
    let done = 0, failed = 0, lastErr = ''
    for (let i = 0; i < upSites.rows.length; i += 200) {
      const batch = upSites.rows.slice(i, i + 200)
      const { error } = await supabase.from('sites').upsert(batch, { onConflict: 'name' })
      if (error) {
        console.error('Sites batch failed, retrying row-by-row:', error)
        lastErr = error.message || String(error)
        for (const row of batch) {
          const { error: rowErr } = await supabase.from('sites').upsert([row], { onConflict: 'name' })
          if (rowErr) { failed++; lastErr = rowErr.message || String(rowErr); console.error('Row failed:', row, rowErr) }
          else done++
          setUpMsg(`Uploading... ${done + failed}/${upSites.rows.length}`)
        }
      } else {
        done += batch.length
        setUpMsg(`Uploading... ${done + failed}/${upSites.rows.length}`)
      }
    }
    setUpMsg(failed === 0 ? `${done} sites uploaded successfully` : `${done} uploaded, ${failed} failed. Reason: ${lastErr || 'see console (F12)'}`)
    setUpSites(null)
    const { data: sitesData } = await supabase.from('sites').select('*').order('name')
    setSites(sitesData || [])
    setUpBusy(false)
  }

  function handleCommentsFile(e) {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const rows = parseCSV(reader.result)
      const headers = rows[0].map(h => h.trim().toLowerCase())
      const idx = {
        name: headers.findIndex(h => h.includes('site name')),
        date: headers.findIndex(h => h === 'date'),
        availability: headers.findIndex(h => h.includes('availability')),
        downtime: headers.findIndex(h => h.includes('downtime (days)') || (h.includes('downtime') && h.includes('day'))),
        cause: headers.findIndex(h => h.includes('cause')),
        tech: headers.findIndex(h => h.includes('technical')),
        energy: headers.findIndex(h => h.includes('energy impact')),
        other: headers.findIndex(h => h.includes('other comment')),
      }
      if (idx.name < 0 || idx.date < 0) { setUpMsg(`Comments CSV must have "Site Name" and "Date" columns. Detected headers: ${headers.join(' | ') || '(none — check the file is semicolon or comma separated)'}`); return }
      const parsed = [], errors = []
      let emptySkipped = 0
      rows.slice(1).forEach((r, i) => {
        const name = (r[idx.name] || '').trim()
        const [month, year] = parseMonthYear(r[idx.date])
        if (!name || !month) { errors.push(i + 2); return }
        const availability = idx.availability >= 0 ? rawStr(r[idx.availability]) : null
        const downtime_days = idx.downtime >= 0 ? rawStr(r[idx.downtime]) : null
        const cause_of_downtime = idx.cause >= 0 ? rawStr(r[idx.cause]) : null
        const technical_events = idx.tech >= 0 ? rawStr(r[idx.tech]) : null
        const energy_impact = idx.energy >= 0 ? rawStr(r[idx.energy]) : null
        const other_comments = idx.other >= 0 ? rawStr(r[idx.other]) : null
        if (!availability && !downtime_days && !cause_of_downtime && !technical_events && !energy_impact && !other_comments) { emptySkipped++; return }
        parsed.push({ site_name: name, month, year, availability, downtime_days, cause_of_downtime, technical_events, energy_impact, other_comments, comment: null })
      })
      setUpComments({ rows: parsed, errors, emptySkipped, fileName: file.name })
      setUpMsg('')
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  async function uploadComments() {
    if (!upComments?.rows?.length) return
    setUpBusy(true)
    setUpMsg('Uploading comments...')
    let done = 0, failed = 0
    for (let i = 0; i < upComments.rows.length; i += 500) {
      const batch = upComments.rows.slice(i, i + 500)
      const { error } = await supabase.from('performance').upsert(batch, { onConflict: 'site_name,month,year' })
      if (error) { failed += batch.length; console.error(error) }
      else done += batch.length
      setUpMsg(`Uploading... ${done + failed}/${upComments.rows.length}`)
    }
    setUpMsg(failed === 0 ? `${done} comments uploaded successfully` : `${done} uploaded, ${failed} failed — check console (F12)`)
    setUpComments(null)
    setPerfData([])
    setUpBusy(false)
  }

  function handleOgFile(e) {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const rows = parseCSV(reader.result)
      const headers = rows[0].map(h => h.trim().toLowerCase())
      const find = (s) => headers.findIndex(h => h.includes(s))
      const idx = {
        name: find('site name'), og: find('offtake guarantee'), util: find('expected utilisation'),
        age: find('age'), asbuilt: find('as-built'), guaranteed: find('guaranteed generation'),
        unavail: find('unavailability'), correct: find('correct'), actual: find('actual generation'),
        shortfall: find('shortfall'), perf: find('performance rate'), notes: find('notes'),
      }
      if (idx.name < 0) { setUpMsg(`Offtake CSV must have a "Site Name" column. Detected headers: ${headers.join(' | ')}`); return }
      const parsed = [], errors = []
      rows.slice(1).forEach((r, i) => {
        const name = (r[idx.name] || '').trim()
        if (!name) { errors.push(i + 2); return }
        parsed.push({
          site_name: name,
          has_guarantee: idx.og >= 0 ? (r[idx.og] || '').trim().toUpperCase() === 'YES' : true,
          expected_utilisation: idx.util >= 0 ? parseNum(r[idx.util]) : null,
          og_age: idx.age >= 0 ? parseNum(r[idx.age]) : null,
          as_built_kwh: idx.asbuilt >= 0 ? parseNum(r[idx.asbuilt]) : null,
          guaranteed_kwh: idx.guaranteed >= 0 ? parseNum(r[idx.guaranteed]) : null,
          unavailability_kwh: idx.unavail >= 0 ? parseNum(r[idx.unavail]) : null,
          correct_kwh: idx.correct >= 0 ? parseNum(r[idx.correct]) : null,
          actual_kwh: idx.actual >= 0 ? parseNum(r[idx.actual]) : null,
          shortfall_kwh: idx.shortfall >= 0 ? parseNum(r[idx.shortfall]) : null,
          performance_rate: idx.perf >= 0 ? parseNum(r[idx.perf]) : null,
          notes: idx.notes >= 0 ? rawStr(r[idx.notes]) : null,
        })
      })
      setUpOg({ rows: parsed, errors, fileName: file.name })
      setUpMsg('')
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  async function uploadOg() {
    if (!upOg?.rows?.length) return
    setUpBusy(true)
    setUpMsg('Uploading offtake guarantees...')
    let done = 0, failed = 0
    for (let i = 0; i < upOg.rows.length; i += 200) {
      const batch = upOg.rows.slice(i, i + 200)
      const { error } = await supabase.from('offtake_guarantees').upsert(batch, { onConflict: 'site_name' })
      if (error) { failed += batch.length; console.error(error) }
      else done += batch.length
      setUpMsg(`Uploading... ${done + failed}/${upOg.rows.length}`)
    }
    setUpMsg(failed === 0 ? `${done} offtake guarantees uploaded successfully` : `${done} uploaded, ${failed} failed — check console (F12)`)
    setUpOg(null)
    setOgData([])
    setUpBusy(false)
  }

  useEffect(() => {
    if (activePage === 'siteperf' && chartReady && perfData.length > 0 && spSite) {
      setTimeout(() => buildSitePerfCharts(), 100)
    }
  }, [activePage, chartReady, perfData, spSite, spYear, spYearA, spYearB, theme])

  function buildSitePerfCharts() {
    if (typeof window === 'undefined') return
    const Chart = window.Chart
    if (!Chart || !spSite) return
    const destroy = (id) => { if (chartsRef.current[id]) { chartsRef.current[id].destroy(); delete chartsRef.current[id] } }
    const gridColor = T.isDark ? '#3c4f6a' : '#e6ecf4'
    const tickColor = T.isDark ? '#9ab4cf' : '#5a7290'
    const C = { blue: T.blue, yellow: T.yellow, green: T.green, red: T.red, gray: '#2a4a6a', dark: T.textSecondary }
    const recs = perfData.filter(p => p.site_name?.trim().toLowerCase() === spSite.trim().toLowerCase())
    const years = [...new Set(recs.map(p => p.year))].sort()
    const monthLabels = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

    const yr = parseInt(spYear) || years[years.length - 1]
    const measured = [], expected = [], delta = []
    for (let m = 1; m <= 12; m++) {
      const r = recs.find(p => p.year === yr && p.month === m)
      const me = r?.kwh_produced ?? null
      const ex = r?.expected_kwh ?? null
      measured.push(me); expected.push(ex)
      delta.push(me != null && ex ? +(((me - ex) / ex) * 100).toFixed(1) : null)
    }
    const deltaLabelPlugin = {
      id: 'deltaLabels',
      afterDatasetsDraw(chart) {
        const ds = chart.data.datasets[0]
        if (!ds || ds.yAxisID !== 'y1') return
        const meta = chart.getDatasetMeta(0)
        const { ctx } = chart
        ctx.save()
        ctx.font = 'bold 10px Segoe UI'
        ctx.textAlign = 'center'
        meta.data.forEach((bar, i) => {
          const v = ds.data[i]
          if (v == null) return
          ctx.fillStyle = v >= 0 ? T.green : T.red
          const y = v >= 0 ? bar.y - 5 : bar.y + 13
          ctx.fillText((v > 0 ? '+' : '') + v + '%', bar.x, y)
        })
        ctx.restore()
      }
    }

    destroy('spExpMeasChart')
    const el1 = document.getElementById('spExpMeasChart')
    if (el1) chartsRef.current['spExpMeasChart'] = new Chart(el1, {
      data: {
        labels: monthLabels,
        datasets: [
          { type: 'bar', label: 'Δ % vs expected', data: delta, backgroundColor: delta.map(v => v == null ? C.gray : v >= 0 ? C.green : C.red), yAxisID: 'y1', barPercentage: 0.18, categoryPercentage: 0.9, borderRadius: 2 },
          { type: 'bar', label: 'Expected (kWh)', data: expected, backgroundColor: C.gray, borderRadius: 4 },
          { type: 'bar', label: 'Measured (kWh)', data: measured, backgroundColor: C.blue, borderRadius: 4 },
        ]
      },
      plugins: [deltaLabelPlugin],
      options: {
        responsive: true, maintainAspectRatio: false,
        layout: { padding: { top: 16 } },
        plugins: { legend: { position: 'top', labels: { color: T.textSecondary, font: { size: 11 }, boxWidth: 12 } }, tooltip: { callbacks: { label: ctx => ctx.dataset.yAxisID === 'y1' ? `Δ ${ctx.parsed.y > 0 ? '+' : ''}${ctx.parsed.y}%` : `${ctx.dataset.label}: ${ctx.parsed.y?.toLocaleString()} kWh` } } },
        scales: {
          x: { ticks: { color: tickColor }, grid: { color: gridColor } },
          y: { grid: { color: gridColor }, ticks: { color: tickColor, callback: v => (v/1000).toFixed(0)+'k' } },
          y1: { position: 'right', grid: { drawOnChartArea: false }, ticks: { color: tickColor, callback: v => v + '%' } }
        }
      }
    })

    const yA = parseInt(spYearA) || years[years.length - 1]
    const yB = parseInt(spYearB) || years[years.length - 2] || yA
    const mA = [], mB = [], dY = []
    for (let m = 1; m <= 12; m++) {
      const ra = recs.find(p => p.year === yA && p.month === m)
      const rb = recs.find(p => p.year === yB && p.month === m)
      const a = ra?.kwh_produced ?? null
      const b = rb?.kwh_produced ?? null
      mA.push(a); mB.push(b)
      dY.push(a != null && b ? +(((a - b) / b) * 100).toFixed(1) : null)
    }
    destroy('spYoYChart')
    const el2 = document.getElementById('spYoYChart')
    if (el2) chartsRef.current['spYoYChart'] = new Chart(el2, {
      data: {
        labels: monthLabels,
        datasets: [
          { type: 'bar', label: 'Δ % vs ' + yB, data: dY, backgroundColor: dY.map(v => v == null ? C.gray : v >= 0 ? C.green : C.red), yAxisID: 'y1', barPercentage: 0.18, categoryPercentage: 0.9, borderRadius: 2 },
          { type: 'bar', label: yB + ' Measured (kWh)', data: mB, backgroundColor: C.gray, borderRadius: 4 },
          { type: 'bar', label: yA + ' Measured (kWh)', data: mA, backgroundColor: C.blue, borderRadius: 4 },
        ]
      },
      plugins: [deltaLabelPlugin],
      options: {
        responsive: true, maintainAspectRatio: false,
        layout: { padding: { top: 16 } },
        plugins: { legend: { position: 'top', labels: { color: T.textSecondary, font: { size: 11 }, boxWidth: 12 } }, tooltip: { callbacks: { label: ctx => ctx.dataset.yAxisID === 'y1' ? `Δ ${ctx.parsed.y > 0 ? '+' : ''}${ctx.parsed.y}%` : `${ctx.dataset.label}: ${ctx.parsed.y?.toLocaleString()} kWh` } } },
        scales: {
          x: { ticks: { color: tickColor }, grid: { color: gridColor } },
          y: { grid: { color: gridColor }, ticks: { color: tickColor, callback: v => (v/1000).toFixed(0)+'k' } },
          y1: { position: 'right', grid: { drawOnChartArea: false }, ticks: { color: tickColor, callback: v => v + '%' } }
        }
      }
    })
  }

  function buildPerfCharts(data) {
    if (typeof window === 'undefined') return
    const Chart = window.Chart
    if (!Chart) return
    const destroy = (id) => { if (chartsRef.current[id]) { chartsRef.current[id].destroy(); delete chartsRef.current[id] } }
    const gridColor = T.isDark ? '#3c4f6a' : '#e6ecf4'
    const tickColor = T.isDark ? '#9ab4cf' : '#5a7290'
    const C = { blue: T.blue, yellow: T.yellow, green: T.green, red: T.red, gray: '#2a4a6a' }

    const exp = data.filter(p => p.pf_band === 'Expected').length
    const mod = data.filter(p => p.pf_band === 'Moderate').length
    const poor = data.filter(p => p.pf_band === 'Poor').length
    destroy('pfBandChart')
    const pfEl = document.getElementById('pfBandChart')
    if (pfEl) chartsRef.current['pfBandChart'] = new Chart(pfEl, { type: 'pie', data: { labels: ['Expected','Moderate','Poor'], datasets: [{ data: [exp,mod,poor], backgroundColor: [C.blue, C.yellow, C.red], borderWidth: 2, borderColor: T.bgPanel }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: true, position: 'right', labels: { color: T.textSecondary, font: { size: 11 }, boxWidth: 12 } } } } })

    const siteMap = {}
    data.filter(p => p.kwh_produced != null).forEach(p => {
      if (!siteMap[p.site_name]) siteMap[p.site_name] = { measured: 0, expected: 0 }
      siteMap[p.site_name].measured += p.kwh_produced || 0
      siteMap[p.site_name].expected += p.expected_kwh || 0
    })
    const topSites = Object.entries(siteMap).sort((a,b) => b[1].measured - a[1].measured).slice(0,10)
    destroy('measVsExpChart')
    const mvEl = document.getElementById('measVsExpChart')
    if (mvEl) chartsRef.current['measVsExpChart'] = new Chart(mvEl, {
      type: 'bar',
      data: {
        labels: topSites.map(([name]) => name.length > 15 ? name.slice(0,15)+'…' : name),
        datasets: [
          { label: 'Measured (kWh)', data: topSites.map(([,v]) => Math.round(v.measured)), backgroundColor: C.blue, borderRadius: 4 },
          { label: 'Expected (kWh)', data: topSites.map(([,v]) => Math.round(v.expected)), backgroundColor: C.gray, borderRadius: 4 }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: true, position: 'top', labels: { color: T.textSecondary, font: { size: 11 }, boxWidth: 12 } } }, scales: { x: { ticks: { color: tickColor, maxRotation: 40, font: { size: 9 } } }, y: { grid: { color: gridColor }, ticks: { color: tickColor, callback: v => (v/1000).toFixed(0)+'k' } } } }
    })
  }

  function statusBadge(status) {
    const map = {
      active:   { color: '#3a7a2e', border: 'rgba(95,168,46,0.4)' },
      inactive: { color: '#a83a3a', border: 'rgba(217,58,58,0.4)' },
    }
    const s = map[status] || { color: T.textSecondary, border: T.border }
    return <span style={{ background: 'transparent', color: s.color, border: `1px solid ${s.border}`, borderRadius: '4px', padding: '2px 8px', fontSize: '10px', fontWeight: 600, letterSpacing: '0.3px', textTransform: 'uppercase' }}>{status || 'active'}</span>
  }

  function typeBadge(type) {
    const map = {
      Retail:       '#8a6f00',
      Manufacture:  '#5b3fa8',
      Residential:  '#3a7a2e',
      Commercial:   T.blue,
      Agricultural: '#8a5200',
    }
    const color = map[type] || T.textSecondary
    return <span style={{ background: 'transparent', color, border: `1px solid ${T.border}`, borderRadius: '4px', padding: '2px 8px', fontSize: '10px', fontWeight: 600 }}>{type || '--'}</span>
  }

  function pfBadge(band) {
    const map = {
      Expected: T.blue,
      Moderate: '#8a6f00',
      Poor:     '#a83a3a',
    }
    const color = map[band] || T.textSecondary
    return <span style={{ background: 'transparent', color, border: `1px solid ${T.border}`, borderRadius: '4px', padding: '2px 8px', fontSize: '10px', fontWeight: 600 }}>{band || '--'}</span>
  }

  const selectStyle = {
    padding: '7px 12px',
    border: `1px solid ${T.border}`,
    borderRadius: '6px',
    fontSize: '12px',
    color: T.textPrimary,
    background: T.bgInput,
    outline: 'none',
    cursor: 'pointer',
  }

  const cardStyle = {
    background: T.bgPanel,
    border: `1px solid ${T.border}`,
    borderRadius: '8px',
  }

  const cardTitleStyle = {
    fontSize: '13px',
    fontWeight: 600,
    color: T.textPrimary,
    marginBottom: '12px',
    display: 'flex',
    alignItems: 'center',
    gap: '7px',
  }

  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', fontSize: '14px', color: T.textSecondary, background: T.bgBase, fontFamily: "'Segoe UI', sans-serif" }}>
      <div style={{ textAlign: 'center' }}>
        <img src="/sosimple-icon.png" alt="Sosimple" width="46" height="54" style={{ height: '54px', width: 'auto', marginBottom: '16px', opacity: 0.85, display: 'inline-block' }} />
        <div style={{ color: T.textSecondary }}>Loading Sosimple Portal...</div>
      </div>
    </div>
  )

  const fCap = filteredOverview.reduce((sum, s) => sum + (s.capacity_kw || 0), 0)
  const fBess = filteredOverview.reduce((sum, s) => sum + (s.battery_size_wh || 0), 0)
  const fPpa = filteredOverview.filter(s => s.system_type === 'PPA').length
  const fRto = filteredOverview.filter(s => s.system_type === 'RTO').length

  const pfExp = filteredPerf.filter(p => p.pf_band === 'Expected').length
  const pfMod = filteredPerf.filter(p => p.pf_band === 'Moderate').length
  const pfPoor = filteredPerf.filter(p => p.pf_band === 'Poor').length
  const pfInactive = filteredPerf.filter(p => (p.pf_band || '').trim() === 'Inactive').length
  const pfTotalMeasured = filteredPerf.reduce((sum, p) => sum + (p.kwh_produced || 0), 0)
  const pfTotalExpected = filteredPerf.reduce((sum, p) => sum + (p.expected_kwh || 0), 0)
  const pfAvgPerf = filteredPerf.filter(p => p.performance_pct != null).length > 0
    ? (filteredPerf.filter(p => p.performance_pct != null).reduce((sum, p) => sum + p.performance_pct, 0) / filteredPerf.filter(p => p.performance_pct != null).length).toFixed(1)
    : '--'

  return (
    <>
      <style>{`
        @import url('https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.44.0/tabler-icons.min.css');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: 'Segoe UI', sans-serif; background: ${T.bgBase}; color: ${T.textPrimary}; }

        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-track { background: ${T.bgBase}; }
        ::-webkit-scrollbar-thumb { background: ${T.border}; border-radius: 3px; }
        ::-webkit-scrollbar-thumb:hover { background: ${T.blue}; }

        .nav-item { transition: all 0.15s ease; }
        .nav-item:hover { background: rgba(43,127,212,0.12) !important; color: ${T.blue} !important; }

        .tbl-row:hover td { background: rgba(43,127,212,0.06) !important; }

        .sites-scroll::-webkit-scrollbar { width: 12px; height: 14px; }
        .sites-scroll::-webkit-scrollbar-track { background: ${T.bgMuted}; border-radius: 7px; }
        .sites-scroll::-webkit-scrollbar-thumb { background: ${T.blue}; border-radius: 7px; border: 3px solid ${T.bgMuted}; }
        .sites-scroll::-webkit-scrollbar-thumb:hover { background: ${T.blueBright}; }
        .sites-scroll { scrollbar-color: ${T.blue} ${T.bgMuted}; scrollbar-width: thin; }

        .tab:hover { background: rgba(43,127,212,0.12) !important; }

        input:focus { border-color: ${T.blue} !important; box-shadow: 0 0 0 3px rgba(43,127,212,0.15) !important; outline: none; }
        select:focus { border-color: ${T.blue} !important; outline: none; }
        select option { background: ${T.bgPanel}; color: ${T.textPrimary}; }

        .nav-active { box-shadow: inset 3px 0 0 ${T.blue}; }

        .chart-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
        .map-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 20px; align-items: stretch; }
        .map-box { position: relative; height: 340px; }
        .map-divider { border-left: 1px solid ${T.border}; padding-left: 20px; }

        @media (max-width: 1100px) {
          .chart-grid-2 { grid-template-columns: 1fr; }
          .map-grid { grid-template-columns: 1fr; }
          .map-divider { border-left: none; padding-left: 0; border-top: 1px solid ${T.border}; padding-top: 16px; }
          .map-box { height: 320px; }
        }
        @media (max-width: 640px) {
          .main-area { padding: 12px !important; }
          .map-box { height: 380px; }
        }
        /* ── Phones (≤ 640 px): bottom tab bar, compact top bar, page scrolling ── */
        .mobile-tabbar, .mobile-sheet-wrap { display: none; }
        @media (max-width: 640px) {
          .app-sidebar { display: none !important; }
          .layout-flex { display: block !important; height: auto !important; }
          .main-area { overflow: visible !important; padding: 12px 12px calc(84px + env(safe-area-inset-bottom)) !important; }
          .app-topbar { height: 56px !important; padding: 0 12px !important; }
          .app-topbar img { height: 32px !important; }
          .topbar-tagline, .topbar-chip, .topbar-user, .topbar-theme, .topbar-signout { display: none !important; }
          .mobile-tabbar { display: flex; }
          .mobile-sheet-wrap { display: block; }
          .tool-grid { grid-template-columns: 1fr 1fr !important; gap: 10px !important; }
          .tool-card { aspect-ratio: auto !important; min-height: 128px; padding: 14px 10px !important; gap: 8px !important; }
          /* wide tables scroll sideways instead of squashing (the Sites list and report documents have their own handling) */
          .main-area table { display: block; overflow-x: auto; max-width: 100%; }
          .main-area .sites-scroll table, .main-area .print-area table { display: table; overflow: visible; max-width: none; }
          .main-area .print-area { overflow-x: auto; }
          /* 16 px text in form fields stops iOS zooming in when a box is tapped */
          .main-area input:not([type=checkbox]):not([type=radio]):not([type=range]), .main-area select, .main-area textarea { font-size: 16px !important; }
          .main-area td input, .main-area td select, .main-area td textarea { font-size: inherit !important; }

          /* Site Performance */
          .sp-grid { grid-template-columns: 1fr !important; }
          .sp-picker-toggle { display: flex !important; }
          .sp-list-wrap { display: none; }
          .sp-list-wrap.open { display: block; }
          .sp-list { max-height: 260px !important; }
          .sp-card { padding: 14px !important; }
          .sp-card-head { align-items: flex-start !important; }
          .sp-controls { flex-wrap: wrap; width: 100%; }
          .sp-controls select { flex: 1 1 0; min-width: 0; }
          .sp-stats { display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px !important; }
          .sp-stats > div { padding: 8px 8px !important; min-width: 0; }
          .sp-stats > div > div:first-child { font-size: 9px !important; line-height: 1.25; }
          .sp-stats > div > div:last-child { font-size: 13px !important; word-break: break-word; }
          .sp-chart { height: 220px !important; }
          .sp-export-label { display: none; }

          /* Reports */
          .rep-controls { padding: 10px 12px !important; gap: 8px !important; }
          .rep-controls .rep-type { display: flex !important; width: 100%; }
          .rep-controls .rep-type button { flex: 1; padding: 8px 6px !important; font-size: 12px !important; }
          .rep-controls > select { flex: 1 1 100%; width: 100%; }
          .rep-controls .rep-btn { flex: 1 1 0; margin-left: 0 !important; padding: 10px 8px !important; font-size: 12px !important; white-space: nowrap; }
          .rep-doc { padding: 14px !important; border-radius: 10px !important; }
          .rep-head { flex-wrap: wrap; gap: 10px; }
          .rep-head > div:last-child { text-align: left !important; }
          .rep-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 6px !important; margin-bottom: 14px !important; }
          .rep-kpis > div { padding: 10px 4px !important; }
          .rep-kpis > div > div:first-child { font-size: 14px !important; }
          .rep-table { display: none !important; }
        }
        .sp-picker-toggle { display: none; }
        @media print {
          .rep-cards { display: none !important; }
          .rep-table { display: table !important; }
        }
        @media (max-width: 820px) {
          .app-sidebar { width: 60px !important; }
          .app-sidebar .nav-label { display: none !important; }
          .app-sidebar .sidebar-heading { display: none !important; }
        }

        @media print {
          @page { size: A4 landscape; margin: 10mm; }
          .no-print { display: none !important; }
          body { background: #fff !important; color: #000 !important; }
          .layout-flex { height: auto !important; display: block !important; }
          .main-area { overflow: visible !important; padding: 0 !important; }
          .print-area { border: none !important; box-shadow: none !important; background: #fff !important; color: #000 !important; padding: 0 !important; }
        }
      `}</style>

      {/* ── BACKGROUND (fixed, behind everything) ─────────────────────────────── */}
      <div className="no-print" aria-hidden="true" style={{
        position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none', overflow: 'hidden',
        background: T.isDark
          ? `radial-gradient(ellipse 900px 500px at 100% 0%, rgba(43,127,212,0.10), transparent 65%), ${T.bgBase}`
          : `radial-gradient(ellipse 900px 500px at 100% 0%, rgba(43,127,212,0.05), transparent 65%), ${T.bgBase}`,
      }} />
      <div style={{ position: 'relative', zIndex: 1 }}>

      {/* ── TOPBAR ─────────────────────────────────────────────────────────── */}
      <div className="no-print app-topbar" style={{
        background: T.isDark ? 'rgba(37,51,72,0.85)' : 'rgba(255,255,255,0.85)',
        backdropFilter: 'blur(8px)',
        borderBottom: `2px solid ${T.blue}`,
        padding: '0 24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        height: '64px',
        position: 'sticky',
        top: 0,
        zIndex: 100,
        boxShadow: T.isDark ? `0 2px 20px rgba(43,127,212,0.2)` : `0 2px 16px rgba(26,42,74,0.08)`,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <img src="/sosimple-icon.png" alt="Sosimple" width="35" height="40" style={{ height: '40px', width: 'auto', display: 'block' }} />
          <div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: T.textWhite, letterSpacing: '-0.5px' }}>Sosimple</div>
            <div className="topbar-tagline" style={{ fontSize: '10px', color: T.green, fontWeight: 600, letterSpacing: '1.5px', textTransform: 'uppercase' }}>Cheap energy. Clean business.</div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {[
            { val: sites.length, label: 'Sites', color: T.blue, bg: 'rgba(43,127,212,0.12)', border: 'rgba(43,127,212,0.3)' },
            { val: `${(totalCap/1000).toFixed(2)} MWp`, label: null, color: T.yellow, bg: 'rgba(245,208,0,0.1)', border: 'rgba(245,208,0,0.25)' },
            { val: `${totalBessMwh} MWh`, label: 'BESS', color: T.green, bg: 'rgba(125,194,66,0.1)', border: 'rgba(125,194,66,0.25)' },
          ].map((p, i) => (
            <span key={i} className="topbar-chip" style={{ background: p.bg, border: `1px solid ${p.border}`, borderRadius: '6px', padding: '4px 13px', fontSize: '11px', color: p.color, fontWeight: 600 }}>
              {p.val}{p.label ? ` ${p.label}` : ''}
            </span>
          ))}
          <span title={liveStatus === 'live'
              ? `Live: the dashboard updates automatically when data changes${liveUpdatedAt ? ` (last update ${liveUpdatedAt.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })})` : ''}`
              : liveStatus === 'offline' ? 'Live updates unavailable – refresh the page to see new data' : 'Connecting to live updates…'}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 600, color: liveStatus === 'live' ? T.green : T.textMuted, padding: '4px 10px', borderRadius: '6px', border: `1px solid ${T.border}` }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: liveStatus === 'live' ? T.green : liveStatus === 'offline' ? T.red : T.textMuted }} />
            {liveStatus === 'live' ? (liveUpdatedAt ? `Live · ${liveUpdatedAt.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}` : 'Live') : liveStatus === 'offline' ? 'Offline' : 'Connecting'}
          </span>
          <span className="topbar-user" style={{ fontSize: '12px', color: T.textSecondary, marginLeft: '4px' }}>
            {user?.full_name || 'Employee'}
          </span>
          <button className="topbar-theme" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            style={{ background: T.bgMuted, border: `1px solid ${T.border}`, borderRadius: '8px', padding: '6px 12px', color: T.textSecondary, fontSize: '14px', cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
            <i className={theme === 'light' ? 'ti ti-moon' : 'ti ti-sun'} />
          </button>
          <button className="topbar-signout" onClick={signOut} style={{ background: 'rgba(43,127,212,0.12)', border: `1px solid rgba(43,127,212,0.3)`, borderRadius: '8px', padding: '6px 14px', color: T.blue, fontSize: '12px', fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s' }}
            onMouseEnter={e => { e.target.style.background = T.blue; e.target.style.color = '#fff' }}
            onMouseLeave={e => { e.target.style.background = 'rgba(43,127,212,0.12)'; e.target.style.color = T.blue }}>
            Sign Out
          </button>
        </div>
      </div>

      <div className="layout-flex" style={{ display: 'flex', height: 'calc(100vh - 64px)' }}>

        <nav className="no-print app-sidebar" style={{
          width: '220px',
          background: T.isDark ? 'rgba(37,51,72,0.85)' : 'rgba(255,255,255,0.82)',
          backdropFilter: 'blur(8px)',
          borderRight: `1px solid ${T.border}`,
          padding: '16px 0',
          flexShrink: 0,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
        }}>
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '1px', background: `linear-gradient(90deg, transparent, ${T.blue}, transparent)`, opacity: 0.5 }} />

          <div className="sidebar-heading" style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '1.5px', color: T.textMuted, padding: '8px 18px 6px', fontWeight: 700 }}>Portfolio</div>

          {[
            { id: 'overview',    icon: 'ti-dashboard',      label: 'Installation Overview' },
            { id: 'sites',       icon: 'ti-map-pin',        label: 'All Sites' },
            { id: 'performance', icon: 'ti-activity',       label: 'Performance' },
            { id: 'siteperf',    icon: 'ti-chart-line',     label: 'Site Performance' },
            { id: 'offtake',     icon: 'ti-shield-check',   label: 'Offtake Guarantees' },
            { id: 'report',      icon: 'ti-file-analytics', label: 'Reports' },
            { id: 'engineering', icon: 'ti-tools',          label: 'Engineering Tools' },
            { id: 'upload',      icon: 'ti-upload',         label: 'Data Upload' },
            { id: 'downloads',   icon: 'ti-download',       label: 'Downloads' },
          ].map(item => (
            <div
              key={item.id}
              className={`nav-item${activePage === item.id ? ' nav-active' : ''}`}
              onClick={() => { setActivePage(item.id); setEngTool(null) }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '9px 18px',
                cursor: 'pointer',
                fontSize: '13px',
                color: activePage === item.id ? T.textWhite : T.textSecondary,
                borderLeft: `3px solid ${activePage === item.id ? T.blue : 'transparent'}`,
                background: activePage === item.id ? 'rgba(43,127,212,0.15)' : 'transparent',
                fontWeight: activePage === item.id ? 600 : 400,
                transition: 'all 0.15s',
              }}>
              <i className={`ti ${item.icon}`} style={{ fontSize: '16px', color: activePage === item.id ? T.blue : T.textMuted }} />
              <span className="nav-label">{item.label}</span>
            </div>
          ))}

          <div style={{ marginTop: 'auto', padding: '16px 18px', borderTop: `1px solid ${T.border}`, fontSize: '10px', color: T.textMuted, lineHeight: 1.7 }}>
            © 2026 Sosimple Energy<br />
            <span style={{ color: T.green }}>Cheap energy. Clean business.</span>
          </div>
        </nav>

        <main className="main-area" style={{ flex: 1, overflowY: 'auto', padding: '22px', background: 'transparent' }}>

          {activePage === 'overview' && (
            <div>
              <div style={{
                background: T.bgPanel,
                border: `1px solid ${T.border}`,
                borderLeft: `3px solid ${T.blue}`,
                borderRadius: '8px',
                padding: '16px 20px',
                marginBottom: '16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '16px',
              }}>
                <div>
                  <h2 style={{ fontSize: '18px', fontWeight: 800, color: T.textPrimary, marginBottom: '2px', letterSpacing: '-0.2px' }}>Portfolio Dashboard</h2>
                  <p style={{ fontSize: '12px', color: T.textSecondary }}>{sites.length} solar installations across South Africa &amp; beyond</p>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap' }}>
                  {[
                    { val: sites.length, label: 'Total Sites' },
                    { val: (totalCap/1000).toFixed(2), label: 'MWp Installed' },
                    { val: totalBessMwh, label: 'MWh BESS' },
                    { val: ppaCount, label: 'PPA Sites' },
                    { val: rtoCount, label: 'RTO Sites' },
                  ].map((s, i) => (
                    <div key={s.label} style={{ textAlign: 'right', padding: '0 16px', borderLeft: i === 0 ? 'none' : `1px solid ${T.border}` }}>
                      <div style={{ fontSize: '18px', fontWeight: 800, color: T.textPrimary, lineHeight: 1.1 }}>{s.val}</div>
                      <div style={{ fontSize: '9px', color: T.textMuted, marginTop: '3px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>{s.label}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ ...cardStyle, padding: '12px 16px', marginBottom: '16px', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color: T.textMuted, textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                  <i className="ti ti-filter" style={{ marginRight: '5px', color: T.blue }} />Filter
                </span>
                <select style={selectStyle} value={filterInvestor} onChange={e => setFilterInvestor(e.target.value)}>
                  <option value="">All Investors</option>
                  {investors.map(i => <option key={i}>{i}</option>)}
                </select>
                <select style={selectStyle} value={filterInstaller} onChange={e => setFilterInstaller(e.target.value)}>
                  <option value="">All Installers</option>
                  {installers.map(i => <option key={i}>{i}</option>)}
                </select>
                <select style={selectStyle} value={filterOverviewContract} onChange={e => setFilterOverviewContract(e.target.value)}>
                  <option value="">All Contracts</option>
                  <option>PPA</option><option>RTO</option>
                </select>
                {(filterInvestor || filterInstaller || filterOverviewContract) && (
                  <button onClick={() => { setFilterInvestor(''); setFilterInstaller(''); setFilterOverviewContract('') }}
                    style={{ ...selectStyle, background: 'rgba(239,68,68,0.1)', border: `1px solid rgba(239,68,68,0.3)`, color: T.red, cursor: 'pointer' }}>
                    Clear ×
                  </button>
                )}
                <span style={{ fontSize: '11px', color: T.textMuted, marginLeft: 'auto' }}>Showing {filteredOverview.length} of {sites.length} sites</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: '10px', marginBottom: '18px' }}>
                {[
                  { label: 'Total Sites', val: filteredOverview.length, sub: `${filteredOverview.filter(s=>s.status==='active').length} active`, accent: T.yellow },
                  { label: 'Capacity (MWp)', val: (fCap/1000).toFixed(2), accent: T.blue },
                  { label: 'BESS (MWh)', val: (fBess/1000000).toFixed(2), accent: T.green },
                  { label: 'PPA Sites', val: fPpa, accent: T.blue },
                  { label: 'RTO Sites', val: fRto, accent: T.green },
                  { label: 'Inactive Sites', val: filteredOverview.filter(s=>s.status==='inactive').length, accent: T.red },
                ].map(k => (
                  <div key={k.label} style={{ ...cardStyle, padding: '14px 16px', borderTop: `3px solid ${k.accent}` }}>
                    <div style={{ fontSize: '10px', color: T.textMuted, marginBottom: '6px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{k.label}</div>
                    <div style={{ fontSize: '28px', fontWeight: 800, color: k.accent }}>{k.val}</div>
                    {k.sub && <div style={{ fontSize: '10px', color: T.textMuted, marginTop: '2px' }}>{k.sub}</div>}
                  </div>
                ))}
              </div>

              <div style={{ ...cardStyle, padding: '20px', marginBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '4px' }}>
                  <div style={{ ...cardTitleStyle, marginBottom: 0 }}>
                    <i className="ti ti-map-pin" style={{ color: T.blue }} />
                    {provMetric === 'count' ? 'Sites by province' : provMetric === 'mwp' ? 'PV capacity by province' : 'BESS by province'}
                  </div>
                  <div style={{ display: 'inline-flex', background: T.bgMuted, border: `1px solid ${T.border}`, borderRadius: '8px', padding: '3px' }}>
                    {[['count', 'Site Count'], ['mwp', 'PV Capacity'], ['bess', 'BESS']].map(([k, label]) => (
                      <button key={k} onClick={() => setProvMetric(k)}
                        style={{ padding: '5px 12px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 700, background: provMetric === k ? T.blue : 'transparent', color: provMetric === k ? '#fff' : T.textSecondary, transition: 'all 0.15s' }}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{ fontSize: '10px', color: T.textMuted, marginBottom: '8px' }}>
                  {provMetric === 'count' ? 'Number of installations per province' : provMetric === 'mwp' ? 'Installed PV capacity (MWp) per province' : 'Installed battery storage (MWh) per province'}
                </div>
                <div className="map-grid" style={{ marginTop: '4px' }}>
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: T.textSecondary, textAlign: 'center', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.6px' }}>South Africa</div>
                    <div className="map-box"><canvas id="provSitesChartZA" /></div>
                  </div>
                  <div className="map-divider">
                    <div style={{ fontSize: '12px', fontWeight: 700, color: T.textSecondary, textAlign: 'center', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.6px' }}>Zambia</div>
                    <div className="map-box"><canvas id="provSitesChartZM" /></div>
                  </div>
                  <div className="map-divider">
                    <div style={{ fontSize: '12px', fontWeight: 700, color: T.textSecondary, textAlign: 'center', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.6px' }}>Botswana</div>
                    <div className="map-box"><canvas id="provSitesChartBW" /></div>
                  </div>
                </div>
              </div>

              <div className="chart-grid-2" style={{ marginBottom: '14px' }}>
                <div style={{ ...cardStyle, padding: '18px' }}>
                  <div style={cardTitleStyle}><i className="ti ti-chart-donut" style={{ color: T.blue }} />By business type</div>
                  <div style={{ position: 'relative', height: '200px' }}><canvas id="bizChart" /></div>
                </div>
                <div style={{ ...cardStyle, padding: '18px' }}>
                  <div style={cardTitleStyle}><i className="ti ti-file-invoice" style={{ color: T.yellow }} />Contract split</div>
                  <div style={{ position: 'relative', height: '200px' }}><canvas id="contractChart" /></div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '14px' }}>
                <div style={{ ...cardStyle, padding: '18px' }}>
                  <div style={cardTitleStyle}><i className="ti ti-users" style={{ color: T.green }} />By investor</div>
                  <div style={{ position: 'relative', height: '260px' }}><canvas id="investorChart" /></div>
                </div>
              </div>
            </div>
          )}

          {activePage === 'sites' && (
            <div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: T.textWhite, marginBottom: '2px' }}>All Sites</div>
              <div style={{ fontSize: '12px', color: T.textSecondary, marginBottom: '18px' }}>Complete portfolio — {sites.length} solar installations</div>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '14px', flexWrap: 'wrap' }}>
                <input type="text" placeholder="Search site name or location..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                  style={{ padding: '7px 12px', border: `1px solid ${T.border}`, borderRadius: '8px', fontSize: '12px', color: T.textPrimary, background: T.bgInput, flex: 1, minWidth: '160px', outline: 'none' }} />
                <select value={filterType} onChange={e => setFilterType(e.target.value)} style={selectStyle}>
                  <option value="">All Types</option>
                  {['Retail','Manufacture','Residential','Commercial','Agricultural'].map(t => <option key={t}>{t}</option>)}
                </select>
                <select value={filterContract} onChange={e => setFilterContract(e.target.value)} style={selectStyle}>
                  <option value="">All Contracts</option>
                  <option>PPA</option><option>RTO</option>
                </select>
                <select value={filterProvince} onChange={e => setFilterProvince(e.target.value)} style={selectStyle}>
                  <option value="">All Provinces</option>
                  {siteProvinces.map(p => <option key={p}>{p}</option>)}
                </select>
                <select value={siteInvestor} onChange={e => setSiteInvestor(e.target.value)} style={selectStyle}>
                  <option value="">All Investors</option>
                  {sitesInvestorList.map(p => <option key={p}>{p}</option>)}
                </select>
                <select value={filterPowerLimit} onChange={e => setFilterPowerLimit(e.target.value)} style={selectStyle}>
                  <option value="">All Power Limits</option>
                  {sitePowerLimits.map(p => <option key={p}>{p}</option>)}
                </select>
                <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} style={selectStyle}>
                  <option value="">All Statuses</option>
                  <option value="active">Active</option><option value="inactive">Inactive</option>
                </select>
                {(searchQuery || filterType || filterContract || filterProvince || siteInvestor || filterPowerLimit || filterStatus) && (
                  <button onClick={() => { setSearchQuery(''); setFilterType(''); setFilterContract(''); setFilterProvince(''); setSiteInvestor(''); setFilterPowerLimit(''); setFilterStatus('') }}
                    style={{ ...selectStyle, background: 'rgba(239,68,68,0.1)', border: `1px solid rgba(239,68,68,0.3)`, color: T.red, cursor: 'pointer' }}>Clear ×</button>
                )}
              </div>
              <div style={{ fontSize: '11px', color: T.textMuted, marginBottom: '8px' }}>Showing {filteredSites.length} of {sites.length} sites · scroll sideways to see all columns</div>
              <div className="sites-scroll" style={{ ...cardStyle, overflow: 'auto', maxHeight: '70vh' }}>
                <table style={{ borderCollapse: 'collapse', fontSize: '12px', minWidth: '2400px' }}>
                  <thead>
                    <tr style={{ background: T.bgMuted, borderBottom: `2px solid ${T.border}` }}>
                      {[
                        { label: 'Site Name', key: 'name' },
                        { label: 'Capacity', key: 'capacity' },
                        { label: 'PV Inverter (kW)', key: null },
                        { label: 'BESS (kWh)', key: 'bess' },
                        { label: 'Battery', key: null },
                        { label: 'Battery Inv. Size', key: null },
                        { label: 'Generator', key: null },
                        { label: 'Genset Kit', key: null },
                        { label: 'Country', key: null },
                        { label: 'Province', key: 'province' },
                        { label: 'Location', key: null },
                        { label: 'Meter', key: null },
                        { label: 'Contract', key: 'contract' },
                        { label: 'Business Type', key: 'type' },
                        { label: 'Operational', key: null },
                        { label: 'Sales Type', key: null },
                        { label: 'Investor', key: 'investor' },
                        { label: 'Project #', key: null },
                        { label: 'Commissioned', key: null },
                        { label: 'Installer', key: null },
                        { label: 'Platform', key: null },
                        { label: 'Offtake Guar.', key: null },
                        { label: 'Age', key: 'age' },
                        { label: 'Soiling', key: 'soiling' },
                        { label: 'Shading', key: 'shading' },
                        { label: 'Power Limit', key: 'power' },
                        { label: 'Status', key: 'status' },
                      ].map(h => (
                        <th key={h.label} onClick={h.key ? () => toggleSiteSort(h.key) : undefined}
                          style={{ textAlign: 'left', padding: '9px 10px', fontSize: '10px', color: h.key && siteSort.key === h.key ? T.blue : T.textMuted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.7px', cursor: h.key ? 'pointer' : 'default', userSelect: 'none', whiteSpace: 'nowrap', position: 'sticky', top: 0, background: T.bgMuted, zIndex: 1, boxShadow: `inset 0 -2px 0 ${T.border}` }}>
                          {h.label} {h.key ? (siteSort.key === h.key ? (siteSort.dir === 'asc' ? '▲' : '▼') : <span style={{ opacity: 0.3 }}>⇅</span>) : ''}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSites.map(site => {
                      const cell = (v) => <td style={{ padding: '8px 10px', color: T.textSecondary, whiteSpace: 'nowrap' }}>{v != null && v !== '' ? v : '—'}</td>
                      const wear = (v) => <td style={{ padding: '8px 10px', whiteSpace: 'nowrap', fontWeight: 600, color: /high/i.test(v||'') ? T.red : /medium/i.test(v||'') ? T.orange : /low/i.test(v||'') ? T.green : T.textMuted }}>{v || '--'}</td>
                      return (
                      <tr key={site.name ?? site.id} className="tbl-row" style={{ cursor: 'pointer', borderBottom: `1px solid ${T.border}` }} onClick={() => window.location.href = `/sites/${site.id}`}>
                        <td style={{ padding: '8px 10px', fontWeight: 600, color: T.blue, whiteSpace: 'nowrap' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                            {site.name}
                            <i className="ti ti-file-spreadsheet" title="Download site Excel report"
                              onClick={(e) => { e.stopPropagation(); exportSiteExcel(site.name) }}
                              style={{ fontSize: '15px', color: T.green, cursor: 'pointer' }} />
                          </span>
                        </td>
                        <td style={{ padding: '8px 10px', color: T.textPrimary, whiteSpace: 'nowrap' }}>{site.capacity_kw != null ? `${site.capacity_kw} kWp` : '—'}</td>
                        {cell(site.pv_inverter_kw != null ? `${site.pv_inverter_kw} kW` : null)}
                        {cell(site.battery_size_wh > 0 ? (site.battery_size_wh/1000).toFixed(1) : null)}
                        {cell(site.inverter_brand)}
                        {cell(site.battery_inverter_size)}
                        {cell(site.generator_size)}
                        {cell(site.genset_setpoint_kit)}
                        {cell(site.country)}
                        {cell(site.province)}
                        <td style={{ padding: '8px 10px', color: T.textSecondary, maxWidth: '260px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={site.location || ''}>{site.location || '—'}</td>
                        {cell(site.meter)}
                        {cell(site.system_type)}
                        <td style={{ padding: '8px 10px' }}>{typeBadge(site.business_type)}</td>
                        {cell(site.operational_status)}
                        {cell(site.sales_type)}
                        {cell(site.investment_party)}
                        {cell(site.project_number)}
                        {cell(site.commissioned_date)}
                        {cell(site.installer_name)}
                        {cell(site.platform)}
                        {cell(site.offtake_guarantee)}
                        <td style={{ padding: '8px 10px', color: T.textSecondary, whiteSpace: 'nowrap' }} title={site.commissioned_date ? `Commissioned ${site.commissioned_date}` : ''}>{fmtAge(site)}</td>
                        {wear(site.soiling_intensity)}
                        {wear(site.shading)}
                        {cell(site.power_limit)}
                        <td style={{ padding: '8px 10px' }}>{statusBadge(site.status)}</td>
                      </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activePage === 'performance' && (
            <div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: T.textWhite, marginBottom: '2px' }}>Performance Overview</div>
              <div style={{ fontSize: '12px', color: T.textSecondary, marginBottom: '18px' }}>Monthly production data — measured vs expected across all sites</div>

              <div style={{ ...cardStyle, padding: '12px 16px', marginBottom: '16px', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color: T.textMuted, textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                  <i className="ti ti-filter" style={{ marginRight: '5px', color: T.blue }} />Filter
                </span>
                <select style={selectStyle} value={pfFilterInvestor} onChange={e => setPfFilterInvestor(e.target.value)}>
                  <option value="">All Investors</option>
                  {investors.map(i => <option key={i}>{i}</option>)}
                </select>
                <select style={selectStyle} value={pfFilterDate} onChange={e => setPfFilterDate(e.target.value)}>
                  <option value="">All Dates</option>
                  {perfDates.map(d => {
                    const [y, m] = d.split('-')
                    return <option key={d} value={d}>{monthNames[parseInt(m)-1]}-{y.slice(2)}</option>
                  })}
                </select>
                <select style={selectStyle} value={pfFilterBand} onChange={e => setPfFilterBand(e.target.value)}>
                  <option value="">All PF Bands</option>
                  <option>Expected</option><option>Moderate</option><option>Poor</option>
                </select>
                <select style={selectStyle} value={pfFilterDiscussion} onChange={e => setPfFilterDiscussion(e.target.value)}>
                  <option value="">All Discussion</option>
                  <option value="yes">Needs Discussion</option>
                  <option value="no">No Discussion</option>
                </select>
                {(pfFilterInvestor || pfFilterDate || pfFilterBand || pfFilterDiscussion) && (
                  <button onClick={() => { setPfFilterInvestor(''); setPfFilterDate(''); setPfFilterBand(''); setPfFilterDiscussion('') }}
                    style={{ ...selectStyle, background: 'rgba(239,68,68,0.1)', border: `1px solid rgba(239,68,68,0.3)`, color: T.red, cursor: 'pointer' }}>
                    Clear ×
                  </button>
                )}
                <span style={{ fontSize: '11px', color: T.textMuted, marginLeft: 'auto' }}>{filteredPerf.length} records</span>
              </div>

              {perfLoading ? (
                <div style={{ textAlign: 'center', padding: '60px', color: T.textSecondary }}>Loading performance data...</div>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: '10px', marginBottom: '18px' }}>
                    {[
                      { label: 'Total Records', val: filteredPerf.length, accent: T.blue },
                      { label: 'Expected', val: pfExp, accent: T.blue },
                      { label: 'Moderate', val: pfMod, accent: T.yellow },
                      { label: 'Poor', val: pfPoor, accent: T.red },
                      { label: 'Inactive', val: pfInactive, accent: T.grey },
                      { label: 'Avg Performance', val: `${pfAvgPerf}%`, accent: T.green },
                      { label: 'Total Measured', val: pfTotalMeasured > 0 ? `${(pfTotalMeasured/1000).toFixed(0)}k kWh` : '—', accent: T.green },
                    ].map(k => (
                      <div key={k.label} style={{ ...cardStyle, padding: '14px 16px', borderTop: `3px solid ${k.accent}` }}>
                        <div style={{ fontSize: '10px', color: T.textMuted, marginBottom: '6px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{k.label}</div>
                        <div style={{ fontSize: '26px', fontWeight: 800, color: k.accent }}>{k.val}</div>
                      </div>
                    ))}
                  </div>

                  <div className="chart-grid-2" style={{ marginBottom: '14px' }}>
                    <div style={{ ...cardStyle, padding: '18px' }}>
                      <div style={cardTitleStyle}><i className="ti ti-chart-donut" style={{ color: T.blue }} />PF Band breakdown</div>
                      <div style={{ position: 'relative', height: '200px' }}><canvas id="pfBandChart" /></div>
                    </div>
                    <div style={{ ...cardStyle, padding: '18px' }}>
                      <div style={cardTitleStyle}><i className="ti ti-chart-bar" style={{ color: T.blue }} />Measured vs Expected — top 10 sites</div>
                      <div style={{ position: 'relative', height: '200px' }}><canvas id="measVsExpChart" /></div>
                    </div>
                  </div>

                  <div style={{ ...cardStyle, overflow: 'hidden' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                      <thead>
                        <tr style={{ background: T.bgMuted, borderBottom: `2px solid ${T.border}` }}>
                          {[
                            { label: 'Site Name', key: 'site' },
                            { label: 'Investor', key: 'investor' },
                            { label: 'Date', key: 'date' },
                            { label: 'Measured (kWh)', key: 'measured' },
                            { label: 'Expected (kWh)', key: 'expected' },
                            { label: 'Performance %', key: 'perf' },
                            { label: 'PF Band', key: 'band' },
                            { label: 'Discussion', key: 'discussion' },
                          ].map(h => (
                            <th key={h.key} onClick={() => togglePfSort(h.key)} style={{ textAlign: 'left', padding: '9px 10px', fontSize: '10px', color: pfSort.key === h.key ? T.blue : T.textMuted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.7px', cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
                              {h.label} {pfSort.key === h.key ? (pfSort.dir === 'asc' ? '▲' : '▼') : <span style={{ opacity: 0.3 }}>⇅</span>}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {filteredPerf.length === 0 ? (
                          <tr><td colSpan={8} style={{ padding: '32px', textAlign: 'center', color: T.textMuted }}>No records match the selected filters</td></tr>
                        ) : sortedPerf.map((p) => (
                          <tr key={p.id ?? `${p.site_name}|${p.year}|${p.month}`} className="tbl-row" style={{ borderBottom: `1px solid ${T.border}` }}>
                            <td style={{ padding: '8px 10px', fontWeight: 600, color: T.blue }}>{p.site_name}</td>
                            <td style={{ padding: '8px 10px', color: T.textSecondary }}>{getInvestor(p) || '—'}</td>
                            <td style={{ padding: '8px 10px', color: T.textSecondary }}>{fmtDate(p.month, p.year)}</td>
                            <td style={{ padding: '8px 10px', fontWeight: 700, color: T.textPrimary }}>{p.kwh_produced != null ? p.kwh_produced.toLocaleString() : '—'}</td>
                            <td style={{ padding: '8px 10px', color: T.textSecondary }}>{p.expected_kwh != null ? p.expected_kwh.toLocaleString() : '—'}</td>
                            <td style={{ padding: '8px 10px', fontWeight: 700, color: p.performance_pct >= 90 ? T.green : p.performance_pct >= 70 ? T.yellow : T.red }}>
                              {p.performance_pct != null ? `${p.performance_pct.toFixed(1)}%` : '—'}
                            </td>
                            <td style={{ padding: '8px 10px' }}>{pfBadge(p.pf_band)}</td>
                            <td style={{ padding: '8px 10px' }}>
                              {isDiscuss(p)
                                ? <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: '4px', fontSize: '10px', fontWeight: 700, background: 'transparent', color: '#a86a1a', border: `1px solid rgba(240,130,10,0.4)` }}>Discuss</span>
                                : <span style={{ color: T.textMuted }}>—</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      {filteredPerf.length > 0 && (
                        <tfoot>
                          <tr style={{ background: T.bgMuted, borderTop: `2px solid ${T.border}` }}>
                            <td colSpan={3} style={{ padding: '9px 10px', fontSize: '11px', color: T.textSecondary, fontWeight: 700 }}>Total / Average</td>
                            <td style={{ padding: '9px 10px', fontSize: '11px', color: T.blue, fontWeight: 700 }}>{pfTotalMeasured.toLocaleString()} kWh</td>
                            <td style={{ padding: '9px 10px', fontSize: '11px', color: T.textSecondary }}>{pfTotalExpected.toLocaleString()} kWh</td>
                            <td style={{ padding: '9px 10px', fontSize: '11px', color: T.blue, fontWeight: 700 }}>{pfAvgPerf}%</td>
                            <td colSpan={2}></td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {activePage === 'siteperf' && (() => {
            const spSiteNames = [...new Set(perfData.map(p => p.site_name?.trim()).filter(Boolean))].sort()
            const investorFor = (name) => sites.find(s => s.name?.trim().toLowerCase() === (name || '').trim().toLowerCase())?.investment_party || null
            const spInvestorList = [...new Set(sites.map(s => s.investment_party).filter(Boolean))].sort()
            const spRecs = perfData.filter(p => p.site_name?.trim() === spSite)
            const spYears = [...new Set(spRecs.map(p => p.year))].sort()
            const yrSel = parseInt(spYear) || spYears[spYears.length - 1]
            const yrA = parseInt(spYearA) || spYears[spYears.length - 1]
            const yrB = parseInt(spYearB) || spYears[spYears.length - 2] || yrA
            const yrRecs = spRecs.filter(p => p.year === yrSel && p.kwh_produced != null)
            const spTotMeas = yrRecs.reduce((s, p) => s + (p.kwh_produced || 0), 0)
            const spTotExp = yrRecs.reduce((s, p) => s + (p.expected_kwh || 0), 0)
            const spDelta = spTotExp > 0 ? (((spTotMeas - spTotExp) / spTotExp) * 100).toFixed(1) : null
            const yoA = spRecs.filter(p => p.year === yrA && p.kwh_produced != null)
            const yoB = spRecs.filter(p => p.year === yrB && p.kwh_produced != null)
            const commonM = yoA.map(p => p.month).filter(m => yoB.some(q => q.month === m))
            const totA = yoA.filter(p => commonM.includes(p.month)).reduce((s, p) => s + p.kwh_produced, 0)
            const totB = yoB.filter(p => commonM.includes(p.month)).reduce((s, p) => s + p.kwh_produced, 0)
            const yoyDelta = totB > 0 ? (((totA - totB) / totB) * 100).toFixed(1) : null

            const miniStatStyle = { background: T.bgMuted, border: `1px solid ${T.border}`, borderRadius: '8px', padding: '10px 14px' }

            return (
              <div>
                <div style={{ fontSize: '20px', fontWeight: 800, color: T.textWhite, marginBottom: '2px' }}>Site Performance</div>
                <div style={{ fontSize: '12px', color: T.textSecondary, marginBottom: '18px' }}>Per-site production analysis — expected vs measured and year-on-year comparison</div>

                {perfLoading ? (
                  <div style={{ textAlign: 'center', padding: '60px', color: T.textSecondary }}>Loading performance data...</div>
                ) : (
                  <div className="sp-grid" style={{ display: 'grid', gridTemplateColumns: '240px 1fr', gap: '14px', alignItems: 'start' }}>

                    <div style={{ ...cardStyle, padding: '14px' }}>
                      {/* Phones: compact picker bar (current site, previous / next, open list) */}
                      {(() => {
                        const list = spSiteNames.filter(n => n.toLowerCase().includes(spSearch.toLowerCase()) && (!spInvestor || investorFor(n) === spInvestor))
                        const i = list.indexOf(spSite)
                        const pick = n => { setSpSite(n); setSpYear(''); setSpYearA(''); setSpYearB('') }
                        const navBtn = (dir, icon, label) => {
                          const target = i < 0 ? null : list[i + dir]
                          return (
                            <button onClick={() => target && pick(target)} disabled={!target} aria-label={label}
                              style={{ flexShrink: 0, width: '40px', height: '40px', borderRadius: '8px', border: `1px solid ${T.border}`, background: T.bgInput, color: target ? T.textPrimary : T.textMuted, opacity: target ? 1 : 0.45, cursor: target ? 'pointer' : 'default', fontSize: '18px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                              <i className={`ti ${icon}`} />
                            </button>
                          )
                        }
                        return (
                          <div className="sp-picker-toggle" style={{ alignItems: 'center', gap: '8px', marginBottom: spPickerOpen || !spSite ? '12px' : 0 }}>
                            {navBtn(-1, 'ti-chevron-left', 'Previous site')}
                            <button onClick={() => setSpPickerOpen(o => !o)} aria-expanded={spPickerOpen || !spSite}
                              style={{ flex: 1, minWidth: 0, height: '40px', borderRadius: '8px', border: `1px solid ${T.blue}`, background: 'rgba(43,127,212,0.10)', color: T.textPrimary, fontSize: '14px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', padding: '0 12px' }}>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{spSite || 'Select a site'}</span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: T.textMuted, fontWeight: 600, flexShrink: 0 }}>
                                {i >= 0 ? `${i + 1}/${list.length}` : `${list.length} sites`}<i className={`ti ${spPickerOpen || !spSite ? 'ti-chevron-up' : 'ti-chevron-down'}`} />
                              </span>
                            </button>
                            {navBtn(1, 'ti-chevron-right', 'Next site')}
                          </div>
                        )
                      })()}
                      <div className={`sp-list-wrap${spPickerOpen || !spSite ? ' open' : ''}`}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: T.blue, marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.8px' }}>Select Site</div>
                      <input type="text" placeholder="Search sites..." value={spSearch} onChange={e => setSpSearch(e.target.value)}
                        style={{ width: '100%', padding: '7px 10px', border: `1px solid ${T.border}`, borderRadius: '8px', fontSize: '12px', color: T.textPrimary, background: T.bgInput, outline: 'none', marginBottom: '8px' }} />
                      <select value={spInvestor} onChange={e => setSpInvestor(e.target.value)}
                        style={{ width: '100%', padding: '7px 10px', border: `1px solid ${T.border}`, borderRadius: '8px', fontSize: '12px', color: T.textPrimary, background: T.bgInput, outline: 'none', marginBottom: '10px' }}>
                        <option value="">All Investors</option>
                        {spInvestorList.map(inv => <option key={inv} value={inv}>{inv}</option>)}
                      </select>
                      <div className="sp-list" style={{ maxHeight: '460px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {spSiteNames.filter(n => n.toLowerCase().includes(spSearch.toLowerCase()) && (!spInvestor || investorFor(n) === spInvestor)).map(n => (
                          <div key={n} onClick={() => {
                            setSpSite(n); setSpYear(''); setSpYearA(''); setSpYearB(''); setSpPickerOpen(false)
                            if (isPhone) setTimeout(() => document.getElementById('sp-main')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
                          }}
                            style={{ padding: '8px 10px', border: `1px solid ${spSite === n ? T.blue : T.border}`, borderRadius: '6px', fontSize: '12px', cursor: 'pointer', background: spSite === n ? 'rgba(43,127,212,0.15)' : T.bgInput, color: spSite === n ? T.textWhite : T.textSecondary, fontWeight: spSite === n ? 600 : 400, transition: 'all 0.1s', textAlign: 'center' }}>
                            {n}
                          </div>
                        ))}
                      </div>
                      </div>
                    </div>

                    <div id="sp-main" style={{ scrollMarginTop: '68px', minWidth: 0 }}>
                      {!spSite ? (
                        <div style={{ ...cardStyle, padding: '60px', textAlign: 'center', color: T.textMuted }}>
                          <i className="ti ti-chart-line" style={{ fontSize: '40px', display: 'block', marginBottom: '12px', color: T.border }} />
                          Select a site from the list to view its performance
                        </div>
                      ) : (
                        <>
                          <div className="sp-card" style={{ ...cardStyle, padding: '18px', marginBottom: '14px' }}>
                            <div className="sp-card-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
                              <div style={{ ...cardTitleStyle, marginBottom: 0 }}>
                                <i className="ti ti-chart-bar" style={{ color: T.blue }} />Expected vs Measured — {spSite}
                              </div>
                              <div className="sp-controls" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                <span style={{ fontSize: '11px', color: T.textMuted, fontWeight: 600 }}>Year</span>
                                <select style={selectStyle} value={spYear || yrSel || ''} onChange={e => setSpYear(e.target.value)}>
                                  {spYears.map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                                <button onClick={() => exportSiteExcel(spSite)} style={{ padding: '7px 14px', background: 'transparent', color: T.green, border: `1px solid ${T.green}`, borderRadius: '8px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                                  <i className="ti ti-file-spreadsheet" style={{ marginRight: '5px' }} /><span className="sp-export-label">Export </span>Excel
                                </button>
                              </div>
                            </div>
                            <div className="sp-stats" style={{ display: 'flex', gap: '10px', marginBottom: '14px', flexWrap: 'wrap' }}>
                              <div style={miniStatStyle}>
                                <div style={{ fontSize: '10px', color: T.textMuted, marginBottom: '2px' }}>Total Measured</div>
                                <div style={{ fontSize: '18px', fontWeight: 700, color: T.textPrimary }}>{spTotMeas.toLocaleString()} kWh</div>
                              </div>
                              <div style={miniStatStyle}>
                                <div style={{ fontSize: '10px', color: T.textMuted, marginBottom: '2px' }}>Total Expected</div>
                                <div style={{ fontSize: '18px', fontWeight: 700, color: T.textPrimary }}>{spTotExp.toLocaleString()} kWh</div>
                              </div>
                              <div style={{ ...miniStatStyle, background: spDelta >= 0 ? 'rgba(125,194,66,0.08)' : 'rgba(239,68,68,0.08)', borderColor: spDelta >= 0 ? 'rgba(125,194,66,0.25)' : 'rgba(239,68,68,0.25)' }}>
                                <div style={{ fontSize: '10px', color: T.textMuted, marginBottom: '2px' }}>Δ vs Expected</div>
                                <div style={{ fontSize: '18px', fontWeight: 700, color: spDelta >= 0 ? T.green : T.red }}>
                                  {spDelta != null ? `${spDelta > 0 ? '+' : ''}${spDelta}%` : '—'}
                                </div>
                              </div>
                            </div>
                            <div className="sp-chart" style={{ position: 'relative', height: '260px' }}><canvas id="spExpMeasChart" /></div>
                          </div>

                          <div className="sp-card" style={{ ...cardStyle, padding: '18px' }}>
                            <div className="sp-card-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
                              <div style={{ ...cardTitleStyle, marginBottom: 0 }}>
                                <i className="ti ti-arrows-diff" style={{ color: T.blue }} />Year to Year Comparison
                              </div>
                              <div className="sp-controls" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                <span style={{ fontSize: '11px', color: T.textMuted, fontWeight: 600 }}>Compare</span>
                                <select style={selectStyle} value={spYearA || yrA || ''} onChange={e => setSpYearA(e.target.value)}>
                                  {spYears.map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                                <span style={{ fontSize: '11px', color: T.textMuted }}>vs</span>
                                <select style={selectStyle} value={spYearB || yrB || ''} onChange={e => setSpYearB(e.target.value)}>
                                  {spYears.map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                              </div>
                            </div>
                            <div className="sp-stats" style={{ display: 'flex', gap: '10px', marginBottom: '14px', flexWrap: 'wrap' }}>
                              <div style={miniStatStyle}>
                                <div style={{ fontSize: '10px', color: T.textMuted, marginBottom: '2px' }}>{yrA} Total (common months)</div>
                                <div style={{ fontSize: '18px', fontWeight: 700, color: T.textPrimary }}>{totA.toLocaleString()} kWh</div>
                              </div>
                              <div style={miniStatStyle}>
                                <div style={{ fontSize: '10px', color: T.textMuted, marginBottom: '2px' }}>{yrB} Total (common months)</div>
                                <div style={{ fontSize: '18px', fontWeight: 700, color: T.textPrimary }}>{totB.toLocaleString()} kWh</div>
                              </div>
                              <div style={{ ...miniStatStyle, background: yoyDelta >= 0 ? 'rgba(125,194,66,0.08)' : 'rgba(239,68,68,0.08)', borderColor: yoyDelta >= 0 ? 'rgba(125,194,66,0.25)' : 'rgba(239,68,68,0.25)' }}>
                                <div style={{ fontSize: '10px', color: T.textMuted, marginBottom: '2px' }}>Δ {yrA} vs {yrB}</div>
                                <div style={{ fontSize: '18px', fontWeight: 700, color: yoyDelta >= 0 ? T.green : T.red }}>
                                  {yoyDelta != null ? `${yoyDelta > 0 ? '+' : ''}${yoyDelta}%` : '—'}
                                </div>
                              </div>
                            </div>
                            <div className="sp-chart" style={{ position: 'relative', height: '260px' }}><canvas id="spYoYChart" /></div>
                          </div>

                          {(() => {
                            const monthRecs = [...spRecs].sort((a, b) => (b.year - a.year) || (b.month - a.month))
                            const seenMonths = new Map()
                            monthRecs.forEach(p => { const k = `${p.year}-${String(p.month).padStart(2, '0')}`; if (!seenMonths.has(k)) seenMonths.set(k, p) })
                            const cDates = [...seenMonths.keys()]
                            const selDate = (spCommentDate && cDates.includes(spCommentDate)) ? spCommentDate : (cDates[0] || '')
                            const selRec = seenMonths.get(selDate) || null
                            const hasAny = selRec && (selRec.comment || COMMENT_FIELDS.some(f => selRec[f.key] != null && selRec[f.key] !== ''))
                            return (
                              <div className="sp-card" style={{ ...cardStyle, padding: '18px', marginTop: '14px' }}>
                                <div className="sp-card-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
                                  <div style={{ ...cardTitleStyle, marginBottom: 0 }}>
                                    <i className="ti ti-message-2" style={{ color: T.blue }} />Technical Comments
                                  </div>
                                  <div className="sp-controls" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                    <span style={{ fontSize: '11px', color: T.textMuted, fontWeight: 600 }}>Date</span>
                                    <select style={selectStyle} value={selDate} onChange={e => setSpCommentDate(e.target.value)}>
                                      {cDates.length === 0 && <option value="">No data</option>}
                                      {cDates.map(d => {
                                        const [y, m] = d.split('-')
                                        return <option key={d} value={d}>{monthNames[parseInt(m)-1]}-{y.slice(2)}</option>
                                      })}
                                    </select>
                                  </div>
                                </div>
                                {selRec ? (
                                  <div style={{ background: T.bgMuted, border: `1px solid ${T.border}`, borderRadius: '8px', padding: '14px 16px' }}>
                                    {selRec.comment ? (
                                      <div style={{ fontSize: '13px', color: T.textPrimary, lineHeight: 1.7, whiteSpace: 'pre-line' }}>{selRec.comment}</div>
                                    ) : (
                                      <div style={{ display: 'grid', gap: '12px' }}>
                                        {COMMENT_FIELDS.map(f => {
                                          const val = selRec[f.key]
                                          const filled = val != null && val !== ''
                                          const dtRed = f.key === 'downtime_days' && filled && String(val) !== '0' && !/^(none|n\/a|-+)$/i.test(String(val))
                                          return (
                                            <div key={f.key}>
                                              <div style={{ fontSize: '10px', fontWeight: 700, color: dtRed ? T.red : T.textMuted, textTransform: 'uppercase', letterSpacing: '0.6px', marginBottom: '3px' }}>{f.label}</div>
                                              <div style={{ fontSize: '13px', color: filled ? T.textPrimary : T.textMuted, lineHeight: 1.6, whiteSpace: 'pre-line' }}>{filled ? String(val) : '—'}</div>
                                            </div>
                                          )
                                        })}
                                        {!hasAny && <div style={{ fontSize: '11px', color: T.textMuted, fontStyle: 'italic' }}>No technical comments recorded for this month.</div>}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div style={{ padding: '24px', textAlign: 'center', color: T.textMuted, fontSize: '12px' }}>
                                    No data recorded for this site yet
                                  </div>
                                )}
                              </div>
                            )
                          })()}
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })()}

          {activePage === 'offtake' && ogOverview && (() => {
            const all = [...ogData].sort((a, b) => (a.shortfall_kwh ?? 0) - (b.shortfall_kwh ?? 0))
            const tG = ogData.reduce((s, g) => s + (g.correct_kwh || 0), 0)
            const tA = ogData.reduce((s, g) => s + (g.actual_kwh || 0), 0)
            const tS = ogData.reduce((s, g) => s + (g.shortfall_kwh || 0), 0)
            const tU = ogData.reduce((s, g) => s + (g.unavailability_kwh || 0), 0)
            const meeting = ogData.filter(g => (g.shortfall_kwh ?? 0) >= 0).length
            const ach = tG > 0 ? ((tA / tG) * 100).toFixed(1) : '—'
            const genDate = new Date().toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })
            const navy = '#1a2a4a', grey = '#8a9aae'
            const kpi = (label, value, color) => (
              <div style={{ padding: '12px 16px', borderLeft: '1px solid #dde5ee' }}>
                <div style={{ fontSize: '8px', fontWeight: 700, color: grey, textTransform: 'uppercase', letterSpacing: '0.7px', marginBottom: '5px' }}>{label}</div>
                <div style={{ fontSize: '17px', fontWeight: 800, color }}>{value}</div>
              </div>
            )
            return (
              <div>
                <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                  <button onClick={() => setOgOverview(false)} style={{ ...selectStyle, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <i className="ti ti-arrow-left" />Back to Offtake Guarantees
                  </button>
                  <span style={{ fontSize: '14px', fontWeight: 700, color: T.textWhite }}>Portfolio Overview</span>
                  <button onClick={() => window.print()} style={{ marginLeft: 'auto', padding: '8px 18px', background: T.blue, color: '#fff', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
                    <i className="ti ti-printer" style={{ marginRight: '6px' }} />Print / Save PDF
                  </button>
                </div>

                <div className="print-area" style={{ background: '#fff', color: navy, border: `1px solid ${T.border}`, borderRadius: '12px', padding: '32px', maxWidth: '1150px', margin: '0 auto' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '3px solid #2B7FD4', paddingBottom: '18px', marginBottom: '22px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <img src="/sosimple-icon.png" alt="Sosimple" width="44" height="50" style={{ height: '50px', width: 'auto', display: 'block' }} />
                      <div>
                        <div style={{ fontSize: '18px', fontWeight: 800, color: '#2B7FD4' }}>Sosimple Energy</div>
                        <div style={{ fontSize: '8px', color: '#7DC242', fontWeight: 600, letterSpacing: '1px', textTransform: 'uppercase' }}>Cheap energy. Clean business.</div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', fontSize: '9px', color: '#7a9aba', lineHeight: 1.7 }}>
                      Generated: {genDate}<br />
                      Guarantee Period: <b style={{ color: navy }}>July 2025 – June 2026</b>
                    </div>
                  </div>

                  <div style={{ fontSize: '16px', fontWeight: 700, color: navy, marginBottom: '18px' }}>Offtake Guarantee — Portfolio Overview</div>

                  <div style={{ fontSize: '10px', fontWeight: 800, color: navy, textTransform: 'uppercase', letterSpacing: '0.8px', borderTop: '2px solid #2B7FD4', paddingTop: '10px', marginBottom: '10px' }}>Portfolio Summary</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', marginBottom: '24px', border: '1px solid #dde5ee', borderRadius: '6px', overflow: 'hidden' }}>
                    {kpi('Sites', ogData.length, navy)}
                    {kpi('Meeting Guarantee', `${meeting} / ${ogData.length}`, meeting === ogData.length ? '#3a9b3a' : '#f0820a')}
                    {kpi('Guaranteed', fmtKWh(tG), navy)}
                    {kpi('Actual', fmtKWh(tA), '#2B7FD4')}
                    {kpi('Net Shortfall', fmtKWh(tS != null ? Math.abs(tS) : null), tS >= 0 ? '#3a9b3a' : '#d23b3b')}
                    {kpi('Achievement', `${ach} %`, parseFloat(ach) >= 100 ? '#3a9b3a' : parseFloat(ach) >= 90 ? '#f0820a' : '#d23b3b')}
                  </div>

                  <div style={{ fontSize: '10px', fontWeight: 800, color: navy, textTransform: 'uppercase', letterSpacing: '0.8px', borderTop: '2px solid #2B7FD4', paddingTop: '10px', marginBottom: '10px' }}>Site Breakdown</div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
                    <thead>
                      <tr style={{ background: '#f4f8fc', borderBottom: '2px solid #2B7FD4' }}>
                        {['Site', 'Guaranteed kWh', 'Unavailability kWh', 'Corrected kWh', 'Actual kWh', 'Shortfall kWh', 'Perf %', 'Status'].map((h, i) => (
                          <th key={h} style={{ textAlign: i === 0 ? 'left' : 'right', padding: '7px 9px', fontSize: '9px', color: '#5a7aaa', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.4px' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {all.map(g => {
                        const meet = (g.shortfall_kwh ?? 0) >= 0
                        const pr = g.performance_rate != null ? parseFloat(g.performance_rate)
                          : (g.correct_kwh > 0 && g.actual_kwh != null ? (g.actual_kwh / g.correct_kwh) * 100 : null)
                        const rc = (v, opts = {}) => <td style={{ padding: '6px 9px', textAlign: 'right', color: opts.color || '#33475f', fontWeight: opts.weight || 400, whiteSpace: 'nowrap' }}>{v}</td>
                        return (
                          <tr key={g.id} style={{ borderBottom: '1px solid #e8eef6' }}>
                            <td style={{ padding: '6px 9px', fontWeight: 600, color: navy, whiteSpace: 'nowrap' }}>{g.site_name}</td>
                            {rc(g.guaranteed_kwh != null ? Math.round(g.guaranteed_kwh).toLocaleString() : '—')}
                            {rc(g.unavailability_kwh ? Math.round(g.unavailability_kwh).toLocaleString() : '—', { color: g.unavailability_kwh ? '#f0820a' : '#9ab0c8' })}
                            {rc(g.correct_kwh != null ? Math.round(g.correct_kwh).toLocaleString() : '—', { weight: 700, color: navy })}
                            {rc(g.actual_kwh != null ? Math.round(g.actual_kwh).toLocaleString() : '—', { weight: 700, color: '#2B7FD4' })}
                            {rc(g.shortfall_kwh != null ? Math.round(g.shortfall_kwh).toLocaleString() : '—', { weight: 700, color: meet ? '#3a9b3a' : '#d23b3b' })}
                            {rc(pr != null ? pr.toFixed(0) : '—', { color: pr == null ? '#9ab0c8' : pr >= 100 ? '#3a9b3a' : pr >= 90 ? '#f0820a' : '#d23b3b', weight: 700 })}
                            <td style={{ padding: '6px 9px', textAlign: 'right' }}>
                              <span style={{ fontSize: '9px', fontWeight: 700, color: meet ? '#3a9b3a' : '#d23b3b' }}>{meet ? 'Meeting' : 'Shortfall'}</span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                    <tfoot>
                      <tr style={{ background: '#f4f8fc', borderTop: '2px solid #2B7FD4' }}>
                        <td style={{ padding: '8px 9px', fontWeight: 800, color: navy }}>Total ({ogData.length})</td>
                        <td style={{ padding: '8px 9px', textAlign: 'right', fontWeight: 700, color: navy }}>{Math.round(ogData.reduce((s,g)=>s+(g.guaranteed_kwh||0),0)).toLocaleString()}</td>
                        <td style={{ padding: '8px 9px', textAlign: 'right', fontWeight: 700, color: '#f0820a' }}>{Math.round(tU).toLocaleString()}</td>
                        <td style={{ padding: '8px 9px', textAlign: 'right', fontWeight: 800, color: navy }}>{Math.round(tG).toLocaleString()}</td>
                        <td style={{ padding: '8px 9px', textAlign: 'right', fontWeight: 800, color: '#2B7FD4' }}>{Math.round(tA).toLocaleString()}</td>
                        <td style={{ padding: '8px 9px', textAlign: 'right', fontWeight: 800, color: tS >= 0 ? '#3a9b3a' : '#d23b3b' }}>{Math.round(tS).toLocaleString()}</td>
                        <td style={{ padding: '8px 9px', textAlign: 'right', fontWeight: 800, color: parseFloat(ach) >= 100 ? '#3a9b3a' : parseFloat(ach) >= 90 ? '#f0820a' : '#d23b3b' }}>{ach}</td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>

                  <div style={{ fontSize: '9px', color: '#9ab0c8', borderTop: '1px solid #dde5ee', paddingTop: '12px', marginTop: '16px', lineHeight: 1.7 }}>
                    Sites are listed worst-shortfall first. The corrected guarantee is the contractual guarantee less grid/inverter unavailability outside Sosimple's control; shortfall is measured against the corrected guarantee. Portfolio achievement is total actual generation as a percentage of total corrected guarantee.<br />
                    © {new Date().getFullYear()} Sosimple Energy — Cheap energy. Clean business.
                  </div>
                </div>
              </div>
            )
          })()}

          {activePage === 'offtake' && ogSelected && (() => {
            const g = ogSelected
            const site = sites.find(s => s.name?.trim().toLowerCase() === (g.site_name || '').trim().toLowerCase())
            const months = ogMonthlyRows(g.site_name)
            const totMeasured = months.reduce((s, r) => s + (r.measured || 0), 0)
            const totExpected = months.reduce((s, r) => s + (r.expected || 0), 0)
            const perfRate = g.performance_rate != null ? parseFloat(g.performance_rate)
              : (g.correct_kwh > 0 && g.actual_kwh != null ? (g.actual_kwh / g.correct_kwh) * 100 : null)
            const genDate = new Date().toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })
            const navy = '#1a2a4a', grey = '#8a9aae'
            const sumBlock = (label, value, color) => (
              <div key={label} style={{ padding: '12px 18px', borderLeft: `1px solid #dde5ee` }}>
                <div style={{ fontSize: '8px', fontWeight: 700, color: grey, textTransform: 'uppercase', letterSpacing: '0.8px', marginBottom: '6px' }}>{label}</div>
                <div style={{ fontSize: '17px', fontWeight: 800, color }}>{value}</div>
              </div>
            )
            return (
              <div>
                <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                  <button onClick={() => setOgSelected(null)} style={{ ...selectStyle, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <i className="ti ti-arrow-left" />Back to Offtake Guarantees
                  </button>
                  <span style={{ fontSize: '14px', fontWeight: 700, color: T.textWhite }}>{g.site_name}</span>
                  <button onClick={() => window.print()} style={{ marginLeft: 'auto', padding: '8px 18px', background: T.blue, color: '#fff', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
                    <i className="ti ti-printer" style={{ marginRight: '6px' }} />Print / Save PDF
                  </button>
                </div>

                <div className="print-area" style={{ background: '#fff', color: navy, border: `1px solid ${T.border}`, borderRadius: '12px', padding: '32px', maxWidth: '1150px', margin: '0 auto' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '3px solid #2B7FD4', paddingBottom: '18px', marginBottom: '22px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <img src="/sosimple-icon.png" alt="Sosimple" width="44" height="50" style={{ height: '50px', width: 'auto', display: 'block' }} />
                      <div>
                        <div style={{ fontSize: '18px', fontWeight: 800, color: '#2B7FD4' }}>Sosimple Energy</div>
                        <div style={{ fontSize: '8px', color: '#7DC242', fontWeight: 600, letterSpacing: '1px', textTransform: 'uppercase' }}>Cheap energy. Clean business.</div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', fontSize: '9px', color: '#7a9aba', lineHeight: 1.7 }}>
                      Generated: {genDate}<br />
                      Guarantee Period: <b style={{ color: navy }}>July 2025 – June 2026</b>
                    </div>
                  </div>

                  <div style={{ fontSize: '16px', fontWeight: 700, color: navy, marginBottom: '18px' }}>Offtake Guarantee Report</div>

                  <div style={{ fontSize: '10px', fontWeight: 800, color: navy, textTransform: 'uppercase', letterSpacing: '0.8px', borderTop: '2px solid #2B7FD4', paddingTop: '10px', marginBottom: '10px' }}>Site Information</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', marginBottom: '24px', border: '1px solid #dde5ee', borderRadius: '6px', overflow: 'hidden' }}>
                    {sumBlock('Site Name', g.site_name, navy)}
                    {sumBlock('Address', site?.location || '—', navy)}
                    {sumBlock('System Size', site?.capacity_kw != null ? `${site.capacity_kw} kWp` : '—', navy)}
                  </div>

                  <div style={{ fontSize: '10px', fontWeight: 800, color: navy, textTransform: 'uppercase', letterSpacing: '0.8px', borderTop: '2px solid #2B7FD4', paddingTop: '10px', marginBottom: '10px' }}>Energy Delivery Summary</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', marginBottom: '24px', border: '1px solid #dde5ee', borderRadius: '6px', overflow: 'hidden' }}>
                    {sumBlock('Guaranteed Output', fmtKWh(g.correct_kwh), navy)}
                    {sumBlock('Actual Generation', fmtKWh(g.actual_kwh), '#2B7FD4')}
                    {sumBlock('Shortfall Volume', fmtKWh(g.shortfall_kwh != null ? Math.abs(g.shortfall_kwh) * ((g.shortfall_kwh ?? 0) < 0 ? 1 : 0) : null), '#d23b3b')}
                    {sumBlock('Performance Rate', perfRate != null ? `${perfRate.toFixed(1)} %` : '—', '#f0820a')}
                  </div>

                  <div style={{ fontSize: '10px', fontWeight: 800, color: navy, textTransform: 'uppercase', letterSpacing: '0.8px', borderTop: '2px solid #2B7FD4', paddingTop: '10px', marginBottom: '10px' }}>Guarantee Adjustment</div>
                  {(() => {
                    const asBuilt = g.as_built_kwh
                    const guar = g.guaranteed_kwh
                    const unavail = g.unavailability_kwh || 0
                    const corrected = g.correct_kwh
                    const actual = g.actual_kwh
                    const shortfall = g.shortfall_kwh
                    const step = (label, value, color, sign) => (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, minWidth: 0 }}>
                        {sign && <div style={{ fontSize: '15px', fontWeight: 700, color: '#9ab0c8', marginBottom: '2px' }}>{sign}</div>}
                        <div style={{ fontSize: '8px', fontWeight: 700, color: grey, textTransform: 'uppercase', letterSpacing: '0.5px', textAlign: 'center', marginBottom: '4px', lineHeight: 1.3 }}>{label}</div>
                        <div style={{ fontSize: '14px', fontWeight: 800, color, textAlign: 'center' }}>{fmtKWh(value)}</div>
                      </div>
                    )
                    return (
                      <div style={{ border: '1px solid #dde5ee', borderRadius: '6px', padding: '16px 14px', marginBottom: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '4px', flexWrap: 'nowrap' }}>
                          {step('Contractual Guarantee', guar != null ? guar : asBuilt, navy)}
                          {step('Grid / Inverter Unavailability', unavail, '#f0820a', '−')}
                          {step('Corrected Guarantee', corrected, '#2B7FD4', '=')}
                          {step('Actual Generation', actual, '#2B7FD4', 'vs')}
                          {step('Shortfall', shortfall != null ? Math.abs(shortfall) : null, (shortfall ?? 0) >= 0 ? '#3a9b3a' : '#d23b3b', (shortfall ?? 0) >= 0 ? '↑' : '↓')}
                        </div>
                      </div>
                    )
                  })()}
                  <div style={{ fontSize: '9px', color: '#9ab0c8', lineHeight: 1.6, marginBottom: '24px' }}>
                    The contractual guarantee is reduced by periods of grid or inverter unavailability (outside Sosimple's control) to give the corrected guarantee against which actual generation is measured. The shortfall is the difference between corrected guarantee and actual generation.
                    {(g.shortfall_kwh ?? 0) >= 0 ? ' This site met or exceeded its corrected guarantee for the period.' : ''}
                  </div>

                  <div style={{ fontSize: '10px', fontWeight: 800, color: navy, textTransform: 'uppercase', letterSpacing: '0.8px', borderTop: '2px solid #2B7FD4', paddingTop: '10px', marginBottom: '10px' }}>Itemised Analysis — Monthly Generation</div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', marginBottom: '20px', tableLayout: 'fixed' }}>
                    <thead>
                      <tr style={{ background: '#f4f8fc', borderBottom: '2px solid #2B7FD4' }}>
                        {[
                          { label: 'Month', w: '7%' },
                          { label: 'Measured kWh', w: '8%' },
                          { label: 'Expected kWh', w: '8%' },
                          { label: 'Availability', w: '13%' },
                          { label: 'Downtime (days)', w: '7%' },
                          { label: 'Cause of Downtime', w: '13%' },
                          { label: 'Technical Events', w: '14%' },
                          { label: 'Energy Impact', w: '15%' },
                          { label: 'Other Comments', w: '15%' },
                        ].map(h => (
                          <th key={h.label} style={{ width: h.w, textAlign: 'left', padding: '7px 8px', fontSize: '9px', color: '#5a7aaa', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{h.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {months.map(r => {
                        const cell = (v, opts = {}) => (
                          <td style={{ padding: '7px 8px', color: opts.color || '#5a7aaa', fontWeight: opts.weight || 400, fontSize: '10px', whiteSpace: 'pre-line', verticalAlign: 'top', wordBreak: 'break-word', ...opts.style }}>{v != null && v !== '' ? v : '—'}</td>
                        )
                        return (
                          <tr key={`${r.y}-${r.m}`} style={{ borderBottom: '1px solid #e8eef6' }}>
                            <td style={{ padding: '7px 8px', fontWeight: 600, color: navy, whiteSpace: 'nowrap', verticalAlign: 'top', fontSize: '10px' }}>{monthNames[r.m - 1]} {r.y}</td>
                            {cell(r.measured != null ? Math.round(r.measured).toLocaleString() : null, { color: navy, weight: 700 })}
                            {cell(r.expected != null ? Math.round(r.expected).toLocaleString() : null)}
                            {cell(r.availability)}
                            {cell(r.downtime_days, { color: r.downtime_days && r.downtime_days !== '0' && !/^(none|n\/a|-+)$/i.test(r.downtime_days) ? '#d23b3b' : '#5a7aaa', weight: r.downtime_days && r.downtime_days !== '0' && !/^(none|n\/a|-+)$/i.test(r.downtime_days) ? 700 : 400 })}
                            {cell(r.cause)}
                            {cell(r.technical)}
                            {cell(r.energy_impact)}
                            {cell(r.other)}
                          </tr>
                        )
                      })}
                    </tbody>
                    <tfoot>
                      <tr style={{ background: '#f4f8fc', borderTop: '2px solid #2B7FD4' }}>
                        <td style={{ padding: '8px 8px', fontSize: '10px', fontWeight: 800, color: navy }}>Total</td>
                        <td style={{ padding: '8px 8px', fontSize: '10px', fontWeight: 800, color: navy }}>{Math.round(totMeasured).toLocaleString()}</td>
                        <td style={{ padding: '8px 8px', fontSize: '10px', fontWeight: 700, color: '#5a7aaa' }}>{Math.round(totExpected).toLocaleString()}</td>
                        <td colSpan={6}></td>
                      </tr>
                    </tfoot>
                  </table>

                  <div style={{ fontSize: '10px', color: '#9ab0c8', borderTop: '1px solid #dde5ee', paddingTop: '12px', lineHeight: 1.7 }}>
                    This report reflects the offtake guarantee position for {g.site_name} over the guarantee period July 2025 – June 2026.
                    Guaranteed output is corrected for expected utilisation ({g.expected_utilisation != null ? `${parseFloat(g.expected_utilisation).toFixed(1)}%` : '—'}) and system age ({g.og_age != null ? `${parseFloat(g.og_age).toFixed(1)} yrs` : '—'}).
                    {g.notes ? ` Notes: ${g.notes}` : ''}<br />
                    © {new Date().getFullYear()} Sosimple Energy — Cheap energy. Clean business.
                  </div>
                </div>
              </div>
            )
          })()}

          {activePage === 'offtake' && !ogSelected && !ogOverview && (
            <div>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '18px', gap: '12px' }}>
                <div>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: T.textWhite, marginBottom: '2px' }}>Offtake Guarantees</div>
                  <div style={{ fontSize: '12px', color: T.textSecondary }}>Guaranteed vs actual generation per site — shortfalls highlighted</div>
                </div>
                {ogData.length > 0 && (
                  <button onClick={() => setOgOverview(true)}
                    style={{ padding: '8px 16px', background: T.blue, color: '#fff', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <i className="ti ti-file-text" />Portfolio Overview
                  </button>
                )}
              </div>

              <div style={{ ...cardStyle, padding: '12px 16px', marginBottom: '16px', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color: T.textMuted, textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                  <i className="ti ti-filter" style={{ marginRight: '5px', color: T.blue }} />Filter
                </span>
                <input
                  type="text" placeholder="Search site name..."
                  value={ogSearch} onChange={e => setOgSearch(e.target.value)}
                  style={{ ...selectStyle, minWidth: '200px' }}
                />
                <select style={selectStyle} value={ogFilterStatus} onChange={e => setOgFilterStatus(e.target.value)}>
                  <option value="">All Statuses</option>
                  <option value="meeting">Meeting Guarantee</option>
                  <option value="shortfall">In Shortfall</option>
                </select>
                <select style={selectStyle} value={ogInvestor} onChange={e => setOgInvestor(e.target.value)}>
                  <option value="">All Investors</option>
                  {ogInvestorList.map(inv => <option key={inv} value={inv}>{inv}</option>)}
                </select>
                {(ogSearch || ogFilterStatus || ogInvestor) && (
                  <button onClick={() => { setOgSearch(''); setOgFilterStatus(''); setOgInvestor('') }}
                    style={{ ...selectStyle, background: 'rgba(239,68,68,0.1)', border: `1px solid rgba(239,68,68,0.3)`, color: T.red, cursor: 'pointer' }}>
                    Clear ×
                  </button>
                )}
                <span style={{ fontSize: '11px', color: T.textMuted, marginLeft: 'auto' }}>{filteredOG.length} sites</span>
              </div>

              {ogLoading ? (
                <div style={{ textAlign: 'center', padding: '60px', color: T.textSecondary }}>Loading offtake guarantee data...</div>
              ) : ogData.length === 0 ? (
                <div style={{ ...cardStyle, padding: '40px', textAlign: 'center', color: T.textMuted, fontSize: '13px' }}>
                  No offtake guarantee data found. Run the <b style={{ color: T.textSecondary }}>offtake_guarantees</b> import in Supabase to load sites.
                </div>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: '10px', marginBottom: '18px' }}>
                    {[
                      { label: 'Sites with OG', val: filteredOG.length, accent: T.blue },
                      { label: 'Meeting Guarantee', val: `${ogMeetingCount} / ${filteredOG.length}`, accent: ogMeetingCount === filteredOG.length ? T.green : T.yellow },
                      { label: 'Guaranteed Gen', val: `${(ogTotGuaranteed / 1000).toFixed(0)}k kWh`, accent: T.blue },
                      { label: 'Actual Gen', val: `${(ogTotActual / 1000).toFixed(0)}k kWh`, accent: T.green },
                      { label: 'Net Shortfall', val: `${(ogTotShortfall / 1000).toFixed(0)}k kWh`, accent: ogTotShortfall >= 0 ? T.green : T.red },
                      { label: 'Achievement', val: `${ogAchievement}%`, accent: parseFloat(ogAchievement) >= 100 ? T.green : parseFloat(ogAchievement) >= 90 ? T.yellow : T.red },
                    ].map(k => (
                      <div key={k.label} style={{ ...cardStyle, padding: '14px 16px', borderTop: `3px solid ${k.accent}` }}>
                        <div style={{ fontSize: '10px', color: T.textMuted, marginBottom: '6px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{k.label}</div>
                        <div style={{ fontSize: '24px', fontWeight: 800, color: k.accent }}>{k.val}</div>
                      </div>
                    ))}
                  </div>

                  <div style={{ ...cardStyle, overflow: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                      <thead>
                        <tr style={{ background: T.bgMuted, borderBottom: `2px solid ${T.border}` }}>
                          {[
                            { label: 'Site Name', key: 'site' },
                            { label: 'Utilisation %', key: 'util' },
                            { label: 'Age (yrs)', key: 'degradation' },
                            { label: 'As-Built (kWh)', key: 'asbuilt' },
                            { label: 'Unavailability (kWh)', key: 'unavail' },
                            { label: 'Guaranteed (kWh)', key: 'guaranteed' },
                            { label: 'Actual (kWh)', key: 'actual' },
                            { label: 'Achievement %', key: 'achievement' },
                            { label: 'Shortfall (kWh)', key: 'shortfall' },
                            { label: 'Status', key: null },
                            { label: 'Notes', key: null },
                            { label: 'Report', key: null },
                          ].map((h, i) => (
                            <th key={h.label}
                              onClick={h.key ? () => toggleOgSort(h.key) : undefined}
                              style={{ textAlign: 'left', padding: '9px 10px', fontSize: '10px', color: h.key && ogSort.key === h.key ? T.blue : T.textMuted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.7px', cursor: h.key ? 'pointer' : 'default', userSelect: 'none', whiteSpace: 'nowrap' }}>
                              {h.label} {h.key ? (ogSort.key === h.key ? (ogSort.dir === 'asc' ? '▲' : '▼') : <span style={{ opacity: 0.3 }}>⇅</span>) : ''}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {filteredOG.length === 0 ? (
                          <tr><td colSpan={12} style={{ padding: '32px', textAlign: 'center', color: T.textMuted }}>No sites match the selected filters</td></tr>
                        ) : sortedOG.map((g) => {
                          const ach = g.performance_rate != null ? parseFloat(g.performance_rate)
                            : (g.correct_kwh > 0 && g.actual_kwh != null ? (g.actual_kwh / g.correct_kwh) * 100 : null)
                          return (
                            <tr key={g.site_name ?? g.id} className="tbl-row" style={{ borderBottom: `1px solid ${T.border}` }}>
                              <td style={{ padding: '8px 10px', fontWeight: 600, color: T.blue, whiteSpace: 'nowrap', cursor: 'pointer', textDecoration: 'underline dotted' }}
                                onClick={() => setOgSelected(g)}>
                                {g.site_name}
                              </td>
                              <td style={{ padding: '8px 10px', color: T.textSecondary }}>{g.expected_utilisation != null ? `${parseFloat(g.expected_utilisation).toFixed(1)}%` : '—'}</td>
                              <td style={{ padding: '8px 10px', color: T.textSecondary }}>{g.og_age != null ? parseFloat(g.og_age).toFixed(1) : (g.degradation != null ? parseFloat(g.degradation).toFixed(1) : '—')}</td>
                              <td style={{ padding: '8px 10px', color: T.textSecondary }}>{g.as_built_kwh != null ? Math.round(g.as_built_kwh).toLocaleString() : '—'}</td>
                              <td style={{ padding: '8px 10px', color: T.textSecondary }}>{g.unavailability_kwh != null ? Math.round(g.unavailability_kwh).toLocaleString() : '—'}</td>
                              <td style={{ padding: '8px 10px', fontWeight: 700, color: T.textPrimary }}>{g.correct_kwh != null ? Math.round(g.correct_kwh).toLocaleString() : '—'}</td>
                              <td style={{ padding: '8px 10px', fontWeight: 700, color: T.textPrimary }}>{g.actual_kwh != null ? Math.round(g.actual_kwh).toLocaleString() : '—'}</td>
                              <td style={{ padding: '8px 10px', fontWeight: 700, color: ach == null ? T.textMuted : ach >= 100 ? T.green : ach >= 90 ? T.yellow : T.red }}>
                                {ach != null ? `${ach.toFixed(1)}%` : '—'}
                              </td>
                              <td style={{ padding: '8px 10px', fontWeight: 700, color: (g.shortfall_kwh ?? 0) >= 0 ? T.green : T.red }}>
                                {g.shortfall_kwh != null ? Math.round(g.shortfall_kwh).toLocaleString() : '—'}
                              </td>
                              <td style={{ padding: '8px 10px' }}>{ogStatusBadge(g)}</td>
                              <td style={{ padding: '8px 10px', color: T.textMuted, maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={g.notes || ''}>{g.notes || '—'}</td>
                              <td style={{ padding: '8px 10px' }}>
                                <button onClick={() => setOgSelected(g)} title="Open printable report"
                                  style={{ background: 'rgba(43,127,212,0.12)', border: `1px solid rgba(43,127,212,0.35)`, color: T.blue, borderRadius: '6px', padding: '4px 10px', fontSize: '11px', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                                  <i className="ti ti-file-text" style={{ marginRight: '4px' }} />PDF
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                      {filteredOG.length > 0 && (
                        <tfoot>
                          <tr style={{ background: T.bgMuted, borderTop: `2px solid ${T.border}` }}>
                            <td colSpan={5} style={{ padding: '9px 10px', fontSize: '11px', color: T.textSecondary, fontWeight: 700 }}>Total</td>
                            <td style={{ padding: '9px 10px', fontSize: '11px', color: T.blue, fontWeight: 700 }}>{Math.round(ogTotGuaranteed).toLocaleString()} kWh</td>
                            <td style={{ padding: '9px 10px', fontSize: '11px', color: T.blue, fontWeight: 700 }}>{Math.round(ogTotActual).toLocaleString()} kWh</td>
                            <td style={{ padding: '9px 10px', fontSize: '11px', fontWeight: 700, color: parseFloat(ogAchievement) >= 100 ? T.green : T.yellow }}>{ogAchievement}%</td>
                            <td style={{ padding: '9px 10px', fontSize: '11px', fontWeight: 700, color: ogTotShortfall >= 0 ? T.green : T.red }}>{Math.round(ogTotShortfall).toLocaleString()} kWh</td>
                            <td colSpan={3}></td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {activePage === 'engineering' && !engTool && (
            <div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: T.textWhite, marginBottom: '2px' }}>Engineering Tools</div>
              <div style={{ fontSize: '12px', color: T.textSecondary, marginBottom: '22px' }}>Pick a tool to get started</div>

              <div className="tool-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '18px', width: '100%' }}>
                {[
                  { id: 'projects', icon: 'ti-briefcase', label: 'Projects', desc: 'Site visit to handover: notes, checklists, files & linked records per project', accent: T.blue },
                  { id: 'quote', icon: 'ti-calculator', label: 'Quote Tool', desc: 'Build and price a customer quote', accent: T.blue },
                  { id: 'design', icon: 'ti-layout-grid', label: 'Design Pack Generator', desc: 'Generate a site design pack', accent: T.green },
                  { id: 'inventory', icon: 'ti-package', label: 'Equipment Inventory', desc: 'Manage equipment, specs & costs', accent: T.orange },
                  { id: 'stocktake', icon: 'ti-clipboard-check', label: 'Stock Take', desc: 'Count stock per location, track variances & stock on hand', accent: T.yellow },
                  { id: 'cable', icon: 'ti-plug-connected', label: 'Cable Sizing Calculator', desc: 'Size AC & DC/PV cables to SANS 10142-1', accent: T.yellow },
                  { id: 'boq', icon: 'ti-file-invoice', label: 'BOQ / Costing', desc: 'Build a priced bill of quantities', accent: T.red },
                  { id: 'templates', icon: 'ti-folders', label: 'Engineering Templates', desc: 'Commissioning, testing & O&M templates', accent: T.green },
                  { id: 'library', icon: 'ti-books', label: 'Document Library', desc: 'Datasheets, certificates, manuals, warranties & compliance docs', accent: T.blue },
                ].map(tool => (
                  <button key={tool.id} className="tool-card" onClick={() => setEngTool(tool.id)}
                    style={{
                      aspectRatio: '1 / 1', background: T.bgPanel, border: `1px solid ${T.border}`, borderTop: `3px solid ${tool.accent}`,
                      borderRadius: '10px', padding: '22px', cursor: 'pointer', display: 'flex', flexDirection: 'column',
                      alignItems: 'center', justifyContent: 'center', gap: '14px', textAlign: 'center', transition: 'all 0.15s',
                    }}
                    onMouseEnter={e => { e.currentTarget.style.background = T.bgRow; e.currentTarget.style.transform = 'translateY(-3px)'; e.currentTarget.style.boxShadow = T.isDark ? '0 8px 24px rgba(0,0,0,0.3)' : '0 8px 24px rgba(26,42,74,0.12)' }}
                    onMouseLeave={e => { e.currentTarget.style.background = T.bgPanel; e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = 'none' }}>
                    <div style={{ width: '64px', height: '64px', borderRadius: '14px', background: `${tool.accent}1a`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <i className={`ti ${tool.icon}`} style={{ fontSize: '32px', color: tool.accent }} />
                    </div>
                    <div>
                      <div style={{ fontSize: '15px', fontWeight: 800, color: T.textPrimary, marginBottom: '4px' }}>{tool.label}</div>
                      <div style={{ fontSize: '11px', color: T.textMuted, lineHeight: 1.5 }}>{tool.desc}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {activePage === 'engineering' && engTool && (
            <div>
              <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '18px' }}>
                <button onClick={() => setEngTool(null)} style={{ ...selectStyle, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <i className="ti ti-arrow-left" />Back to Engineering Tools
                </button>
                <span style={{ fontSize: '16px', fontWeight: 800, color: T.textWhite }}>
                  {engTool === 'quote' ? 'Quote Tool' : engTool === 'design' ? 'Design Pack Generator' : engTool === 'cable' ? 'Cable Sizing Calculator' : engTool === 'boq' ? 'BOQ / Costing Generator' : engTool === 'templates' ? 'Engineering Templates' : engTool === 'library' ? 'Document Library' : engTool === 'projects' ? 'Projects' : engTool === 'stocktake' ? 'Stock Take' : 'Equipment Inventory'}
                </span>
              </div>

              {engTool === 'design' ? (
                <DesignPackHost T={T} cardStyle={cardStyle} selectStyle={selectStyle} userName={user?.full_name || user?.email || ''} height="calc(100vh - 210px)" />
              ) : engTool === 'cable' ? (
                <CableSizingTool T={T} cardStyle={cardStyle} selectStyle={selectStyle} />
              ) : engTool === 'templates' ? (
                <TemplatesTool T={T} cardStyle={cardStyle} selectStyle={selectStyle} userName={user?.full_name || user?.email || ''} sites={sites} />
              ) : engTool === 'projects' ? (
                <ProjectsTool T={T} cardStyle={cardStyle} selectStyle={selectStyle} userName={user?.full_name || user?.email || ''} sites={sites} />
              ) : engTool === 'library' ? (
                <DocumentLibrary T={T} cardStyle={cardStyle} selectStyle={selectStyle} userName={user?.full_name || user?.email || ''} />
              ) : engTool === 'stocktake' ? (
                <StockTakeTool T={T} cardStyle={cardStyle} selectStyle={selectStyle} userName={user?.full_name || user?.email || ''} onEquipmentChanged={() => setEquipmentLoaded(false)} />
              ) : engTool === 'boq' ? (
                <BoqTool T={T} cardStyle={cardStyle} selectStyle={selectStyle} equipment={equipment} equipmentLoading={eqLoading} />
              ) : engTool === 'inventory' ? (
                <div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                    <input
                      type="text"
                      placeholder="Search equipment..."
                      value={eqSearch}
                      onChange={e => setEqSearch(e.target.value)}
                      style={{ ...selectStyle, cursor: 'text', width: '240px' }}
                    />
                    <select value={eqCategory} onChange={e => setEqCategory(e.target.value)} style={selectStyle}>
                      <option value="">All categories</option>
                      {EQUIPMENT_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <div style={{ flex: 1 }} />
                    <button onClick={openAddEquipment} style={{ padding: '8px 16px', background: T.blue, color: '#fff', border: 'none', borderRadius: '7px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <i className="ti ti-plus" />Add Equipment
                    </button>
                  </div>

                  {eqLoading ? (
                    <div style={{ padding: '40px', textAlign: 'center', color: T.textMuted, fontSize: '13px' }}>Loading equipment...</div>
                  ) : (() => {
                    const q = eqSearch.trim().toLowerCase()
                    const filtered = equipment.filter(it => {
                      if (eqCategory && it.category !== eqCategory) return false
                      if (!q) return true
                      return (it.name || '').toLowerCase().includes(q)
                        || (it.description || '').toLowerCase().includes(q)
                        || (it.technical_spec || '').toLowerCase().includes(q)
                    })
                    if (filtered.length === 0) {
                      return (
                        <div style={{ ...cardStyle, padding: '48px', textAlign: 'center', color: T.textMuted, fontSize: '13px' }}>
                          {equipment.length === 0 ? 'No equipment yet. Click "Add Equipment" to create the first entry.' : 'No equipment matches your filters.'}
                        </div>
                      )
                    }
                    const catRank = Object.fromEntries(EQUIPMENT_CATEGORIES.map((c, i) => [c, i]))
                    const sorted = [...filtered].sort((a, b) => {
                      const ra = catRank[a.category] ?? 999, rb = catRank[b.category] ?? 999
                      if (ra !== rb) return ra - rb
                      return (a.name || '').localeCompare(b.name || '')
                    })
                    return (
                      <div>
                        <div style={{ fontSize: '11px', color: T.textMuted, marginBottom: '8px' }}>{sorted.length} item{sorted.length !== 1 ? 's' : ''}</div>
                        <div style={{ ...cardStyle, overflow: 'hidden' }}>
                          <div style={{ overflowX: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                              <thead>
                                <tr style={{ background: T.bgMuted, borderBottom: `2px solid ${T.border}` }}>
                                  {['Category', 'Equipment', 'Description', 'Technical Spec', 'Cost', 'Datasheet', ''].map((h, i) => (
                                    <th key={h || i} style={{ textAlign: 'left', padding: '9px 10px', fontSize: '10px', color: T.textMuted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.7px', whiteSpace: 'nowrap' }}>{h}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {sorted.map(item => (
                                  <tr key={item.id} className="tbl-row" style={{ borderBottom: `1px solid ${T.border}` }}>
                                    <td style={{ padding: '8px 10px', color: T.textMuted, fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.4px', whiteSpace: 'nowrap' }}>{item.category || '—'}</td>
                                    <td style={{ padding: '8px 10px', fontWeight: 700, color: T.textPrimary, whiteSpace: 'nowrap' }}>{item.name}</td>
                                    <td style={{ padding: '8px 10px', color: T.textSecondary, maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.description || ''}>{item.description || '—'}</td>
                                    <td style={{ padding: '8px 10px', color: T.textMuted, maxWidth: '260px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.technical_spec || ''}>{item.technical_spec || '—'}</td>
                                    <td style={{ padding: '8px 10px', fontWeight: 700, color: T.green, whiteSpace: 'nowrap' }}>{formatCost(item.cost, item.currency)}</td>
                                    <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>
                                      {item.datasheet_url ? (
                                        <a href={item.datasheet_url} target="_blank" rel="noopener noreferrer"
                                          style={{ fontSize: '11px', fontWeight: 700, color: T.blue, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                          <i className="ti ti-file-text" />View
                                        </a>
                                      ) : (
                                        <span style={{ color: T.textMuted }}>—</span>
                                      )}
                                    </td>
                                    <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'flex-end' }}>
                                        {eqDeleteId === item.id ? (
                                          <>
                                            <span style={{ fontSize: '11px', color: T.textMuted }}>Remove?</span>
                                            <button disabled={eqDeleting} onClick={() => deleteEquipment(item)} style={{ fontSize: '11px', fontWeight: 700, color: '#fff', background: T.red, border: 'none', borderRadius: '5px', padding: '4px 8px', cursor: 'pointer' }}>Yes</button>
                                            <button disabled={eqDeleting} onClick={() => setEqDeleteId(null)} style={{ fontSize: '11px', fontWeight: 700, color: T.textSecondary, background: 'transparent', border: `1px solid ${T.border}`, borderRadius: '5px', padding: '4px 8px', cursor: 'pointer' }}>Cancel</button>
                                          </>
                                        ) : (
                                          <>
                                            <button onClick={() => openEditEquipment(item)} title="Edit" style={{ background: 'transparent', border: `1px solid ${T.border}`, color: T.textSecondary, borderRadius: '5px', padding: '4px 8px', cursor: 'pointer', fontSize: '11px', display: 'flex', alignItems: 'center' }}>
                                              <i className="ti ti-edit" />
                                            </button>
                                            <button onClick={() => setEqDeleteId(item.id)} title="Remove" style={{ background: 'transparent', border: `1px solid ${T.border}`, color: T.red, borderRadius: '5px', padding: '4px 8px', cursor: 'pointer', fontSize: '11px', display: 'flex', alignItems: 'center' }}>
                                              <i className="ti ti-trash" />
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </div>
                    )
                  })()}
                </div>
              ) : (
                <div style={{ ...cardStyle, padding: '48px', textAlign: 'center', maxWidth: '720px' }}>
                  <div style={{ width: '72px', height: '72px', borderRadius: '16px', background: `${T.blue}1a`, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 18px' }}>
                    <i className="ti ti-calculator" style={{ fontSize: '36px', color: T.blue }} />
                  </div>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: T.textPrimary, marginBottom: '8px' }}>Quote Tool</div>
                  <div style={{ fontSize: '13px', color: T.textSecondary, lineHeight: 1.7, maxWidth: '480px', margin: '0 auto' }}>
                    This tool is coming soon. The page is wired up and ready — we'll build the quoting functionality here next.
                  </div>
                </div>
              )}
            </div>
          )}

          {eqModal && (
            <div style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(10,16,28,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}
              onClick={() => !eqModal.saving && setEqModal(null)}>
              <div onClick={e => e.stopPropagation()} style={{ ...cardStyle, width: '100%', maxWidth: '520px', maxHeight: '90vh', overflowY: 'auto', padding: '22px' }}>
                <div style={{ fontSize: '16px', fontWeight: 800, color: T.textPrimary, marginBottom: '16px' }}>
                  {eqModal.mode === 'add' ? 'Add Equipment' : 'Edit Equipment'}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: T.textSecondary, marginBottom: '5px' }}>Category</div>
                    <select value={eqModal.form.category} onChange={e => setEqModal(m => ({ ...m, form: { ...m.form, category: e.target.value } }))} style={{ ...selectStyle, width: '100%' }}>
                      {EQUIPMENT_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>

                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: T.textSecondary, marginBottom: '5px' }}>Equipment Name *</div>
                    <input type="text" value={eqModal.form.name} onChange={e => setEqModal(m => ({ ...m, form: { ...m.form, name: e.target.value } }))}
                      placeholder="e.g. Sungrow 110kW Grid Tied" style={{ ...selectStyle, cursor: 'text', width: '100%' }} />
                  </div>

                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: T.textSecondary, marginBottom: '5px' }}>Description</div>
                    <textarea value={eqModal.form.description} onChange={e => setEqModal(m => ({ ...m, form: { ...m.form, description: e.target.value } }))}
                      rows={2} placeholder="Short description of what this equipment is / is used for"
                      style={{ ...selectStyle, cursor: 'text', width: '100%', resize: 'vertical', fontFamily: 'inherit' }} />
                  </div>

                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: T.textSecondary, marginBottom: '5px' }}>Technical Spec</div>
                    <textarea value={eqModal.form.technical_spec} onChange={e => setEqModal(m => ({ ...m, form: { ...m.form, technical_spec: e.target.value } }))}
                      rows={4} placeholder="Key specs — voltage, capacity, dimensions, efficiency, etc."
                      style={{ ...selectStyle, cursor: 'text', width: '100%', resize: 'vertical', fontFamily: 'inherit' }} />
                  </div>

                  <div style={{ display: 'flex', gap: '10px' }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: T.textSecondary, marginBottom: '5px' }}>Cost</div>
                      <input type="number" step="0.01" value={eqModal.form.cost} onChange={e => setEqModal(m => ({ ...m, form: { ...m.form, cost: e.target.value } }))}
                        placeholder="0.00" style={{ ...selectStyle, cursor: 'text', width: '100%' }} />
                    </div>
                    <div style={{ width: '110px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: T.textSecondary, marginBottom: '5px' }}>Currency</div>
                      <select value={eqModal.form.currency} onChange={e => setEqModal(m => ({ ...m, form: { ...m.form, currency: e.target.value } }))} style={{ ...selectStyle, width: '100%' }}>
                        {Object.keys(CURRENCY_SYMBOLS).map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: T.textSecondary, marginBottom: '5px' }}>Datasheet (PDF)</div>
                    {eqModal.existingDatasheetFilename && !eqModal.file && (
                      <div style={{ fontSize: '11px', color: T.textSecondary, marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <i className="ti ti-file-text" style={{ color: T.blue }} />
                        <a href={eqModal.existingDatasheetUrl} target="_blank" rel="noopener noreferrer" style={{ color: T.blue, textDecoration: 'none' }}>{eqModal.existingDatasheetFilename}</a>
                        <span style={{ color: T.textMuted }}>(choose a file below to replace)</span>
                      </div>
                    )}
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px', background: 'rgba(43,127,212,0.12)', border: `1px solid rgba(43,127,212,0.35)`, borderRadius: '8px', color: T.blue, fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                      <i className="ti ti-upload" />{eqModal.file ? eqModal.file.name : 'Choose PDF'}
                      <input type="file" accept="application/pdf" style={{ display: 'none' }}
                        onChange={e => setEqModal(m => ({ ...m, file: e.target.files?.[0] || null }))} />
                    </label>
                  </div>

                  {eqModal.error && (
                    <div style={{ fontSize: '12px', color: T.red, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '6px', padding: '8px 10px' }}>{eqModal.error}</div>
                  )}

                  <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                    <button disabled={eqModal.saving} onClick={saveEquipment} style={{ padding: '8px 18px', background: T.blue, color: '#fff', border: 'none', borderRadius: '7px', fontSize: '12px', fontWeight: 700, cursor: eqModal.saving ? 'default' : 'pointer', opacity: eqModal.saving ? 0.6 : 1 }}>
                      {eqModal.saving ? 'Saving...' : 'Save'}
                    </button>
                    <button disabled={eqModal.saving} onClick={() => setEqModal(null)} style={{ padding: '8px 18px', background: 'transparent', color: T.textSecondary, border: `1px solid ${T.border}`, borderRadius: '7px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                      Cancel
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activePage === 'downloads' && <DownloadsPage T={T} cardStyle={cardStyle} />}

          {activePage === 'upload' && (
            <div style={{ maxWidth: '900px' }}>
              <div style={{ fontSize: '20px', fontWeight: 800, color: T.textWhite, marginBottom: '2px' }}>Data Upload</div>
              <div style={{ fontSize: '12px', color: T.textSecondary, marginBottom: '18px' }}>Import CSV files — performance, sites, technical comments and offtake guarantees</div>

              {upMsg && (() => {
                const low = upMsg.toLowerCase()
                const isFail = low.includes('fail')
                const isDone = low.includes('success') || low.includes('uploaded successfully')
                const tone = isFail ? { c: T.red, b: 'rgba(239,68,68,0.3)', bg: 'rgba(239,68,68,0.08)', icon: 'ti-alert-triangle' }
                  : isDone ? { c: T.green, b: 'rgba(125,194,66,0.3)', bg: 'rgba(125,194,66,0.08)', icon: 'ti-circle-check' }
                  : { c: T.blue, b: 'rgba(43,127,212,0.3)', bg: 'rgba(43,127,212,0.08)', icon: 'ti-loader' }
                return (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', borderRadius: '8px', background: tone.bg, border: `1px solid ${tone.b}`, color: tone.c, fontSize: '12px', fontWeight: 600, marginBottom: '16px' }}>
                    <i className={`ti ${tone.icon}`} style={{ fontSize: '15px' }} />{upMsg}
                  </div>
                )
              })()}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,380px),1fr))', gap: '14px' }}>

                {/* Performance */}
                <div style={{ ...cardStyle, padding: '18px' }}>
                  <div style={cardTitleStyle}><i className="ti ti-activity" style={{ color: T.blue }} />Performance Data</div>
                  <div style={{ fontSize: '11px', color: T.textMuted, marginBottom: '12px', lineHeight: 1.6 }}>Columns: Site Name, Date (Mon-YY), Measured, Expected, Performance, PF Band, Discussion.</div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px', background: 'rgba(43,127,212,0.12)', border: `1px solid rgba(43,127,212,0.35)`, borderRadius: '8px', color: T.blue, fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                    <i className="ti ti-upload" />Choose CSV
                    <input type="file" accept=".csv" onChange={handlePerfFile} style={{ display: 'none' }} />
                  </label>
                  {upPerf && (
                    <div style={{ marginTop: '12px', padding: '12px', background: T.bgMuted, border: `1px solid ${T.border}`, borderRadius: '8px' }}>
                      <div style={{ fontSize: '12px', color: T.textSecondary, marginBottom: '8px' }}>
                        <i className="ti ti-file-text" style={{ color: T.blue, marginRight: '4px' }} /><b>{upPerf.fileName}</b>
                      </div>
                      <div style={{ fontSize: '11px', color: T.textMuted, marginBottom: '4px' }}>{upPerf.rows.length} valid rows{upPerf.dupCount > 0 ? ` · ${upPerf.dupCount} duplicates merged` : ''}{upPerf.errors.length > 0 ? ` · ${upPerf.errors.length} skipped` : ''}</div>
                      <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                        <button disabled={upBusy} onClick={uploadPerf} style={{ padding: '7px 16px', background: T.blue, color: '#fff', border: 'none', borderRadius: '7px', fontSize: '12px', fontWeight: 700, cursor: upBusy ? 'default' : 'pointer', opacity: upBusy ? 0.6 : 1 }}>Upload</button>
                        <button disabled={upBusy} onClick={() => setUpPerf(null)} style={{ padding: '7px 16px', background: 'transparent', color: T.textSecondary, border: `1px solid ${T.border}`, borderRadius: '7px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Sites */}
                <div style={{ ...cardStyle, padding: '18px' }}>
                  <div style={cardTitleStyle}><i className="ti ti-map-pin" style={{ color: T.green }} />Site Data</div>
                  <div style={{ fontSize: '11px', color: T.textMuted, marginBottom: '12px', lineHeight: 1.6 }}>Columns: Site Name, Location, Province, PV Capacity, Contract Type, Business Type, Investment Party, Battery Size, etc.</div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px', background: 'rgba(125,194,66,0.12)', border: `1px solid rgba(125,194,66,0.35)`, borderRadius: '8px', color: T.green, fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                    <i className="ti ti-upload" />Choose CSV
                    <input type="file" accept=".csv" onChange={handleSitesFile} style={{ display: 'none' }} />
                  </label>
                  {upSites && (
                    <div style={{ marginTop: '12px', padding: '12px', background: T.bgMuted, border: `1px solid ${T.border}`, borderRadius: '8px' }}>
                      <div style={{ fontSize: '12px', color: T.textSecondary, marginBottom: '8px' }}>
                        <i className="ti ti-file-text" style={{ color: T.green, marginRight: '4px' }} /><b>{upSites.fileName}</b>
                      </div>
                      <div style={{ fontSize: '11px', color: T.textMuted, marginBottom: '4px' }}>{upSites.rows.length} valid rows{upSites.errors.length > 0 ? ` · ${upSites.errors.length} skipped` : ''}</div>
                      <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                        <button disabled={upBusy} onClick={uploadSites} style={{ padding: '7px 16px', background: T.green, color: '#fff', border: 'none', borderRadius: '7px', fontSize: '12px', fontWeight: 700, cursor: upBusy ? 'default' : 'pointer', opacity: upBusy ? 0.6 : 1 }}>Upload</button>
                        <button disabled={upBusy} onClick={() => setUpSites(null)} style={{ padding: '7px 16px', background: 'transparent', color: T.textSecondary, border: `1px solid ${T.border}`, borderRadius: '7px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Comments */}
                <div style={{ ...cardStyle, padding: '18px' }}>
                  <div style={cardTitleStyle}><i className="ti ti-message-2" style={{ color: T.yellow }} />Technical Comments</div>
                  <div style={{ fontSize: '11px', color: T.textMuted, marginBottom: '12px', lineHeight: 1.6 }}>Columns: Site Name, Date, Availability, Downtime (days), Cause of Downtime, Technical Events, Energy Impact, Other Comments.</div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px', background: 'rgba(245,208,0,0.12)', border: `1px solid rgba(245,208,0,0.35)`, borderRadius: '8px', color: T.yellow, fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                    <i className="ti ti-upload" />Choose CSV
                    <input type="file" accept=".csv" onChange={handleCommentsFile} style={{ display: 'none' }} />
                  </label>
                  {upComments && (
                    <div style={{ marginTop: '12px', padding: '12px', background: T.bgMuted, border: `1px solid ${T.border}`, borderRadius: '8px' }}>
                      <div style={{ fontSize: '12px', color: T.textSecondary, marginBottom: '8px' }}>
                        <i className="ti ti-file-text" style={{ color: T.yellow, marginRight: '4px' }} /><b>{upComments.fileName}</b>
                      </div>
                      <div style={{ fontSize: '11px', color: T.textMuted, marginBottom: '4px' }}>{upComments.rows.length} rows with comments{upComments.emptySkipped > 0 ? ` · ${upComments.emptySkipped} empty skipped` : ''}{upComments.errors.length > 0 ? ` · ${upComments.errors.length} invalid` : ''}</div>
                      <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                        <button disabled={upBusy} onClick={uploadComments} style={{ padding: '7px 16px', background: T.yellow, color: '#1a2a4a', border: 'none', borderRadius: '7px', fontSize: '12px', fontWeight: 700, cursor: upBusy ? 'default' : 'pointer', opacity: upBusy ? 0.6 : 1 }}>Upload</button>
                        <button disabled={upBusy} onClick={() => setUpComments(null)} style={{ padding: '7px 16px', background: 'transparent', color: T.textSecondary, border: `1px solid ${T.border}`, borderRadius: '7px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Offtake Guarantees */}
                <div style={{ ...cardStyle, padding: '18px' }}>
                  <div style={cardTitleStyle}><i className="ti ti-shield-check" style={{ color: T.blue }} />Offtake Guarantees</div>
                  <div style={{ fontSize: '11px', color: T.textMuted, marginBottom: '12px', lineHeight: 1.6 }}>Columns: Site Name, Expected Utilisation, Age, As-Built, Guaranteed Generation, Unavailability, Correct, Actual Generation, Shortfall, Performance Rate, Notes.</div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px', background: 'rgba(43,127,212,0.12)', border: `1px solid rgba(43,127,212,0.35)`, borderRadius: '8px', color: T.blue, fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                    <i className="ti ti-upload" />Choose CSV
                    <input type="file" accept=".csv" onChange={handleOgFile} style={{ display: 'none' }} />
                  </label>
                  {upOg && (
                    <div style={{ marginTop: '12px', padding: '12px', background: T.bgMuted, border: `1px solid ${T.border}`, borderRadius: '8px' }}>
                      <div style={{ fontSize: '12px', color: T.textSecondary, marginBottom: '8px' }}>
                        <i className="ti ti-file-text" style={{ color: T.blue, marginRight: '4px' }} /><b>{upOg.fileName}</b>
                      </div>
                      <div style={{ fontSize: '11px', color: T.textMuted, marginBottom: '4px' }}>{upOg.rows.length} valid rows{upOg.errors.length > 0 ? ` · ${upOg.errors.length} skipped` : ''}</div>
                      <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                        <button disabled={upBusy} onClick={uploadOg} style={{ padding: '7px 16px', background: T.blue, color: '#fff', border: 'none', borderRadius: '7px', fontSize: '12px', fontWeight: 700, cursor: upBusy ? 'default' : 'pointer', opacity: upBusy ? 0.6 : 1 }}>Upload</button>
                        <button disabled={upBusy} onClick={() => setUpOg(null)} style={{ padding: '7px 16px', background: 'transparent', color: T.textSecondary, border: `1px solid ${T.border}`, borderRadius: '7px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div style={{ marginTop: '16px', padding: '14px 16px', background: 'rgba(245,208,0,0.06)', border: `1px solid rgba(245,208,0,0.2)`, borderRadius: '10px', fontSize: '11px', color: T.textSecondary, lineHeight: 1.7 }}>
                <i className="ti ti-info-circle" style={{ color: T.yellow, marginRight: '4px' }} /><b style={{ color: T.textPrimary }}>How it works:</b> Files are matched to existing records by site name and date, so re-uploading a corrected file updates the affected rows rather than creating duplicates. CSVs may be semicolon-, comma- or tab-separated — the delimiter is detected automatically. Rows missing a site name or a valid date are skipped and reported above.
              </div>
            </div>
          )}

          {activePage === 'report' && (
            <div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: T.textWhite, marginBottom: '2px' }}>Reports</div>
              <div style={{ fontSize: '12px', color: T.textSecondary, marginBottom: '18px' }}>Generate filtered reports — use Print / Save as PDF to export</div>

              <div className="no-print rep-controls" style={{ ...cardStyle, padding: '12px 16px', marginBottom: '16px', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <div className="rep-type" style={{ display: 'inline-flex', background: T.bgMuted, border: `1px solid ${T.border}`, borderRadius: '999px', padding: '3px' }}>
                  {[['install', 'Installation Overview'], ['perf', 'Site Performance']].map(([k, label]) => (
                    <button key={k} onClick={() => setRepType(k)}
                      style={{ padding: '7px 18px', borderRadius: '999px', border: 'none', cursor: 'pointer', fontSize: '13px', fontWeight: 700, background: repType === k ? T.blue : 'transparent', color: repType === k ? '#fff' : T.textSecondary, transition: 'all 0.15s' }}>
                      {label}
                    </button>
                  ))}
                </div>
                <select style={selectStyle} value={repInvestor} onChange={e => setRepInvestor(e.target.value)}>
                  <option value="">All Investment Parties</option>
                  {investors.map(i => <option key={i}>{i}</option>)}
                </select>
                {repType === 'perf' && (
                  <select style={selectStyle} value={repDate} onChange={e => setRepDate(e.target.value)}>
                    <option value="">All periods</option>
                    {perfDates.map(d => {
                      const [y, m] = d.split('-')
                      return <option key={d} value={d}>{monthNames[parseInt(m)-1]}-{y.slice(2)}</option>
                    })}
                  </select>
                )}
                <button className="rep-btn" onClick={() => repType === 'install' ? exportInstallExcel() : exportPerfExcel()} style={{ marginLeft: 'auto', padding: '8px 16px', background: 'transparent', color: T.green, border: `1px solid ${T.green}`, borderRadius: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
                  <i className="ti ti-file-spreadsheet" style={{ marginRight: '6px' }} />Export Excel
                </button>
                <button className="rep-btn" onClick={() => window.print()} style={{ padding: '8px 18px', background: T.blue, color: '#fff', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
                  <i className="ti ti-printer" style={{ marginRight: '6px' }} />Print / Save PDF
                </button>
              </div>

              {(() => {
                const navy = '#1a2a4a', grey = '#8a9aae'
                const genDate = new Date().toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })
                const fmtN = (n) => Number(n).toLocaleString()

                const ReportHeader = ({ showPeriod }) => (
                  <div className="rep-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '3px solid #2B7FD4', paddingBottom: '18px', marginBottom: '22px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <img src="/sosimple-icon.png" alt="Sosimple" width="44" height="50" style={{ height: '50px', width: 'auto', display: 'block' }} />
                      <div>
                        <div style={{ fontSize: '18px', fontWeight: 800, color: '#2B7FD4' }}>Sosimple Energy</div>
                        <div style={{ fontSize: '8px', color: '#7DC242', fontWeight: 600, letterSpacing: '1px', textTransform: 'uppercase' }}>Cheap energy. Clean business.</div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', fontSize: '9px', color: '#7a9aba', lineHeight: 1.7 }}>
                      Generated: {genDate}<br />
                      Investment Party: <b style={{ color: navy }}>{repInvestor || 'All investment parties'}</b>
                      {showPeriod && <><br />Period: <b style={{ color: navy }}>{repDate ? (() => { const [y, m] = repDate.split('-'); return `${monthNames[parseInt(m)-1]}-${y.slice(2)}` })() : 'All periods'}</b></>}
                    </div>
                  </div>
                )

                // ── INSTALLATION OVERVIEW ─────────────────────────────────────
                if (repType === 'install') {
                  const rSites = sites.filter(s => !repInvestor || s.investment_party === repInvestor)
                    .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
                  const totCap = rSites.reduce((s, x) => s + (x.capacity_kw || 0), 0)
                  const totBess = rSites.reduce((s, x) => s + (x.battery_size_wh || 0), 0)
                  const active = rSites.filter(s => s.status === 'active').length
                  const ppa = rSites.filter(s => s.system_type === 'PPA').length
                  const rto = rSites.filter(s => s.system_type === 'RTO').length

                  const kpis = [
                    { label: 'Total Sites', val: rSites.length.toLocaleString(), color: '#2B7FD4' },
                    { label: 'Active', val: active.toLocaleString(), color: '#3a9b3a' },
                    { label: 'Capacity (MWp)', val: (totCap / 1000).toFixed(2), color: '#2B7FD4' },
                    { label: 'BESS (MWh)', val: (totBess / 1000000).toFixed(2), color: '#7DC242' },
                    { label: 'PPA Sites', val: ppa.toLocaleString(), color: '#2B7FD4' },
                    { label: 'RTO Sites', val: rto.toLocaleString(), color: '#2B7FD4' },
                  ]
                  const cols = [
                    { label: 'Site Name', w: '15%', align: 'left' },
                    { label: 'Province', w: '11%', align: 'left' },
                    { label: 'Capacity (kWp)', w: '9%', align: 'right' },
                    { label: 'BESS (kWh)', w: '8%', align: 'right' },
                    { label: 'Business Type', w: '11%', align: 'left' },
                    { label: 'Contract', w: '8%', align: 'left' },
                    { label: 'Investor', w: '10%', align: 'left' },
                    { label: 'Age', w: '7%', align: 'right' },
                    { label: 'Power Limit', w: '9%', align: 'left' },
                    { label: 'Status', w: '7%', align: 'left' },
                  ]

                  return (
                    <div className="print-area rep-doc" style={{ background: '#fff', color: navy, border: `1px solid ${T.border}`, borderRadius: '12px', padding: '32px' }}>
                      <ReportHeader showPeriod={false} />
                      <div style={{ fontSize: '18px', fontWeight: 800, color: navy, marginBottom: '18px' }}>Installation Overview</div>

                      <div className="rep-kpis" style={{ display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', gap: '12px', marginBottom: '24px' }}>
                        {kpis.map(k => (
                          <div key={k.label} style={{ background: '#f7fafd', border: '1px solid #e3ecf6', borderRadius: '8px', padding: '14px 12px', textAlign: 'center' }}>
                            <div style={{ fontSize: '17px', fontWeight: 800, color: k.color, lineHeight: 1.1 }}>{k.val}</div>
                            <div style={{ fontSize: '9px', color: grey, marginTop: '5px', fontWeight: 500 }}>{k.label}</div>
                          </div>
                        ))}
                      </div>

                      {isPhone && <RepCards T={T} items={rSites} show={repShow} onMore={() => setRepShow(n => n + 50)} empty="No sites match the selected filter"
                        total={<>Total ({rSites.length}) · <b>{fmtN(Math.round(totCap))} kWp</b>{totBess ? <> · <b>{fmtN(Math.round(totBess / 1000))} kWh</b></> : null}</>}
                        render={s => (
                          <>
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                              <div style={{ flex: 1, minWidth: 0, fontSize: '14px', fontWeight: 700, color: navy }}>{s.name}</div>
                              <span style={{ fontSize: '10px', fontWeight: 700, color: s.status === 'active' ? '#3a9b3a' : '#d23b3b', border: `1px solid ${s.status === 'active' ? '#3a9b3a55' : '#d23b3b55'}`, borderRadius: '4px', padding: '1px 6px', textTransform: 'capitalize' }}>{s.status || 'active'}</span>
                              <button onClick={() => exportSiteExcel(s.name)} aria-label={`Download ${s.name} Excel report`} style={{ background: 'transparent', border: '1px solid #cfe6bd', borderRadius: '6px', color: '#5FA82E', padding: '3px 7px', cursor: 'pointer', fontSize: '14px', lineHeight: 1 }}><i className="ti ti-file-spreadsheet" /></button>
                            </div>
                            <div style={{ fontSize: '11px', color: '#5a7aaa', marginTop: '2px' }}>{[s.province, s.business_type, s.investment_party].filter(Boolean).join(' · ') || '—'}</div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: '6px', marginTop: '9px' }}>
                              {[['kWp', s.capacity_kw != null ? fmtN(s.capacity_kw) : '—'], ['BESS kWh', s.battery_size_wh > 0 ? fmtN(s.battery_size_wh / 1000) : '—'], ['Contract', s.system_type || '—'], ['Age', fmtAge(s)]].map(([l, v]) => (
                                <div key={l} style={{ background: '#f7fafd', border: '1px solid #e3ecf6', borderRadius: '6px', padding: '5px 6px', minWidth: 0 }}>
                                  <div style={{ fontSize: '9px', color: grey }}>{l}</div>
                                  <div style={{ fontSize: '12px', fontWeight: 700, color: navy, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v}</div>
                                </div>
                              ))}
                            </div>
                            {s.power_limit && <div style={{ fontSize: '11px', color: '#5a7aaa', marginTop: '7px' }}>Power limit: <b style={{ color: navy, fontWeight: 600 }}>{s.power_limit}</b></div>}
                          </>
                        )} />}
                      <table className="rep-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px', tableLayout: 'fixed' }}>
                        <thead>
                          <tr style={{ background: '#2B7FD4' }}>
                            {cols.map(c => (
                              <th key={c.label} style={{ width: c.w, textAlign: c.align, padding: '9px 8px', fontSize: '8.5px', color: '#fff', fontWeight: 700 }}>{c.label}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {rSites.length === 0 ? (
                            <tr><td colSpan={cols.length} style={{ padding: '28px', textAlign: 'center', color: '#9ab0c8' }}>No sites match the selected filter</td></tr>
                          ) : rSites.map((s, idx) => (
                            <tr key={s.id} style={{ background: idx % 2 === 1 ? '#f7fafd' : '#fff', borderBottom: '1px solid #eef3f8' }}>
                              <td style={{ padding: '6px 8px', fontWeight: 600, color: navy, wordBreak: 'break-word' }}>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                  {s.name}
                                  <i className="ti ti-file-spreadsheet no-print" title="Download site Excel report"
                                    onClick={(e) => { e.stopPropagation(); exportSiteExcel(s.name) }}
                                    style={{ fontSize: '12px', color: '#5FA82E', cursor: 'pointer' }} />
                                </span>
                              </td>
                              <td style={{ padding: '6px 8px', color: '#5a7aaa' }}>{s.province || '—'}</td>
                              <td style={{ padding: '6px 8px', textAlign: 'right', color: '#33475f' }}>{s.capacity_kw != null ? fmtN(s.capacity_kw) : '—'}</td>
                              <td style={{ padding: '6px 8px', textAlign: 'right', color: '#33475f' }}>{s.battery_size_wh > 0 ? fmtN(s.battery_size_wh / 1000) : '—'}</td>
                              <td style={{ padding: '6px 8px', color: '#5a7aaa' }}>{s.business_type || '—'}</td>
                              <td style={{ padding: '6px 8px', color: '#5a7aaa' }}>{s.system_type || '—'}</td>
                              <td style={{ padding: '6px 8px', color: '#5a7aaa' }}>{s.investment_party || '—'}</td>
                              <td style={{ padding: '6px 8px', textAlign: 'right', color: '#5a7aaa', whiteSpace: 'nowrap' }}>{fmtAge(s)}</td>
                              <td style={{ padding: '6px 8px', color: '#5a7aaa' }}>{s.power_limit || '—'}</td>
                              <td style={{ padding: '6px 8px', color: s.status === 'active' ? '#3a9b3a' : '#d23b3b', fontWeight: 700 }}>{s.status || 'active'}</td>
                            </tr>
                          ))}
                        </tbody>
                        {rSites.length > 0 && (
                          <tfoot>
                            <tr style={{ background: '#eef4fb', borderTop: '2px solid #2B7FD4' }}>
                              <td style={{ padding: '7px 8px', fontWeight: 800, color: navy }}>Total ({rSites.length})</td>
                              <td></td>
                              <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 800, color: navy }}>{fmtN(Math.round(totCap))}</td>
                              <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 800, color: navy }}>{fmtN(Math.round(totBess / 1000))}</td>
                              <td colSpan={6}></td>
                            </tr>
                          </tfoot>
                        )}
                      </table>

                      <div style={{ fontSize: '9px', color: '#9ab0c8', borderTop: '1px solid #dde5ee', paddingTop: '12px', marginTop: '16px', lineHeight: 1.7 }}>
                        Current installed base{repInvestor ? ` for ${repInvestor}` : ''} — one row per site, ordered alphabetically. Capacity totals are summed across all listed sites.<br />
                        © {new Date().getFullYear()} Sosimple Energy — Cheap energy. Clean business.
                      </div>
                    </div>
                  )
                }

                // ── SITE PERFORMANCE ──────────────────────────────────────────
                if (perfLoading) {
                  return <div style={{ textAlign: 'center', padding: '60px', color: T.textSecondary }}>Loading performance data...</div>
                }

                const rows = perfData.filter(p => {
                  const mI = !repInvestor || getInvestor(p) === repInvestor
                  const mD = !repDate || dateKey(p) === repDate
                  return mI && mD
                }).sort((a, b) => (parseInt(b.year) - parseInt(a.year)) || (parseInt(b.month) - parseInt(a.month)) || (a.site_name || '').localeCompare(b.site_name || ''))

                const totMeas = rows.reduce((s, p) => s + (p.kwh_produced || 0), 0)
                const totExp = rows.reduce((s, p) => s + (p.expected_kwh || 0), 0)
                const delta = totExp > 0 ? (((totMeas - totExp) / totExp) * 100) : null
                const bandExp = rows.filter(p => (p.pf_band || '').trim() === 'Expected').length
                const bandMod = rows.filter(p => (p.pf_band || '').trim() === 'Moderate').length
                const bandPoor = rows.filter(p => (p.pf_band || '').trim() === 'Poor').length

                const kpis = [
                  { label: 'Records', val: rows.length.toLocaleString(), color: '#2B7FD4' },
                  { label: 'Measured (kWh)', val: fmtN(totMeas), color: '#2B7FD4' },
                  { label: 'Expected (kWh)', val: fmtN(totExp), color: '#2B7FD4' },
                  { label: 'Δ vs Expected', val: delta != null ? `${delta.toFixed(1)}%` : '—', color: delta == null ? navy : delta >= 0 ? '#3a9b3a' : '#d23b3b' },
                  { label: 'Expected Band', val: bandExp.toLocaleString(), color: '#2B7FD4' },
                  { label: 'Moderate / Poor', val: `${bandMod.toLocaleString()} / ${bandPoor.toLocaleString()}`, color: '#2B7FD4' },
                ]
                const cols = [
                  { label: 'Site Name', w: '9%' }, { label: 'Period', w: '4%' }, { label: 'Measured kWh', w: '7%' },
                  { label: 'Expected kWh', w: '7%' }, { label: 'Δ %', w: '4%' }, { label: 'Perf %', w: '4%' },
                  { label: 'PF Band', w: '6%' }, { label: 'Availability', w: '11%' }, { label: 'Downtime', w: '4%' },
                  { label: 'Cause of Downtime', w: '11%' }, { label: 'Technical Events', w: '11%' }, { label: 'Energy Impact', w: '11%' }, { label: 'Other Comments', w: '11%' },
                ]

                return (
                  <div className="print-area rep-doc" style={{ background: '#fff', color: navy, border: `1px solid ${T.border}`, borderRadius: '12px', padding: '32px' }}>
                    <ReportHeader showPeriod={true} />
                    <div style={{ fontSize: '18px', fontWeight: 800, color: navy, marginBottom: '18px' }}>Site Performance Report</div>

                    <div className="rep-kpis" style={{ display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', gap: '12px', marginBottom: '24px' }}>
                      {kpis.map(k => (
                        <div key={k.label} style={{ background: '#f7fafd', border: '1px solid #e3ecf6', borderRadius: '8px', padding: '14px 12px', textAlign: 'center' }}>
                          <div style={{ fontSize: '17px', fontWeight: 800, color: k.color, lineHeight: 1.1 }}>{k.val}</div>
                          <div style={{ fontSize: '9px', color: grey, marginTop: '5px', fontWeight: 500 }}>{k.label}</div>
                        </div>
                      ))}
                    </div>

                    {isPhone && <RepCards T={T} items={rows} show={repShow} onMore={() => setRepShow(n => n + 50)} empty="No records match the selected filters"
                      total={<>{rows.length.toLocaleString()} rows · Measured <b>{fmtN(totMeas)} kWh</b> · <b style={{ color: delta == null ? navy : delta >= 0 ? '#3a9b3a' : '#d23b3b' }}>{delta != null ? `${delta > 0 ? '+' : ''}${delta.toFixed(1)}%` : '—'}</b> vs expected</>}
                      render={p => {
                        const d = (p.kwh_produced != null && p.expected_kwh) ? ((p.kwh_produced - p.expected_kwh) / p.expected_kwh) * 100 : null
                        const dt = p.downtime_days
                        const dtRed = dt != null && String(dt) !== '' && String(dt) !== '0' && !/^(none|n\/a|-+)$/i.test(String(dt))
                        const perfC = p.performance_pct == null ? '#9ab0c8' : p.performance_pct >= 90 ? '#3a9b3a' : p.performance_pct >= 70 ? '#f0820a' : '#d23b3b'
                        const notes = [['Availability', p.availability], ['Downtime', p.downtime_days], ['Cause of downtime', p.cause_of_downtime], ['Technical events', p.technical_events], ['Energy impact', p.energy_impact], ['Other comments', p.other_comments || p.comment]]
                          .filter(([l, v]) => v != null && String(v).trim() !== '' && !(l === 'Downtime' && String(v).trim() === '0'))
                        return (
                          <>
                            <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                              <div style={{ flex: 1, minWidth: 0, fontSize: '14px', fontWeight: 700, color: navy }}>{p.site_name}</div>
                              <span style={{ fontSize: '11px', color: '#5a7aaa', whiteSpace: 'nowrap' }}>{fmtDate(p.month, p.year)}</span>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: '6px', marginTop: '8px' }}>
                              {[['Measured', p.kwh_produced != null ? fmtN(p.kwh_produced) : '—', navy], ['Expected', p.expected_kwh != null ? fmtN(p.expected_kwh) : '—', '#33475f'],
                                ['Δ %', d != null ? `${d > 0 ? '+' : ''}${d.toFixed(1)}%` : '—', d == null ? '#9ab0c8' : d >= 0 ? '#3a9b3a' : '#d23b3b'],
                                ['Perf %', p.performance_pct != null ? `${p.performance_pct.toFixed(1)}%` : '—', perfC]].map(([l, v, c]) => (
                                <div key={l} style={{ background: '#f7fafd', border: '1px solid #e3ecf6', borderRadius: '6px', padding: '5px 6px', minWidth: 0 }}>
                                  <div style={{ fontSize: '9px', color: grey }}>{l}{l === 'Measured' || l === 'Expected' ? ' kWh' : ''}</div>
                                  <div style={{ fontSize: '12px', fontWeight: 700, color: c, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v}</div>
                                </div>
                              ))}
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px', alignItems: 'center' }}>
                              {p.pf_band && <span style={{ fontSize: '10px', fontWeight: 700, color: perfC, border: `1px solid ${perfC}55`, borderRadius: '4px', padding: '1px 6px' }}>{p.pf_band}</span>}
                              {dtRed && <span style={{ fontSize: '10px', fontWeight: 700, color: '#d23b3b', border: '1px solid #d23b3b55', borderRadius: '4px', padding: '1px 6px' }}>Downtime: {dt}</span>}
                            </div>
                            {notes.length > 0 && (
                              <details style={{ marginTop: '8px' }}>
                                <summary style={{ fontSize: '12px', fontWeight: 700, color: '#2B7FD4', cursor: 'pointer', padding: '4px 0' }}>Show comments ({notes.length})</summary>
                                <div style={{ display: 'grid', gap: '8px', marginTop: '6px', paddingLeft: '2px' }}>
                                  {notes.map(([l, v]) => (
                                    <div key={l}>
                                      <div style={{ fontSize: '9px', fontWeight: 700, color: l === 'Downtime' && dtRed ? '#d23b3b' : grey, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{l}</div>
                                      <div style={{ fontSize: '12px', color: '#33475f', lineHeight: 1.5, whiteSpace: 'pre-line', wordBreak: 'break-word' }}>{String(v)}</div>
                                    </div>
                                  ))}
                                </div>
                              </details>
                            )}
                          </>
                        )
                      }} />}
                    <table className="rep-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9.5px', tableLayout: 'fixed' }}>
                      <thead>
                        <tr style={{ background: '#2B7FD4' }}>
                          {cols.map((c, i) => (
                            <th key={c.label} style={{ width: c.w, textAlign: i <= 1 ? 'left' : (i <= 6 ? 'right' : 'left'), padding: '9px 7px', fontSize: '8.5px', color: '#fff', fontWeight: 700, verticalAlign: 'bottom' }}>{c.label}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.length === 0 ? (
                          <tr><td colSpan={cols.length} style={{ padding: '28px', textAlign: 'center', color: '#9ab0c8' }}>No records match the selected filters</td></tr>
                        ) : rows.map((p, idx) => {
                          const d = (p.kwh_produced != null && p.expected_kwh) ? ((p.kwh_produced - p.expected_kwh) / p.expected_kwh) * 100 : null
                          const dt = p.downtime_days
                          const dtRed = dt != null && String(dt) !== '' && String(dt) !== '0' && !/^(none|n\/a|-+)$/i.test(String(dt))
                          const num = (v, opts = {}) => <td style={{ padding: '5px 7px', textAlign: 'right', color: opts.color || '#33475f', fontWeight: opts.weight || 400, whiteSpace: 'nowrap', verticalAlign: 'top' }}>{v}</td>
                          const txt = (v, opts = {}) => <td style={{ padding: '5px 7px', color: opts.color || '#5a7aaa', fontWeight: opts.weight || 400, whiteSpace: 'pre-line', wordBreak: 'break-word', verticalAlign: 'top' }}>{v != null && v !== '' ? v : '—'}</td>
                          return (
                            <tr key={p.id || idx} style={{ background: idx % 2 === 1 ? '#f7fafd' : '#fff', borderBottom: '1px solid #eef3f8' }}>
                              <td style={{ padding: '5px 7px', fontWeight: 600, color: navy, verticalAlign: 'top', wordBreak: 'break-word' }}>{p.site_name}</td>
                              <td style={{ padding: '5px 7px', color: '#5a7aaa', whiteSpace: 'nowrap', verticalAlign: 'top' }}>{fmtDate(p.month, p.year)}</td>
                              {num(p.kwh_produced != null ? fmtN(p.kwh_produced) : '—', { color: navy, weight: 700 })}
                              {num(p.expected_kwh != null ? fmtN(p.expected_kwh) : '—')}
                              {num(d != null ? `${d > 0 ? '+' : ''}${d.toFixed(1)}%` : '—', { color: d == null ? '#9ab0c8' : d >= 0 ? '#3a9b3a' : '#d23b3b', weight: 700 })}
                              {num(p.performance_pct != null ? `${p.performance_pct.toFixed(1)}%` : '—', { color: p.performance_pct == null ? '#9ab0c8' : p.performance_pct >= 90 ? '#3a9b3a' : p.performance_pct >= 70 ? '#f0820a' : '#d23b3b', weight: 700 })}
                              {num(p.pf_band || '—', { color: '#5a7aaa' })}
                              {txt(p.availability)}
                              {txt(p.downtime_days, { color: dtRed ? '#d23b3b' : '#5a7aaa', weight: dtRed ? 700 : 400 })}
                              {txt(p.cause_of_downtime)}
                              {txt(p.technical_events)}
                              {txt(p.energy_impact)}
                              {txt(p.other_comments || p.comment)}
                            </tr>
                          )
                        })}
                      </tbody>
                      {rows.length > 0 && (
                        <tfoot>
                          <tr style={{ background: '#eef4fb', borderTop: '2px solid #2B7FD4' }}>
                            <td style={{ padding: '7px', fontWeight: 800, color: navy }}>Total</td>
                            <td style={{ padding: '7px', color: grey, fontSize: '8.5px' }}>{rows.length.toLocaleString()} rows</td>
                            <td style={{ padding: '7px', textAlign: 'right', fontWeight: 800, color: navy }}>{fmtN(totMeas)}</td>
                            <td style={{ padding: '7px', textAlign: 'right', fontWeight: 700, color: '#5a7aaa' }}>{fmtN(totExp)}</td>
                            <td style={{ padding: '7px', textAlign: 'right', fontWeight: 800, color: delta == null ? navy : delta >= 0 ? '#3a9b3a' : '#d23b3b' }}>{delta != null ? `${delta.toFixed(1)}%` : '—'}</td>
                            <td colSpan={8}></td>
                          </tr>
                        </tfoot>
                      )}
                    </table>

                    <div style={{ fontSize: '9px', color: '#9ab0c8', borderTop: '1px solid #dde5ee', paddingTop: '12px', marginTop: '16px', lineHeight: 1.7 }}>
                      One row per site per reporting period, showing measured vs expected generation, performance band, and the technical comments logged for the month. Rows are ordered most-recent period first.<br />
                      © {new Date().getFullYear()} Sosimple Energy — Cheap energy. Clean business.
                    </div>
                  </div>
                )
              })()}
            </div>
          )}

        </main>
      </div>

      {/* ── PHONE: bottom tab bar + More sheet (hidden above 640 px) ─────────── */}
      {(() => {
        const moreItems = [
          { id: 'siteperf',    icon: 'ti-chart-line',     label: 'Site Performance' },
          { id: 'offtake',     icon: 'ti-shield-check',   label: 'Offtake Guarantees' },
          { id: 'report',      icon: 'ti-file-analytics', label: 'Reports' },
          { id: 'engineering', icon: 'ti-tools',          label: 'Engineering Tools' },
          { id: 'upload',      icon: 'ti-upload',         label: 'Data Upload' },
          { id: 'downloads',   icon: 'ti-download',       label: 'Downloads' },
        ]
        const onProjects = activePage === 'engineering' && engTool === 'projects'
        const tabs = [
          { key: 'overview', icon: 'ti-dashboard', label: 'Overview', active: activePage === 'overview', go: () => { setActivePage('overview'); setEngTool(null) } },
          { key: 'sites', icon: 'ti-map-pin', label: 'Sites', active: activePage === 'sites', go: () => { setActivePage('sites'); setEngTool(null) } },
          { key: 'performance', icon: 'ti-activity', label: 'Performance', active: activePage === 'performance', go: () => { setActivePage('performance'); setEngTool(null) } },
          { key: 'projects', icon: 'ti-briefcase', label: 'Projects', active: onProjects, go: () => { setActivePage('engineering'); setEngTool('projects') } },
          { key: 'more', icon: 'ti-dots', label: 'More', active: mobileMore || (moreItems.some(m => m.id === activePage) && !onProjects), go: () => setMobileMore(o => !o) },
        ]
        return (
          <>
            <nav className="no-print mobile-tabbar" aria-label="Main" style={{
              position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 900,
              background: T.isDark ? 'rgba(30,42,60,0.97)' : 'rgba(255,255,255,0.97)', backdropFilter: 'blur(8px)',
              borderTop: `1px solid ${T.border}`, boxShadow: '0 -4px 16px rgba(10,20,35,0.08)',
              paddingBottom: 'env(safe-area-inset-bottom)',
            }}>
              {tabs.map(t => (
                <button key={t.key} onClick={t.go} aria-current={t.active ? 'page' : undefined}
                  style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', padding: '8px 2px 7px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', cursor: 'pointer', color: t.active ? T.blue : T.textMuted, fontSize: '10px', fontWeight: t.active ? 700 : 500, borderTop: `2px solid ${t.active ? T.blue : 'transparent'}` }}>
                  <i className={`ti ${t.icon}`} style={{ fontSize: '21px' }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>{t.label}</span>
                </button>
              ))}
            </nav>

            {mobileMore && (
              <div className="no-print mobile-sheet-wrap" onClick={e => { if (e.target === e.currentTarget) setMobileMore(false) }}
                style={{ position: 'fixed', inset: 0, zIndex: 890, background: 'rgba(10,20,35,0.45)' }}>
                <div className="mobile-sheet" role="dialog" aria-label="More pages" style={{
                  position: 'absolute', left: 0, right: 0, bottom: 0, background: T.bgPanel, borderRadius: '16px 16px 0 0',
                  padding: '10px 14px calc(76px + env(safe-area-inset-bottom))', boxShadow: '0 -8px 30px rgba(10,20,35,0.25)',
                }}>
                  <div style={{ width: '40px', height: '4px', borderRadius: '2px', background: T.border, margin: '0 auto 12px' }} />
                  {moreItems.map(m => (
                    <button key={m.id} onClick={() => { setActivePage(m.id); setEngTool(null); setMobileMore(false) }}
                      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '12px', padding: '13px 10px', background: activePage === m.id ? 'rgba(43,127,212,0.12)' : 'transparent', border: 'none', borderRadius: '10px', cursor: 'pointer', color: activePage === m.id ? T.blue : T.textPrimary, fontSize: '15px', fontWeight: activePage === m.id ? 700 : 500, textAlign: 'left' }}>
                      <i className={`ti ${m.icon}`} style={{ fontSize: '20px', color: activePage === m.id ? T.blue : T.textMuted }} />{m.label}
                    </button>
                  ))}
                  <div style={{ borderTop: `1px solid ${T.border}`, marginTop: '8px', paddingTop: '12px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '13px', color: T.textSecondary, flex: '1 1 auto', display: 'inline-flex', alignItems: 'center', gap: '6px' }}><i className="ti ti-user-circle" />{user?.full_name || 'Employee'}</span>
                    <button onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} style={{ background: T.bgMuted, border: `1px solid ${T.border}`, borderRadius: '8px', padding: '9px 12px', color: T.textSecondary, fontSize: '13px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <i className={theme === 'light' ? 'ti ti-moon' : 'ti ti-sun'} />{theme === 'light' ? 'Dark' : 'Light'}
                    </button>
                    <button onClick={signOut} style={{ background: 'rgba(43,127,212,0.12)', border: '1px solid rgba(43,127,212,0.3)', borderRadius: '8px', padding: '9px 14px', color: T.blue, fontSize: '13px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <i className="ti ti-logout" />Sign out
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )
      })()}
      </div>
    </>
  )
}

// ── Reports on phones: one card per row instead of the wide printable table ──
function RepCards({ items, show, onMore, render, total, empty }) {
  if (!items.length) return <div className="rep-cards" style={{ padding: '24px', textAlign: 'center', color: '#9ab0c8', fontSize: '12px' }}>{empty}</div>
  return (
    <div className="rep-cards no-print">
      {total && <div style={{ fontSize: '11px', color: '#5a7aaa', background: '#eef4fb', borderLeft: '3px solid #2B7FD4', borderRadius: '6px', padding: '8px 10px', marginBottom: '10px', lineHeight: 1.6 }}>{total}</div>}
      {items.slice(0, show).map((it, i) => (
        <div key={it.id || i} style={{ border: '1px solid #e3ecf6', borderRadius: '10px', padding: '11px 12px', marginBottom: '8px', background: '#fff' }}>
          {render(it)}
        </div>
      ))}
      {items.length > show && (
        <button onClick={onMore} style={{ width: '100%', padding: '11px', border: '1px solid #2B7FD4', borderRadius: '8px', background: '#fff', color: '#2B7FD4', fontSize: '13px', fontWeight: 700, cursor: 'pointer', marginTop: '4px' }}>
          Show more ({Math.min(50, items.length - show)} of {(items.length - show).toLocaleString()} remaining)
        </button>
      )}
      <div style={{ fontSize: '10px', color: '#9ab0c8', textAlign: 'center', marginTop: '10px' }}>Print / Save PDF still produces the full table layout.</div>
    </div>
  )
}
