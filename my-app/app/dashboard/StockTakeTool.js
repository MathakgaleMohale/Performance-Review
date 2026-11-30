'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'

// ─────────────────────────────────────────────────────────────────────────────
// Stock Take (Engineering Tools)
// - Items are counted against the Equipment Inventory catalogue (new items can be quick-added to it)
// - Count sessions per location: draft → finalised (locked, can be reopened)
// - Expected qty is pre-filled from the last finalised count at the same location
// - Variance (counted − expected) and its value at the inventory unit cost
// - Stock on hand = latest finalised count per location
// - Exports: blank count sheet and completed report, as PDF (print) or Excel
// Tables: supabase/stock_take.sql
// ─────────────────────────────────────────────────────────────────────────────

const LOGO_SRC = '/sosimple-logo.png.png'
const CATEGORIES = ['Inverters', 'PV Modules', 'Batteries', 'Meters', 'Electrical BOS', 'Structural BOS', 'Civil BOS', 'Containers', 'Other Accessories']
const UNITS = ['No.', 'm', 'Set', 'Roll', 'Box', 'Pack', 'kg', 'L', 'Lot']
const CURRENCY_SYMBOLS = { ZAR: 'R', USD: '$', EUR: '€', GBP: '£' }
const BRAND = { blue: '0B74D7', green: '97CA46', yellow: 'FFE82C', grey: '505050', lightGrey: 'AFAFAF', labelFill: 'E1EFF6', lightGreen: 'D9EBC5' }

const num = v => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v))
const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const fmtDate = iso => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric' }) : '—')
const fmtQty = v => (v == null ? '—' : Number(v).toLocaleString('en-ZA', { maximumFractionDigits: 2 }))
const money = (v, cur = 'ZAR') => {
  if (v == null) return '—'
  const sym = CURRENCY_SYMBOLS[cur] || `${cur} `
  const neg = v < 0
  return `${neg ? '−' : ''}${sym} ${Math.abs(v).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const safeFileName = s => (s || 'Stock Take').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Stock Take'
const itemKey = l => l.equipment_id || `name:${(l.item_name || '').trim().toLowerCase()}`
const sortLines = arr => [...arr].sort((a, b) =>
  (CATEGORIES.indexOf(a.category) + 1 || 99) - (CATEGORIES.indexOf(b.category) + 1 || 99) ||
  (a.item_name || '').localeCompare(b.item_name || ''))

function lineCalc(l) {
  const exp = num(l.expected_qty), cnt = num(l.counted_qty), cost = num(l.unit_cost)
  const variance = exp != null && cnt != null ? cnt - exp : null
  return {
    exp, cnt, cost, variance,
    varianceValue: variance != null && cost != null ? variance * cost : null,
    stockValue: cnt != null && cost != null ? cnt * cost : null,
  }
}

// Totals per currency, e.g. { ZAR: 1200, USD: 30 }
function addTo(map, cur, v) { if (v == null) return; map[cur || 'ZAR'] = (map[cur || 'ZAR'] || 0) + v }
const moneyMap = m => {
  const keys = Object.keys(m)
  if (!keys.length) return '—'
  return keys.sort((a, b) => (a === 'ZAR' ? -1 : b === 'ZAR' ? 1 : a.localeCompare(b))).map(k => money(m[k], k)).join(' + ')
}

function summarise(lines) {
  const s = { items: lines.length, counted: 0, withVariance: 0, short: 0, over: 0, stockValue: {}, varianceValue: {}, noCost: 0 }
  for (const l of lines) {
    const c = lineCalc(l)
    if (c.cnt != null) s.counted++
    if (c.variance != null && c.variance !== 0) { s.withVariance++; if (c.variance < 0) s.short++; else s.over++ }
    if (c.cost == null) s.noCost++
    addTo(s.stockValue, l.currency, c.stockValue)
    addTo(s.varianceValue, l.currency, c.varianceValue)
  }
  return s
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.appendChild(a); a.click(); document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

// ── Excel ─────────────────────────────────────────────────────────────────────
// columns: [{ header, width, numFmt, align }]; rows: [{ section }] or [{ cells: rowNo => [...] , input: [colIdx] }]
async function downloadXlsx({ fileName, sheetName, title, subtitle, info = [], columns, rows, totals, landscape, notes = [] }) {
  const ExcelJS = (await import('exceljs/dist/exceljs.min.js')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Sosimple Energy Portal'
  const ws = wb.addWorksheet(sheetName.slice(0, 31), {
    pageSetup: { paperSize: 9, orientation: landscape ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    headerFooter: { oddFooter: '&L&8Sosimple Energy · Cheap energy. Clean business.&R&8Page &P of &N' },
  })
  const n = columns.length
  const thin = { style: 'thin', color: { argb: 'FF' + BRAND.lightGrey } }
  const box = { top: thin, left: thin, bottom: thin, right: thin }
  columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.width })

  try {
    const res = await fetch(LOGO_SRC)
    if (res.ok) {
      const id = wb.addImage({ buffer: await res.arrayBuffer(), extension: 'png' })
      ws.addImage(id, { tl: { col: 0.1, row: 0.2 }, ext: { width: 150, height: 58 }, editAs: 'oneCell' })
    }
  } catch (e) { /* no logo */ }

  ws.mergeCells(1, 3, 1, n); ws.mergeCells(2, 3, 2, n)
  const t = ws.getCell(1, 3); t.value = title; t.font = { bold: true, size: 16, color: { argb: 'FF' + BRAND.blue } }; t.alignment = { horizontal: 'right', vertical: 'middle' }
  const st = ws.getCell(2, 3); st.value = subtitle || ''; st.font = { size: 10, color: { argb: 'FF' + BRAND.grey } }; st.alignment = { horizontal: 'right' }
  ws.getRow(1).height = 26; ws.getRow(2).height = 16; ws.getRow(3).height = 14
  for (let c = 1; c <= n; c++) ws.getCell(4, c).border = { bottom: { style: 'thick', color: { argb: 'FF' + BRAND.green } } }

  let r = 6
  for (const [label, value] of info) {
    ws.mergeCells(r, 1, r, 2); ws.mergeCells(r, 3, r, Math.min(n, 5))
    const a = ws.getCell(r, 1); a.value = label; a.font = { bold: true, size: 10, color: { argb: 'FF' + BRAND.grey } }
    a.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + BRAND.labelFill } }; a.border = box
    const b = ws.getCell(r, 3); b.value = value ?? ''; b.font = { size: 10, color: { argb: 'FF' + BRAND.blue } }; b.border = box
    r++
  }
  r++

  const headRow = r
  columns.forEach((c, i) => {
    const cell = ws.getCell(r, i + 1)
    cell.value = c.header
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + BRAND.grey } }
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.border = box
  })
  ws.getRow(r).height = 28
  ws.views = [{ state: 'frozen', ySplit: headRow, showGridLines: false }]
  ws.pageSetup.printTitlesRow = `${headRow}:${headRow}`
  r++

  const first = r
  for (const row of rows) {
    if (row.section) {
      ws.mergeCells(r, 1, r, n)
      const c = ws.getCell(r, 1)
      c.value = row.section
      c.font = { bold: true, size: 10, color: { argb: 'FF' + BRAND.grey } }
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + BRAND.lightGreen } }
      c.border = { ...box, left: { style: 'thick', color: { argb: 'FF' + BRAND.green } } }
    } else {
      const vals = row.cells(r)
      vals.forEach((v, i) => {
        const cell = ws.getCell(r, i + 1)
        cell.value = v ?? null
        cell.font = { size: 10, color: { argb: 'FF' + BRAND.grey } }
        cell.border = box
        cell.alignment = { vertical: 'middle', horizontal: columns[i].align || 'left', wrapText: columns[i].align !== 'right' }
        if (columns[i].numFmt) cell.numFmt = columns[i].numFmt
        if (row.input?.includes(i)) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBD6' } }
      })
      ws.getRow(r).height = 20
    }
    r++
  }
  const last = r - 1

  if (totals) {
    for (const tr of totals(first, last)) {
      tr.forEach((v, i) => {
        const cell = ws.getCell(r, i + 1)
        cell.value = v ?? null
        cell.font = { bold: true, size: 10, color: { argb: 'FF' + BRAND.grey } }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + BRAND.labelFill } }
        cell.border = box
        cell.alignment = { horizontal: columns[i].align || 'left' }
        if (columns[i].numFmt) cell.numFmt = columns[i].numFmt
      })
      r++
    }
  }

  if (notes.length) {
    r++
    for (const line of notes) {
      ws.mergeCells(r, 1, r, n)
      const c = ws.getCell(r, 1); c.value = line; c.font = { size: 9, color: { argb: 'FF' + BRAND.grey } }
      r++
    }
  }
  ws.pageSetup.printArea = `A1:${ws.getColumn(n).letter}${r}`

  const buf = await wb.xlsx.writeBuffer()
  saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${safeFileName(fileName)}.xlsx`)
}

// ── PDF (print) ───────────────────────────────────────────────────────────────
function printHtml(html, fileName) {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
  document.body.appendChild(iframe)
  const d = iframe.contentDocument
  d.open(); d.write(html); d.close()
  const go = () => {
    const prev = document.title
    document.title = safeFileName(fileName)
    iframe.contentWindow.focus()
    iframe.contentWindow.print()
    setTimeout(() => { document.title = prev; iframe.remove() }, 1500)
  }
  Promise.all(Array.from(d.images).map(img => (img.complete ? null : new Promise(res => { img.onload = res; img.onerror = res })))).then(go)
}

const PRINT_CSS = landscape => `
@page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 11mm 10mm 12mm 10mm; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; padding-left: 7mm; font-family: Axiforma, Avenir, 'Avenir Next', 'Segoe UI', Arial, sans-serif; color: #505050; font-size: 9.5px; }
.stripe { position: fixed; left: 0; top: 0; bottom: 0; width: 3.5mm; background: linear-gradient(#0B74D7 0 34%, #97CA46 34% 67%, #FFE82C 67% 100%); }
.head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #97CA46; padding-bottom: 6px; margin-bottom: 8px; }
.head img { height: 40px; }
.head .t { text-align: right; line-height: 1.35; }
.head .t b { color: #0B74D7; font-size: 16px; display: block; }
table { border-collapse: collapse; width: 100%; }
td, th { border: 1px solid #AFAFAF; padding: 4px 5px; vertical-align: middle; text-align: left; overflow-wrap: anywhere; }
.info td.lab { background: #E1EFF6; font-weight: 700; white-space: nowrap; width: 14%; }
.info td.val { color: #0B74D7; }
.banner { background: #0B74D7; color: #fff; font-weight: 800; font-size: 11.5px; letter-spacing: 0.6px; text-align: center; padding: 5px; margin: 8px 0; border-bottom: 4px solid #FFE82C; }
thead th { background: #505050; color: #fff; font-weight: 700; text-align: center; }
thead { display: table-header-group; }
tr { break-inside: avoid; page-break-inside: avoid; }
tr.sec td { background: #D9EBC5; font-weight: 800; border-left: 4px solid #97CA46; }
.r { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.c { text-align: center; }
.neg { color: #d93a3a; font-weight: 700; } .pos { color: #0B74D7; font-weight: 700; }
.blank { height: 22px; }
.tot td { background: #E1EFF6; font-weight: 800; }
.summary { display: flex; gap: 8px; margin: 8px 0; }
.summary div { flex: 1; border: 1px solid #AFAFAF; border-top: 3px solid #0B74D7; padding: 5px 7px; }
.summary span { display: block; font-size: 8px; text-transform: uppercase; letter-spacing: .5px; }
.summary b { font-size: 12px; }
.sign { margin-top: 14px; break-inside: avoid; page-break-inside: avoid; }
.sign td { height: 30px; }
.notes { margin-top: 8px; font-size: 8.5px; line-height: 1.5; }
.foot { margin-top: 12px; padding-top: 5px; border-top: 3px solid #97CA46; font-size: 8px; display: flex; justify-content: space-between; }
`

export function buildTakeHtml(take, locationName, lines, mode) {
  const sheet = mode === 'sheet'
  const sorted = sortLines(lines)
  const s = summarise(lines)
  const cols = sheet
    ? [['#', 4], ['Item', 44], ['Unit', 8], ['Counted', 12], ['Notes', 32]]
    : [['#', 3], ['Item', 25], ['Unit', 5], ['Unit cost', 9], ['Expected', 7], ['Counted', 7], ['Variance', 7], ['Variance value', 10], ['Stock value', 10], ['Notes', 17]]
  let body = '', cat = null, i = 0
  for (const l of sorted) {
    if (l.category !== cat) { cat = l.category; body += `<tr class="sec"><td colspan="${cols.length}">${esc(cat)}</td></tr>` }
    i++
    const c = lineCalc(l)
    if (sheet) {
      body += `<tr><td class="c blank">${i}</td><td>${esc(l.item_name)}</td><td class="c">${esc(l.unit)}</td><td></td><td></td></tr>`
    } else {
      const cls = c.variance == null || c.variance === 0 ? '' : c.variance < 0 ? 'neg' : 'pos'
      body += `<tr><td class="c">${i}</td><td>${esc(l.item_name)}</td><td class="c">${esc(l.unit)}</td><td class="r">${c.cost == null ? '—' : money(c.cost, l.currency)}</td>`
        + `<td class="r">${fmtQty(c.exp)}</td><td class="r">${fmtQty(c.cnt)}</td><td class="r ${cls}">${c.variance == null ? '—' : (c.variance > 0 ? '+' : '') + fmtQty(c.variance)}</td>`
        + `<td class="r ${cls}">${money(c.varianceValue, l.currency)}</td><td class="r">${money(c.stockValue, l.currency)}</td><td>${esc(l.notes)}</td></tr>`
    }
  }
  if (sheet) for (let k = 0; k < 6; k++) body += `<tr><td class="c blank">${i + k + 1}</td><td></td><td></td><td></td><td></td></tr>`
  const total = sheet ? '' : `<tr class="tot"><td colspan="7" class="r">Totals</td><td class="r">${moneyMap(s.varianceValue)}</td><td class="r">${moneyMap(s.stockValue)}</td><td></td></tr>`
  const info = [
    ['Stock take', take.title, 'Location', locationName],
    ['Count date', fmtDate(take.count_date), 'Status', take.status === 'final' ? `Finalised ${take.finalised_at ? fmtDate(take.finalised_at.slice(0, 10)) : ''}` : 'Draft'],
    ['Counted by', take.counted_by || '', 'Items', String(lines.length)],
  ]
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(take.title)}</title>
<base href="${window.location.origin}/"><style>${PRINT_CSS(!sheet)}</style></head><body>
<div class="stripe"></div>
<div class="head"><img src="${LOGO_SRC}"><div class="t"><b>${sheet ? 'STOCK COUNT SHEET' : 'STOCK TAKE REPORT'}</b>${esc(locationName)} · ${fmtDate(take.count_date)}</div></div>
<table class="info"><tbody>${info.map(x => `<tr><td class="lab">${x[0]}</td><td class="val">${esc(x[1])}</td><td class="lab">${x[2]}</td><td class="val">${esc(x[3])}</td></tr>`).join('')}</tbody></table>
${sheet ? '' : `<div class="summary">
  <div><span>Items counted</span><b>${s.counted} / ${s.items}</b></div>
  <div><span>Lines with variance</span><b>${s.withVariance}</b> (${s.short} short, ${s.over} over)</div>
  <div><span>Net variance value</span><b>${moneyMap(s.varianceValue)}</b></div>
  <div><span>Stock value (counted)</span><b>${moneyMap(s.stockValue)}</b></div>
</div>`}
<div class="banner">${sheet ? 'COUNT EACH ITEM AND WRITE THE QUANTITY ON HAND' : 'COUNTED VS EXPECTED'}</div>
<table><colgroup>${cols.map(c => `<col style="width:${c[1]}%">`).join('')}</colgroup>
<thead><tr>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${body || `<tr><td colspan="${cols.length}">No items</td></tr>`}${total}</tbody></table>
<div class="notes"><b>Notes:</b><br>
${sheet
    ? '• Count physically; do not copy from previous counts. Write 0 if an item is not found.<br>• Add items not listed in the blank rows at the end with their unit.'
    : '• Variance = counted − expected. Expected comes from the last finalised count at this location (or was entered manually).<br>• Values use the unit cost in the Equipment Inventory at the time the item was added to this count.'}
${take.notes ? `<br>• ${esc(take.notes)}` : ''}</div>
<table class="sign"><tbody>
<tr><td class="lab" style="background:#E1EFF6;font-weight:700;width:16%">Counted by</td><td style="width:34%">${esc(take.counted_by || '')}</td><td style="background:#E1EFF6;font-weight:700;width:16%">Signature / date</td><td></td></tr>
<tr><td style="background:#E1EFF6;font-weight:700">Checked by</td><td></td><td style="background:#E1EFF6;font-weight:700">Signature / date</td><td></td></tr>
<tr><td style="background:#E1EFF6;font-weight:700">Approved by</td><td></td><td style="background:#E1EFF6;font-weight:700">Signature / date</td><td></td></tr>
</tbody></table>
<div class="foot"><span><b>Sosimple Energy</b> · Cheap energy. Clean business.</span><span>${esc(take.title)}</span></div>
</body></html>`
}

export async function exportTakeXlsx(take, locationName, lines, mode) {
  const sheet = mode === 'sheet'
  const sorted = sortLines(lines)
  const rows = []
  let cat = null, i = 0
  const qtyFmt = '#,##0.##;[Red]-#,##0.##;0'
  const moneyFmt = '#,##0.00;[Red]-#,##0.00;0.00'
  if (sheet) {
    for (const l of sorted) {
      if (l.category !== cat) { cat = l.category; rows.push({ section: cat }) }
      const k = ++i
      rows.push({ cells: () => [k, l.item_name, l.unit, null, null], input: [3, 4] })
    }
    for (let k = 1; k <= 6; k++) { const no = i + k; rows.push({ cells: () => [no, null, null, null, null], input: [1, 2, 3, 4] }) }
    return downloadXlsx({
      fileName: `${take.title} - Count Sheet`, sheetName: 'Count Sheet', title: 'STOCK COUNT SHEET', subtitle: `${locationName} · ${fmtDate(take.count_date)}`,
      info: [['Stock take', take.title], ['Location', locationName], ['Count date', fmtDate(take.count_date)], ['Counted by', take.counted_by || '']],
      columns: [{ header: '#', width: 6, align: 'center' }, { header: 'Item', width: 48 }, { header: 'Unit', width: 9, align: 'center' }, { header: 'Counted', width: 12, align: 'right', numFmt: qtyFmt }, { header: 'Notes', width: 34 }],
      rows,
      notes: ['Count physically; do not copy from previous counts. Write 0 if an item is not found.', 'Add items not listed in the blank rows at the end with their unit.'],
    })
  }
  // Report: live formulas for variance and values. Columns: A# B Category C Item D Unit E Cur F Cost G Exp H Cnt I Var J VarVal K StockVal L Notes
  for (const l of sorted) {
    if (l.category !== cat) { cat = l.category; rows.push({ section: cat }) }
    const k = ++i
    const c = lineCalc(l)
    rows.push({
      cells: r => [k, l.category, l.item_name, l.unit, l.currency || 'ZAR', c.cost, c.exp, c.cnt,
        { formula: `IF(OR(G${r}="",H${r}=""),"",H${r}-G${r})`, result: c.variance ?? '' },
        { formula: `IF(OR(I${r}="",F${r}=""),"",I${r}*F${r})`, result: c.varianceValue ?? '' },
        { formula: `IF(OR(H${r}="",F${r}=""),"",H${r}*F${r})`, result: c.stockValue ?? '' },
        l.notes || ''],
      input: [7],
    })
  }
  const s = summarise(lines)
  const curs = [...new Set(['ZAR', ...lines.map(l => l.currency || 'ZAR')])]
  return downloadXlsx({
    fileName: `${take.title} - Stock Take Report`, sheetName: 'Stock Take', title: 'STOCK TAKE REPORT', subtitle: `${locationName} · ${fmtDate(take.count_date)}`, landscape: true,
    info: [['Stock take', take.title], ['Location', locationName], ['Count date', fmtDate(take.count_date)], ['Counted by', take.counted_by || ''],
      ['Status', take.status === 'final' ? 'Finalised' : 'Draft'], ['Items counted', `${s.counted} / ${s.items}`]],
    columns: [
      { header: '#', width: 5, align: 'center' }, { header: 'Category', width: 16 }, { header: 'Item', width: 40 }, { header: 'Unit', width: 7, align: 'center' },
      { header: 'Cur.', width: 6, align: 'center' }, { header: 'Unit cost', width: 13, align: 'right', numFmt: moneyFmt },
      { header: 'Expected', width: 10, align: 'right', numFmt: qtyFmt }, { header: 'Counted', width: 10, align: 'right', numFmt: qtyFmt },
      { header: 'Variance', width: 10, align: 'right', numFmt: qtyFmt }, { header: 'Variance value', width: 15, align: 'right', numFmt: moneyFmt },
      { header: 'Stock value', width: 15, align: 'right', numFmt: moneyFmt }, { header: 'Notes', width: 30 },
    ],
    rows,
    totals: (f, l) => curs.filter(cur => cur === 'ZAR' || lines.some(x => (x.currency || 'ZAR') === cur)).map(cur => [
      null, null, `Total (${cur})`, null, cur, null, null, null, null,
      { formula: `SUMIF(E${f}:E${l},"${cur}",J${f}:J${l})`, result: s.varianceValue[cur] || 0 },
      { formula: `SUMIF(E${f}:E${l},"${cur}",K${f}:K${l})`, result: s.stockValue[cur] || 0 },
      null,
    ]),
    notes: ['Variance = counted − expected. Variance and value columns are live formulas.', 'Values use the unit cost in the Equipment Inventory at the time the item was added to this count.'],
  })
}

// ═════════════════════════════════════════════════════════════════════════════
export default function StockTakeTool({ T, cardStyle, selectStyle, userName = '', onEquipmentChanged }) {
  const [tab, setTab] = useState('takes') // takes | onhand | locations
  const [locations, setLocations] = useState([])
  const [takes, setTakes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState(null)
  const [newModal, setNewModal] = useState(null)
  const [filterLoc, setFilterLoc] = useState('All')
  const [filterStatus, setFilterStatus] = useState('All')

  const btn = (bg, fg = '#fff', border = 'none') => ({ padding: '8px 14px', background: bg, color: fg, border, borderRadius: '7px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' })
  const ghost = btn('transparent', T.textSecondary, `1px solid ${T.border}`)
  const labelStyle = { fontSize: '10px', fontWeight: 700, color: T.textMuted, textTransform: 'uppercase', letterSpacing: '0.6px', marginBottom: '4px' }
  const inp = { ...selectStyle, cursor: 'text', width: '100%', boxSizing: 'border-box' }
  const th = { padding: '8px 8px', fontSize: '10px', fontWeight: 700, color: T.textMuted, textTransform: 'uppercase', letterSpacing: '0.5px', textAlign: 'left', borderBottom: `1px solid ${T.border}`, whiteSpace: 'nowrap' }
  const td = { padding: '7px 8px', fontSize: '12px', color: T.textPrimary, borderBottom: `1px solid ${T.border}`, verticalAlign: 'middle' }
  const numTd = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }
  const ui = { T, cardStyle, selectStyle, btn, ghost, labelStyle, inp, th, td, numTd }

  async function loadAll() {
    setLoading(true); setError('')
    const [locRes, takeRes] = await Promise.all([
      supabase.from('stock_locations').select('*').order('name'),
      supabase.from('stock_takes').select('*, stock_take_lines(expected_qty, counted_qty, unit_cost, currency)').order('count_date', { ascending: false }).order('created_at', { ascending: false }).limit(300),
    ])
    if (locRes.error || takeRes.error) {
      const msg = (locRes.error || takeRes.error).message || ''
      setError(/relation .* does not exist|schema cache/i.test(msg)
        ? 'The stock take tables are not set up yet. Run supabase/stock_take.sql in the Supabase SQL Editor, then refresh.'
        : `Could not load stock takes: ${msg}`)
    } else {
      setLocations(locRes.data || [])
      setTakes(takeRes.data || [])
    }
    setLoading(false)
  }
  useEffect(() => { loadAll() }, [])

  const locName = id => locations.find(l => l.id === id)?.name || '—'
  const activeLocations = locations.filter(l => l.active)

  if (openId) {
    return <StockTakeEditor ui={ui} takeId={openId} locations={locations} userName={userName} onEquipmentChanged={onEquipmentChanged}
      onClose={() => { setOpenId(null); loadAll() }} />
  }

  const shownTakes = takes.filter(t => (filterLoc === 'All' || t.location_id === filterLoc) && (filterStatus === 'All' || t.status === filterStatus))

  const tabBtn = (id, icon, label) => (
    <button key={id} onClick={() => setTab(id)} style={{
      padding: '8px 14px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px',
      background: 'transparent', border: 'none', borderBottom: `2px solid ${tab === id ? T.blue : 'transparent'}`, color: tab === id ? T.blue : T.textSecondary,
    }}><i className={`ti ${icon}`} />{label}</button>
  )

  return (
    <div>
      <div style={{ display: 'flex', gap: '4px', borderBottom: `1px solid ${T.border}`, marginBottom: '16px' }}>
        {tabBtn('takes', 'ti-clipboard-list', 'Stock takes')}
        {tabBtn('onhand', 'ti-building-warehouse', 'Stock on hand')}
        {tabBtn('locations', 'ti-map-pin', 'Locations')}
      </div>

      {error && <div style={{ ...cardStyle, padding: '10px 14px', marginBottom: '12px', borderLeft: `3px solid ${T.red}`, color: T.red, fontSize: '12px', fontWeight: 600 }}>{error}</div>}

      {loading ? (
        <div style={{ ...cardStyle, padding: '30px', textAlign: 'center', color: T.textMuted, fontSize: '12px' }}>Loading…</div>
      ) : tab === 'takes' ? (
        <div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginBottom: '12px' }}>
            <button disabled={!activeLocations.length} onClick={() => {
              const recent = takes.find(t => activeLocations.some(l => l.id === t.location_id))
              const loc = recent ? activeLocations.find(l => l.id === recent.location_id) : activeLocations[0]
              setNewModal({ title: '', location_id: loc?.id || '', count_date: todayIso(), counted_by: userName, prefill: 'last', saving: false, error: '' })
            }} style={btn(T.blue)}><i className="ti ti-plus" />New stock take</button>
            <select value={filterLoc} onChange={e => setFilterLoc(e.target.value)} style={selectStyle}>
              <option value="All">All locations</option>
              {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} style={selectStyle}>
              <option value="All">All statuses</option><option value="draft">Draft</option><option value="final">Finalised</option>
            </select>
            <div style={{ flex: 1 }} />
            <button onClick={loadAll} style={ghost}><i className="ti ti-refresh" />Refresh</button>
          </div>

          <div style={{ ...cardStyle, overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                <th style={th}>Stock take</th><th style={th}>Location</th><th style={th}>Date</th><th style={th}>Status</th><th style={th}>Counted by</th>
                <th style={{ ...th, textAlign: 'right' }}>Counted</th><th style={{ ...th, textAlign: 'right' }}>Variances</th>
                <th style={{ ...th, textAlign: 'right' }}>Variance value</th><th style={{ ...th, textAlign: 'right' }}>Stock value</th>
              </tr></thead>
              <tbody>
                {shownTakes.length === 0 && (
                  <tr><td colSpan={9} style={{ ...td, textAlign: 'center', color: T.textMuted, padding: '28px' }}>
                    {takes.length ? 'No stock takes match the filters.' : 'No stock takes yet. Click “New stock take” to start one.'}
                  </td></tr>
                )}
                {shownTakes.map(t => {
                  const s = summarise(t.stock_take_lines || [])
                  return (
                    <tr key={t.id} onClick={() => setOpenId(t.id)} style={{ cursor: 'pointer' }}
                      onMouseEnter={e => { e.currentTarget.style.background = T.bgRow }} onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}>
                      <td style={{ ...td, fontWeight: 700 }}>{t.title}</td>
                      <td style={td}>{locName(t.location_id)}</td>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(t.count_date)}</td>
                      <td style={td}><StatusBadge T={T} status={t.status} /></td>
                      <td style={td}>{t.counted_by || '—'}</td>
                      <td style={numTd}>{s.counted} / {s.items}</td>
                      <td style={{ ...numTd, color: s.withVariance ? T.orange : T.textMuted }}>{s.withVariance}</td>
                      <td style={{ ...numTd, color: Object.values(s.varianceValue).some(v => v < 0) ? T.red : T.textPrimary }}>{moneyMap(s.varianceValue)}</td>
                      <td style={numTd}>{moneyMap(s.stockValue)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === 'onhand' ? (
        <StockOnHand ui={ui} locations={locations} takes={takes} />
      ) : (
        <LocationsManager ui={ui} locations={locations} takes={takes} reload={loadAll} />
      )}

      {newModal && (
        <NewTakeModal ui={ui} modal={newModal} setModal={setNewModal} locations={activeLocations} userName={userName}
          onCreated={id => { setNewModal(null); setOpenId(id) }} />
      )}
    </div>
  )
}

function StatusBadge({ T, status }) {
  const fin = status === 'final'
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '10px', fontWeight: 700, padding: '2px 8px', borderRadius: '10px',
      color: fin ? T.green : T.orange, border: `1px solid ${fin ? T.green : T.orange}`, whiteSpace: 'nowrap' }}>
      <i className={`ti ${fin ? 'ti-lock' : 'ti-pencil'}`} />{fin ? 'Finalised' : 'Draft'}
    </span>
  )
}

function Modal({ T, title, onClose, children, width = '520px' }) {
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(10,20,35,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div onClick={e => e.stopPropagation()} style={{ background: T.bgPanel, border: `1px solid ${T.border}`, borderRadius: '10px', width, maxWidth: '100%', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '14px 18px', borderBottom: `1px solid ${T.border}` }}>
          <span style={{ fontSize: '14px', fontWeight: 800, color: T.textPrimary, flex: 1 }}>{title}</span>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: T.textMuted, cursor: 'pointer', fontSize: '18px' }}><i className="ti ti-x" /></button>
        </div>
        <div style={{ padding: '16px 18px', overflowY: 'auto' }}>{children}</div>
      </div>
    </div>
  )
}

// Latest finalised take at a location (optionally before a date / excluding a take)
async function lastFinalLines(locationId, excludeId) {
  let q = supabase.from('stock_takes').select('id, count_date, title').eq('location_id', locationId).eq('status', 'final')
    .order('count_date', { ascending: false }).order('finalised_at', { ascending: false }).limit(1)
  if (excludeId) q = q.neq('id', excludeId)
  const { data: prev, error } = await q
  if (error) throw error
  if (!prev?.length) return { prev: null, lines: [] }
  const { data: lines, error: e2 } = await supabase.from('stock_take_lines').select('*').eq('stock_take_id', prev[0].id)
  if (e2) throw e2
  return { prev: prev[0], lines: lines || [] }
}

function lineFromEquipment(eq, extra = {}) {
  return { equipment_id: eq.id, item_name: eq.name, category: eq.category || 'Other Accessories', unit: 'No.', unit_cost: eq.cost ?? null, currency: eq.currency || 'ZAR', ...extra }
}

function NewTakeModal({ ui, modal, setModal, locations, onCreated }) {
  const { T, btn, ghost, labelStyle, inp, selectStyle } = ui
  const set = (k, v) => setModal(m => ({ ...m, [k]: v }))
  const loc = locations.find(l => l.id === modal.location_id)
  const autoTitle = `${loc?.name || 'Stock take'} – ${modal.count_date ? new Date(`${modal.count_date}T00:00:00`).toLocaleDateString('en-ZA', { month: 'short', year: 'numeric' }) : ''}`

  async function create() {
    if (!modal.location_id) { set('error', 'Pick a location.'); return }
    setModal(m => ({ ...m, saving: true, error: '' }))
    try {
      const { data: take, error } = await supabase.from('stock_takes').insert([{
        title: modal.title.trim() || autoTitle, location_id: modal.location_id, count_date: modal.count_date || todayIso(),
        counted_by: modal.counted_by || null, created_by: modal.counted_by || null, status: 'draft',
      }]).select().single()
      if (error) throw error

      const { data: eqs, error: eqErr } = await supabase.from('equipment_inventory').select('*').order('category').order('name')
      if (eqErr) throw eqErr
      const eqById = Object.fromEntries((eqs || []).map(e => [e.id, e]))
      let lines = []
      let prefill = modal.prefill
      if (prefill === 'last') {
        const { lines: prevLines } = await lastFinalLines(modal.location_id)
        if (prevLines.length) {
          lines = prevLines.map(p => {
            const eq = p.equipment_id && eqById[p.equipment_id]
            return eq
              ? lineFromEquipment(eq, { unit: p.unit, expected_qty: p.counted_qty })
              : { equipment_id: null, item_name: p.item_name, category: p.category, unit: p.unit, unit_cost: p.unit_cost, currency: p.currency, expected_qty: p.counted_qty }
          })
        } else prefill = 'all'
      }
      if (prefill === 'all') lines = (eqs || []).map(eq => lineFromEquipment(eq))
      if (lines.length) {
        const rows = sortLines(lines).map((l, i) => ({ ...l, stock_take_id: take.id, sort_order: i }))
        const { error: lErr } = await supabase.from('stock_take_lines').insert(rows)
        if (lErr) throw lErr
      }
      onCreated(take.id)
    } catch (e) {
      setModal(m => ({ ...m, saving: false, error: `Could not create the stock take: ${e.message || e}` }))
    }
  }

  const opt = (v, title, desc) => (
    <label key={v} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', padding: '8px 10px', border: `1px solid ${modal.prefill === v ? T.blue : T.border}`, borderRadius: '7px', cursor: 'pointer', marginBottom: '6px' }}>
      <input type="radio" checked={modal.prefill === v} onChange={() => set('prefill', v)} style={{ marginTop: '2px' }} />
      <span><span style={{ fontSize: '12px', fontWeight: 700, color: T.textPrimary }}>{title}</span><br /><span style={{ fontSize: '11px', color: T.textMuted }}>{desc}</span></span>
    </label>
  )

  return (
    <Modal T={T} title="New stock take" onClose={() => !modal.saving && setModal(null)}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
        <label style={{ gridColumn: '1 / -1' }}><div style={labelStyle}>Title</div>
          <input value={modal.title} placeholder={autoTitle} onChange={e => set('title', e.target.value)} style={inp} /></label>
        <label><div style={labelStyle}>Location</div>
          <select value={modal.location_id} onChange={e => set('location_id', e.target.value)} style={{ ...selectStyle, width: '100%' }}>
            {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select></label>
        <label><div style={labelStyle}>Count date</div>
          <input type="date" value={modal.count_date} onChange={e => set('count_date', e.target.value)} style={inp} /></label>
        <label style={{ gridColumn: '1 / -1' }}><div style={labelStyle}>Counted by</div>
          <input value={modal.counted_by} onChange={e => set('counted_by', e.target.value)} style={inp} /></label>
      </div>
      <div style={labelStyle}>Start with</div>
      {opt('last', 'Items from the last finalised count here', 'Expected quantity = what was counted last time. If this location has no finalised count yet, all inventory items are added instead.')}
      {opt('all', 'All Equipment Inventory items', 'Every catalogue item, with no expected quantity.')}
      {opt('none', 'Empty list', 'Add items yourself.')}
      {modal.error && <div style={{ color: T.red, fontSize: '12px', fontWeight: 600, marginTop: '8px' }}>{modal.error}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '14px' }}>
        <button onClick={() => setModal(null)} disabled={modal.saving} style={ghost}>Cancel</button>
        <button onClick={create} disabled={modal.saving} style={btn(T.blue)}><i className="ti ti-check" />{modal.saving ? 'Creating…' : 'Create'}</button>
      </div>
    </Modal>
  )
}

// ═════════════════════════════════════════════════════════════════════════════
function StockTakeEditor({ ui, takeId, locations, userName, onClose, onEquipmentChanged }) {
  const { T, cardStyle, selectStyle, btn, ghost, labelStyle, inp, th, td, numTd } = ui
  const [take, setTake] = useState(null)
  const [lines, setLines] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saveState, setSaveState] = useState('') // '' | saving | saved | error
  const [search, setSearch] = useState('')
  const [cat, setCat] = useState('All')
  const [show, setShow] = useState('all') // all | uncounted | variance
  const [picker, setPicker] = useState(null)
  const [busy, setBusy] = useState('')
  const pending = useRef({})      // lineId → patch
  const pendingTake = useRef({})  // take patch
  const timer = useRef(null)

  const readOnly = take?.status === 'final'
  const location = locations.find(l => l.id === take?.location_id)

  async function load() {
    setLoading(true)
    const [tRes, lRes] = await Promise.all([
      supabase.from('stock_takes').select('*').eq('id', takeId).single(),
      supabase.from('stock_take_lines').select('*').eq('stock_take_id', takeId),
    ])
    if (tRes.error || lRes.error) setError(`Could not load the stock take: ${(tRes.error || lRes.error).message}`)
    else { setTake(tRes.data); setLines(sortLines(lRes.data || [])) }
    setLoading(false)
  }
  useEffect(() => { load() }, [takeId])

  async function flush() {
    clearTimeout(timer.current)
    const lp = pending.current, tp = pendingTake.current
    pending.current = {}; pendingTake.current = {}
    const jobs = Object.entries(lp).map(([id, patch]) => supabase.from('stock_take_lines').update(patch).eq('id', id))
    if (Object.keys(tp).length) jobs.push(supabase.from('stock_takes').update(tp).eq('id', takeId))
    if (!jobs.length) return true
    setSaveState('saving')
    const res = await Promise.all(jobs)
    const bad = res.find(r => r.error)
    if (bad) {
      // put the failed changes back so the next save retries them
      pending.current = { ...lp, ...pending.current }; pendingTake.current = { ...tp, ...pendingTake.current }
      setSaveState('error'); setError(`Could not save: ${bad.error.message}`); return false
    }
    setSaveState('saved'); return true
  }
  const schedule = () => { clearTimeout(timer.current); timer.current = setTimeout(flush, 700) }
  useEffect(() => () => { clearTimeout(timer.current); flush() }, [])

  function updateLine(id, patch) {
    setLines(ls => ls.map(l => (l.id === id ? { ...l, ...patch } : l)))
    pending.current[id] = { ...(pending.current[id] || {}), ...patch }
    schedule()
  }
  function updateTake(patch) {
    setTake(t => ({ ...t, ...patch }))
    pendingTake.current = { ...pendingTake.current, ...patch }
    schedule()
  }

  async function removeLine(l) {
    if (!window.confirm(`Remove “${l.item_name}” from this stock take?`)) return
    delete pending.current[l.id]
    const { error: e } = await supabase.from('stock_take_lines').delete().eq('id', l.id)
    if (e) setError(`Could not remove: ${e.message}`)
    else setLines(ls => ls.filter(x => x.id !== l.id))
  }

  async function addLines(newLines) {
    if (!newLines.length) return
    const base = lines.length
    const rows = newLines.map((l, i) => ({ ...l, stock_take_id: takeId, sort_order: base + i }))
    const { data, error: e } = await supabase.from('stock_take_lines').insert(rows).select()
    if (e) { setError(`Could not add items: ${e.message}`); return false }
    setLines(ls => sortLines([...ls, ...(data || [])]))
    return true
  }

  async function loadExpected() {
    setBusy('expected'); setError('')
    try {
      await flush()
      const { prev, lines: prevLines } = await lastFinalLines(take.location_id, takeId)
      if (!prev) { setError(`${location?.name || 'This location'} has no other finalised stock take to take expected quantities from.`); return }
      const byKey = Object.fromEntries(prevLines.map(p => [itemKey(p), p]))
      let n = 0
      for (const l of lines) {
        const p = byKey[itemKey(l)]
        const v = p ? p.counted_qty : null
        if (num(l.expected_qty) !== num(v)) { updateLine(l.id, { expected_qty: v }); n++ }
      }
      await flush()
      window.alert(`Expected quantities taken from “${prev.title}” (${fmtDate(prev.count_date)}). ${n} line${n === 1 ? '' : 's'} changed. Items not in that count now have no expected quantity.`)
    } catch (e) { setError(`Could not load expected quantities: ${e.message || e}`) } finally { setBusy('') }
  }

  function blanksToZero() {
    const blanks = lines.filter(l => num(l.counted_qty) == null)
    if (!blanks.length) return
    if (!window.confirm(`Set ${blanks.length} uncounted line${blanks.length === 1 ? '' : 's'} to 0?`)) return
    blanks.forEach(l => updateLine(l.id, { counted_qty: 0 }))
  }

  async function finalise() {
    const uncounted = lines.filter(l => num(l.counted_qty) == null).length
    const msg = uncounted
      ? `${uncounted} line${uncounted === 1 ? ' is' : 's are'} not counted. Finalise anyway? Uncounted lines will not show in Stock on hand.`
      : 'Finalise this stock take? It will be locked and become the stock on hand for this location.'
    if (!window.confirm(msg)) return
    if (!(await flush())) return
    const patch = { status: 'final', finalised_at: new Date().toISOString(), finalised_by: userName || null }
    const { error: e } = await supabase.from('stock_takes').update(patch).eq('id', takeId)
    if (e) setError(`Could not finalise: ${e.message}`); else setTake(t => ({ ...t, ...patch }))
  }
  async function reopen() {
    if (!window.confirm('Reopen this stock take for editing? It will no longer count as stock on hand until finalised again.')) return
    const patch = { status: 'draft', finalised_at: null, finalised_by: null }
    const { error: e } = await supabase.from('stock_takes').update(patch).eq('id', takeId)
    if (e) setError(`Could not reopen: ${e.message}`); else setTake(t => ({ ...t, ...patch }))
  }
  async function deleteTake() {
    if (!window.confirm(`Delete “${take.title}” and all its lines? This cannot be undone.`)) return
    pending.current = {}; pendingTake.current = {}
    const { error: e } = await supabase.from('stock_takes').delete().eq('id', takeId)
    if (e) setError(`Could not delete: ${e.message}`); else onClose()
  }

  async function doExport(kind) {
    setBusy(kind); setError('')
    try {
      await flush()
      const ln = location?.name || ''
      if (kind === 'sheet-pdf') printHtml(buildTakeHtml(take, ln, lines, 'sheet'), `${take.title} - Count Sheet`)
      if (kind === 'report-pdf') printHtml(buildTakeHtml(take, ln, lines, 'report'), `${take.title} - Stock Take Report`)
      if (kind === 'sheet-xlsx') await exportTakeXlsx(take, ln, lines, 'sheet')
      if (kind === 'report-xlsx') await exportTakeXlsx(take, ln, lines, 'report')
    } catch (e) { setError(`Could not export: ${e.message || e}`) } finally { setBusy('') }
  }

  const s = useMemo(() => summarise(lines), [lines])
  const q = search.trim().toLowerCase()
  const shown = lines.filter(l => {
    if (cat !== 'All' && l.category !== cat) return false
    if (q && !(l.item_name || '').toLowerCase().includes(q) && !(l.notes || '').toLowerCase().includes(q)) return false
    const c = lineCalc(l)
    if (show === 'uncounted' && c.cnt != null) return false
    if (show === 'variance' && !(c.variance != null && c.variance !== 0)) return false
    return true
  })
  const cats = [...new Set(lines.map(l => l.category))]

  if (loading) return <div style={{ ...cardStyle, padding: '30px', textAlign: 'center', color: T.textMuted, fontSize: '12px' }}>Loading…</div>
  if (!take) return (
    <div>
      <button onClick={onClose} style={ghost}><i className="ti ti-arrow-left" />All stock takes</button>
      <div style={{ color: T.red, fontSize: '12px', marginTop: '12px' }}>{error || 'Stock take not found.'}</div>
    </div>
  )

  const cellInp = { ...selectStyle, cursor: readOnly ? 'default' : 'text', padding: '5px 7px', fontSize: '12px', width: '100%', boxSizing: 'border-box', textAlign: 'right' }
  const tile = (label, value, color, sub) => (
    <div style={{ ...cardStyle, padding: '12px 14px', borderTop: `3px solid ${color}` }}>
      <div style={labelStyle}>{label}</div>
      <div style={{ fontSize: '17px', fontWeight: 800, color: T.textPrimary, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sub && <div style={{ fontSize: '11px', color: T.textMuted, marginTop: '2px' }}>{sub}</div>}
    </div>
  )
  const varianceNeg = Object.values(s.varianceValue).some(v => v < 0)

  let lastCat = null
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
        <button onClick={async () => { await flush(); onClose() }} style={ghost}><i className="ti ti-arrow-left" />All stock takes</button>
        <StatusBadge T={T} status={take.status} />
        <span style={{ fontSize: '11px', color: saveState === 'error' ? T.red : T.textMuted }}>
          {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'All changes saved' : saveState === 'error' ? 'Not saved' : ''}
        </span>
        <div style={{ flex: 1 }} />
        <select value="" disabled={!!busy} onChange={e => { const v = e.target.value; e.target.value = ''; if (v) doExport(v) }} style={{ ...selectStyle, fontWeight: 700 }}>
          <option value="">{busy && busy.includes('-') ? 'Preparing…' : 'Export…'}</option>
          <option value="sheet-pdf">Blank count sheet – PDF</option>
          <option value="sheet-xlsx">Blank count sheet – Excel</option>
          <option value="report-pdf">Stock take report – PDF</option>
          <option value="report-xlsx">Stock take report – Excel</option>
        </select>
        {readOnly
          ? <button onClick={reopen} style={ghost}><i className="ti ti-lock-open" />Reopen</button>
          : <>
            <button onClick={deleteTake} style={{ ...ghost, color: T.red }}><i className="ti ti-trash" />Delete</button>
            <button onClick={finalise} style={btn(T.green)}><i className="ti ti-lock" />Finalise</button>
          </>}
      </div>

      {error && <div style={{ ...cardStyle, padding: '10px 14px', marginBottom: '12px', borderLeft: `3px solid ${T.red}`, color: T.red, fontSize: '12px', fontWeight: 600, display: 'flex', gap: '8px' }}>
        <span style={{ flex: 1 }}>{error}</span><button onClick={() => setError('')} style={{ background: 'none', border: 'none', color: T.red, cursor: 'pointer' }}><i className="ti ti-x" /></button>
      </div>}

      {/* Details */}
      <div style={{ ...cardStyle, padding: '14px 18px', marginBottom: '12px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '12px' }}>
          <label style={{ gridColumn: 'span 2' }}><div style={labelStyle}>Title</div>
            <input value={take.title || ''} disabled={readOnly} onChange={e => updateTake({ title: e.target.value })} style={inp} /></label>
          <label><div style={labelStyle}>Location</div>
            <select value={take.location_id} disabled={readOnly} onChange={e => updateTake({ location_id: e.target.value })} style={{ ...selectStyle, width: '100%' }}>
              {locations.filter(l => l.active || l.id === take.location_id).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select></label>
          <label><div style={labelStyle}>Count date</div>
            <input type="date" value={take.count_date || ''} disabled={readOnly} onChange={e => e.target.value && updateTake({ count_date: e.target.value })} style={inp} /></label>
          <label><div style={labelStyle}>Counted by</div>
            <input value={take.counted_by || ''} disabled={readOnly} onChange={e => updateTake({ counted_by: e.target.value })} style={inp} /></label>
          <label style={{ gridColumn: '1 / -1' }}><div style={labelStyle}>Notes</div>
            <input value={take.notes || ''} disabled={readOnly} placeholder="e.g. Container 2 not accessible – count next week" onChange={e => updateTake({ notes: e.target.value })} style={inp} /></label>
        </div>
        {readOnly && <div style={{ fontSize: '11px', color: T.textMuted, marginTop: '8px' }}>
          <i className="ti ti-lock" /> Finalised {take.finalised_at ? fmtDate(take.finalised_at.slice(0, 10)) : ''}{take.finalised_by ? ` by ${take.finalised_by}` : ''}. Reopen to make changes.
        </div>}
      </div>

      {/* Summary */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px', marginBottom: '12px' }}>
        {tile('Items counted', `${s.counted} / ${s.items}`, T.blue, s.items - s.counted ? `${s.items - s.counted} still to count` : 'All counted')}
        {tile('Lines with variance', s.withVariance, T.orange, `${s.short} short · ${s.over} over`)}
        {tile('Net variance value', moneyMap(s.varianceValue), varianceNeg ? T.red : T.green)}
        {tile('Stock value (counted)', moneyMap(s.stockValue), T.green, s.noCost ? `${s.noCost} item${s.noCost === 1 ? '' : 's'} without a cost` : null)}
      </div>

      {/* Toolbar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
        <input placeholder="Search items…" value={search} onChange={e => setSearch(e.target.value)} style={{ ...selectStyle, cursor: 'text', width: '200px' }} />
        <select value={cat} onChange={e => setCat(e.target.value)} style={selectStyle}>
          <option value="All">All categories</option>
          {cats.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={show} onChange={e => setShow(e.target.value)} style={selectStyle}>
          <option value="all">All lines</option><option value="uncounted">Not counted yet</option><option value="variance">Variances only</option>
        </select>
        <div style={{ flex: 1 }} />
        {!readOnly && <>
          <button onClick={loadExpected} disabled={!!busy} style={ghost} title="Set expected = counted quantities from the last finalised count at this location"><i className="ti ti-history" />{busy === 'expected' ? 'Loading…' : 'Expected from last count'}</button>
          <button onClick={blanksToZero} style={ghost} title="Items not found: set all blank counts to 0"><i className="ti ti-circle-0" />Blanks to 0</button>
          <button onClick={() => setPicker({ search: '', category: 'All', selected: {}, quick: null })} style={btn(T.blue)}><i className="ti ti-plus" />Add items</button>
        </>}
      </div>

      {/* Lines */}
      <div style={{ ...cardStyle, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '1150px' }}>
          <thead><tr>
            <th style={th}>Item</th><th style={th}>Unit</th>
            <th style={{ ...th, textAlign: 'right' }}>Unit cost</th>
            <th style={{ ...th, textAlign: 'right', width: '95px' }}>Expected</th>
            <th style={{ ...th, textAlign: 'right', width: '95px' }}>Counted</th>
            <th style={{ ...th, textAlign: 'right' }}>Variance</th>
            <th style={{ ...th, textAlign: 'right' }}>Variance value</th>
            <th style={{ ...th, textAlign: 'right' }}>Stock value</th>
            <th style={th}>Notes</th>{!readOnly && <th style={th} />}
          </tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={10} style={{ ...td, textAlign: 'center', color: T.textMuted, padding: '26px' }}>
              {lines.length ? 'No lines match the filters.' : 'No items yet. Click “Add items”.'}
            </td></tr>}
            {[...shown].sort((a, b) => (CATEGORIES.indexOf(a.category) + 1 || 99) - (CATEGORIES.indexOf(b.category) + 1 || 99) || (a.category || '').localeCompare(b.category || '')).flatMap(l => {
              const c = lineCalc(l)
              const vColor = c.variance == null || c.variance === 0 ? T.textMuted : c.variance < 0 ? T.red : T.blue
              const out = []
              if (l.category !== lastCat) {
                lastCat = l.category
                out.push(<tr key={`cat-${l.category}`}><td colSpan={10} style={{ ...td, background: T.bgMuted, fontWeight: 800, fontSize: '11px', color: T.textSecondary, borderLeft: `3px solid ${T.green}` }}>{l.category}</td></tr>)
              }
              out.push(
                <tr key={l.id}>
                  <td style={{ ...td, minWidth: '230px' }}>
                    {readOnly ? (
                      <span style={{ fontWeight: 600 }}>{l.item_name}</span>
                    ) : (
                      <input value={l.item_name || ''} title="Item name (this stock take only)" onChange={e => updateLine(l.id, { item_name: e.target.value })}
                        onBlur={e => { if (!e.target.value.trim()) updateLine(l.id, { item_name: 'Unnamed item' }) }}
                        style={{ ...cellInp, textAlign: 'left', fontWeight: 600 }} />
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                      {readOnly ? (
                        <span style={{ fontSize: '10px', color: T.textMuted }}>{l.category}</span>
                      ) : (
                        <select value={l.category} title="Category" onChange={e => updateLine(l.id, { category: e.target.value })}
                          style={{ ...selectStyle, padding: '2px 6px', fontSize: '10px', color: T.textSecondary }}>
                          {[...new Set([...CATEGORIES, l.category])].map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      )}
                      {!l.equipment_id && <span title="Not linked to an Equipment Inventory item" style={{ fontSize: '10px', color: T.textMuted }}>(manual)</span>}
                    </div>
                  </td>
                  <td style={td}>
                    <select value={l.unit || 'No.'} disabled={readOnly} onChange={e => updateLine(l.id, { unit: e.target.value })} style={{ ...selectStyle, padding: '4px 6px' }}>
                      {[...new Set([...UNITS, l.unit || 'No.'])].map(u => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </td>
                  <td style={readOnly ? numTd : { ...td, minWidth: '150px' }}>
                    {readOnly ? (c.cost == null ? <span style={{ color: T.textMuted }}>—</span> : money(c.cost, l.currency)) : (
                      <div style={{ display: 'flex', gap: '4px' }}>
                        <select value={l.currency || 'ZAR'} title="Currency" onChange={e => updateLine(l.id, { currency: e.target.value })} style={{ ...selectStyle, padding: '4px 4px', fontSize: '11px' }}>
                          {Object.keys(CURRENCY_SYMBOLS).map(cu => <option key={cu} value={cu}>{CURRENCY_SYMBOLS[cu]}</option>)}
                        </select>
                        <input type="number" step="any" min="0" value={l.unit_cost ?? ''} placeholder="—" title="Unit cost (this stock take only)"
                          onChange={e => updateLine(l.id, { unit_cost: num(e.target.value) })} style={cellInp} />
                      </div>
                    )}
                  </td>
                  <td style={td}><input type="number" step="any" disabled={readOnly} value={l.expected_qty ?? ''} onChange={e => updateLine(l.id, { expected_qty: num(e.target.value) })} style={cellInp} /></td>
                  <td style={td}><input type="number" step="any" min="0" disabled={readOnly} value={l.counted_qty ?? ''} onChange={e => updateLine(l.id, { counted_qty: num(e.target.value) })}
                    style={{ ...cellInp, borderColor: c.cnt == null && !readOnly ? T.orange : T.border, fontWeight: 700 }} /></td>
                  <td style={{ ...numTd, color: vColor, fontWeight: 700 }}>{c.variance == null ? '—' : `${c.variance > 0 ? '+' : ''}${fmtQty(c.variance)}`}</td>
                  <td style={{ ...numTd, color: vColor }}>{money(c.varianceValue, l.currency)}</td>
                  <td style={numTd}>{money(c.stockValue, l.currency)}</td>
                  <td style={{ ...td, minWidth: '150px' }}><input value={l.notes || ''} disabled={readOnly} onChange={e => updateLine(l.id, { notes: e.target.value })} style={{ ...cellInp, textAlign: 'left' }} /></td>
                  {!readOnly && <td style={td}><button onClick={() => removeLine(l)} title="Remove line" style={{ background: 'transparent', border: `1px solid ${T.border}`, color: T.red, borderRadius: '5px', padding: '3px 6px', cursor: 'pointer' }}><i className="ti ti-trash" /></button></td>}
                </tr>
              )
              return out
            })}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: '11px', color: T.textMuted, marginTop: '8px' }}>
        Variance = counted − expected (red = short, blue = over). Values use the unit cost copied from the Equipment Inventory when the item was added. Name, category, unit and cost can be edited per line; edits apply to this stock take only. Changes save automatically.
      </div>

      {picker && <ItemPicker ui={ui} picker={picker} setPicker={setPicker} existing={lines} onEquipmentChanged={onEquipmentChanged}
        onAdd={async newLines => { if (await addLines(newLines)) setPicker(null) }} />}
    </div>
  )
}

function ItemPicker({ ui, picker, setPicker, existing, onAdd, onEquipmentChanged }) {
  const { T, selectStyle, btn, ghost, labelStyle, inp } = ui
  const [eqs, setEqs] = useState(null)
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    supabase.from('equipment_inventory').select('*').order('category').order('name')
      .then(({ data, error }) => { if (error) setErr(error.message); setEqs(data || []) })
  }, [])
  const have = new Set(existing.map(l => l.equipment_id).filter(Boolean))
  const q = picker.search.trim().toLowerCase()
  const list = (eqs || []).filter(e => !have.has(e.id) && (picker.category === 'All' || e.category === picker.category) &&
    (!q || `${e.name} ${e.description || ''} ${e.technical_spec || ''}`.toLowerCase().includes(q)))
  const selectedIds = Object.keys(picker.selected).filter(k => picker.selected[k])
  const toggle = id => setPicker(p => ({ ...p, selected: { ...p.selected, [id]: !p.selected[id] } }))
  const allShownSelected = list.length > 0 && list.every(e => picker.selected[e.id])
  const quick = picker.quick
  const setQuick = (k, v) => setPicker(p => ({ ...p, quick: { ...p.quick, [k]: v } }))

  async function addSelected() {
    setSaving(true)
    const byId = Object.fromEntries((eqs || []).map(e => [e.id, e]))
    await onAdd(selectedIds.map(id => lineFromEquipment(byId[id])))
    setSaving(false)
  }

  async function quickAdd() {
    if (!quick.name.trim()) { setErr('Enter an item name.'); return }
    setSaving(true); setErr('')
    const payload = { name: quick.name.trim(), category: quick.category, cost: num(quick.cost), currency: quick.currency || 'ZAR' }
    const { data, error } = await supabase.from('equipment_inventory').insert([payload]).select().single()
    if (error) { setErr(`Could not add to the inventory: ${error.message}`); setSaving(false); return }
    onEquipmentChanged?.()
    await onAdd([lineFromEquipment(data, { unit: quick.unit || 'No.', counted_qty: num(quick.counted) })])
    setSaving(false)
  }

  return (
    <Modal T={T} title="Add items to the stock take" width="720px" onClose={() => !saving && setPicker(null)}>
      {!quick ? <>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
          <input autoFocus placeholder="Search the Equipment Inventory…" value={picker.search} onChange={e => setPicker(p => ({ ...p, search: e.target.value }))} style={{ ...selectStyle, cursor: 'text', flex: 1, minWidth: '200px' }} />
          <select value={picker.category} onChange={e => setPicker(p => ({ ...p, category: e.target.value }))} style={selectStyle}>
            <option value="All">All categories</option>{CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div style={{ border: `1px solid ${T.border}`, borderRadius: '7px', maxHeight: '46vh', overflowY: 'auto' }}>
          {eqs == null ? <div style={{ padding: '20px', textAlign: 'center', color: T.textMuted, fontSize: '12px' }}>Loading…</div>
            : list.length === 0 ? <div style={{ padding: '20px', textAlign: 'center', color: T.textMuted, fontSize: '12px' }}>No inventory items to add{q ? ' for this search' : ''}. Use “New item” if it isn’t in the inventory yet.</div>
              : <>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px', borderBottom: `1px solid ${T.border}`, fontSize: '11px', fontWeight: 700, color: T.textSecondary, cursor: 'pointer' }}>
                  <input type="checkbox" checked={allShownSelected} onChange={() => setPicker(p => {
                    const sel = { ...p.selected }; list.forEach(e => { sel[e.id] = !allShownSelected }); return { ...p, selected: sel }
                  })} /> Select all shown ({list.length})
                </label>
                {list.map(e => (
                  <label key={e.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px', borderBottom: `1px solid ${T.border}`, cursor: 'pointer', background: picker.selected[e.id] ? T.glowBlue : 'transparent' }}>
                    <input type="checkbox" checked={!!picker.selected[e.id]} onChange={() => toggle(e.id)} />
                    <span style={{ flex: 1, fontSize: '12px', color: T.textPrimary, fontWeight: 600 }}>{e.name}</span>
                    <span style={{ fontSize: '11px', color: T.textMuted }}>{e.category}</span>
                    <span style={{ fontSize: '11px', color: T.textSecondary, width: '100px', textAlign: 'right' }}>{e.cost == null ? '—' : money(Number(e.cost), e.currency || 'ZAR')}</span>
                  </label>
                ))}
              </>}
        </div>
        {err && <div style={{ color: T.red, fontSize: '12px', marginTop: '8px' }}>{err}</div>}
        <div style={{ display: 'flex', gap: '8px', marginTop: '12px', alignItems: 'center' }}>
          <button onClick={() => setPicker(p => ({ ...p, quick: { name: p.search, category: p.category === 'All' ? 'Other Accessories' : p.category, cost: '', currency: 'ZAR', unit: 'No.', counted: '' } }))} style={ghost}>
            <i className="ti ti-square-plus" />New item (not in inventory)
          </button>
          <div style={{ flex: 1 }} />
          <button onClick={() => setPicker(null)} style={ghost}>Cancel</button>
          <button onClick={addSelected} disabled={!selectedIds.length || saving} style={btn(T.blue)}><i className="ti ti-check" />{saving ? 'Adding…' : `Add ${selectedIds.length || ''} item${selectedIds.length === 1 ? '' : 's'}`}</button>
        </div>
      </> : <>
        <div style={{ fontSize: '12px', color: T.textSecondary, marginBottom: '12px' }}>The item is added to the Equipment Inventory too, so it can be used in future counts and in the BOQ. You can add specs and a datasheet there later.</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <label style={{ gridColumn: '1 / -1' }}><div style={labelStyle}>Item name</div><input autoFocus value={quick.name} onChange={e => setQuick('name', e.target.value)} style={inp} /></label>
          <label><div style={labelStyle}>Category</div>
            <select value={quick.category} onChange={e => setQuick('category', e.target.value)} style={{ ...selectStyle, width: '100%' }}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
          <label><div style={labelStyle}>Unit</div>
            <select value={quick.unit} onChange={e => setQuick('unit', e.target.value)} style={{ ...selectStyle, width: '100%' }}>{UNITS.map(u => <option key={u}>{u}</option>)}</select></label>
          <label><div style={labelStyle}>Unit cost (optional)</div><input type="number" step="any" value={quick.cost} onChange={e => setQuick('cost', e.target.value)} style={inp} /></label>
          <label><div style={labelStyle}>Currency</div>
            <select value={quick.currency} onChange={e => setQuick('currency', e.target.value)} style={{ ...selectStyle, width: '100%' }}>{Object.keys(CURRENCY_SYMBOLS).map(c => <option key={c}>{c}</option>)}</select></label>
          <label><div style={labelStyle}>Counted qty (optional)</div><input type="number" step="any" min="0" value={quick.counted} onChange={e => setQuick('counted', e.target.value)} style={inp} /></label>
        </div>
        {err && <div style={{ color: T.red, fontSize: '12px', marginTop: '8px' }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '14px' }}>
          <button onClick={() => { setErr(''); setPicker(p => ({ ...p, quick: null })) }} disabled={saving} style={ghost}><i className="ti ti-arrow-left" />Back</button>
          <button onClick={quickAdd} disabled={saving} style={btn(T.blue)}><i className="ti ti-check" />{saving ? 'Adding…' : 'Add to inventory & stock take'}</button>
        </div>
      </>}
    </Modal>
  )
}

// ═════════════════════════════════════════════════════════════════════════════
function StockOnHand({ ui, locations, takes }) {
  const { T, cardStyle, selectStyle, btn, th, td, numTd } = ui
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)

  // latest finalised take per location
  const latest = useMemo(() => {
    const m = {}
    for (const t of takes) {
      if (t.status !== 'final') continue
      const cur = m[t.location_id]
      if (!cur || t.count_date > cur.count_date || (t.count_date === cur.count_date && (t.finalised_at || '') > (cur.finalised_at || ''))) m[t.location_id] = t
    }
    return m
  }, [takes])
  const cols = locations.filter(l => latest[l.id])

  useEffect(() => {
    const ids = Object.values(latest).map(t => t.id)
    if (!ids.length) { setRows([]); return }
    supabase.from('stock_take_lines').select('*').in('stock_take_id', ids).then(({ data, error }) => {
      if (error) { setErr(error.message); setRows([]); return }
      const locOf = Object.fromEntries(Object.values(latest).map(t => [t.id, t.location_id]))
      const map = {}
      for (const l of data || []) {
        if (num(l.counted_qty) == null) continue
        const k = itemKey(l)
        if (!map[k]) map[k] = { key: k, item_name: l.item_name, category: l.category, unit: l.unit, unit_cost: num(l.unit_cost), currency: l.currency || 'ZAR', qty: {} }
        const loc = locOf[l.stock_take_id]
        map[k].qty[loc] = (map[k].qty[loc] || 0) + Number(l.counted_qty)
      }
      setRows(sortLines(Object.values(map)))
    })
  }, [latest])

  const q = search.trim().toLowerCase()
  const shown = (rows || []).filter(r => !q || r.item_name.toLowerCase().includes(q) || r.category.toLowerCase().includes(q))
  const total = r => cols.reduce((a, l) => a + (r.qty[l.id] || 0), 0)
  const valueTotals = {}
  const locValue = {}
  for (const r of shown) {
    if (r.unit_cost == null) continue
    addTo(valueTotals, r.currency, total(r) * r.unit_cost)
    for (const l of cols) { locValue[l.id] = locValue[l.id] || {}; addTo(locValue[l.id], r.currency, (r.qty[l.id] || 0) * r.unit_cost) }
  }

  async function exportXlsx() {
    setBusy(true)
    try {
      // A Category | B Item | C Unit | per-location… | Total | Cur | Unit cost | Value
      const L = cols.length
      const colLetter = i => { let s = '', n = i + 1; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26) } return s }
      const totIdx = 3 + L, curIdx = totIdx + 1, costIdx = curIdx + 1, valIdx = costIdx + 1
      const rowsX = []
      let cat = null
      for (const r of shown) {
        if (r.category !== cat) { cat = r.category; rowsX.push({ section: cat }) }
        rowsX.push({
          cells: rn => [r.category, r.item_name, r.unit, ...cols.map(l => r.qty[l.id] ?? null),
            { formula: `SUM(${colLetter(3)}${rn}:${colLetter(3 + L - 1)}${rn})`, result: total(r) },
            r.currency, r.unit_cost,
            { formula: `IF(${colLetter(costIdx)}${rn}="","",${colLetter(totIdx)}${rn}*${colLetter(costIdx)}${rn})`, result: r.unit_cost == null ? '' : total(r) * r.unit_cost }],
        })
      }
      const curs = Object.keys(valueTotals).length ? Object.keys(valueTotals) : ['ZAR']
      await downloadXlsx({
        fileName: `Stock on hand - ${todayIso()}`, sheetName: 'Stock on hand', title: 'STOCK ON HAND', subtitle: `Latest finalised count per location · ${fmtDate(todayIso())}`, landscape: true,
        info: cols.map(l => [l.name, `${latest[l.id].title} (${fmtDate(latest[l.id].count_date)})`]),
        columns: [
          { header: 'Category', width: 16 }, { header: 'Item', width: 40 }, { header: 'Unit', width: 7, align: 'center' },
          ...cols.map(l => ({ header: l.name, width: 13, align: 'right', numFmt: '#,##0.##' })),
          { header: 'Total qty', width: 11, align: 'right', numFmt: '#,##0.##' }, { header: 'Cur.', width: 6, align: 'center' },
          { header: 'Unit cost', width: 13, align: 'right', numFmt: '#,##0.00' }, { header: 'Value', width: 15, align: 'right', numFmt: '#,##0.00' },
        ],
        rows: rowsX,
        totals: (f, l) => curs.map(cur => {
          const arr = Array(valIdx + 1).fill(null)
          arr[1] = `Total value (${cur})`; arr[curIdx] = cur
          arr[valIdx] = { formula: `SUMIF(${colLetter(curIdx)}${f}:${colLetter(curIdx)}${l},"${cur}",${colLetter(valIdx)}${f}:${colLetter(valIdx)}${l})`, result: valueTotals[cur] || 0 }
          return arr
        }),
        notes: ['Quantities are from the latest finalised stock take at each location. Draft counts are not included.'],
      })
    } catch (e) { setErr(`Could not export: ${e.message || e}`) } finally { setBusy(false) }
  }

  if (!cols.length) return (
    <div style={{ ...cardStyle, padding: '28px', textAlign: 'center', color: T.textMuted, fontSize: '12px' }}>
      No finalised stock takes yet. Stock on hand is built from the latest finalised count at each location.
    </div>
  )

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginBottom: '10px' }}>
        <input placeholder="Search items…" value={search} onChange={e => setSearch(e.target.value)} style={{ ...selectStyle, cursor: 'text', width: '220px' }} />
        <span style={{ fontSize: '12px', color: T.textSecondary }}>Total value: <b style={{ color: T.textPrimary }}>{moneyMap(valueTotals)}</b></span>
        <div style={{ flex: 1 }} />
        <button onClick={exportXlsx} disabled={busy || !shown.length} style={btn(T.green)}><i className="ti ti-file-spreadsheet" />{busy ? 'Exporting…' : 'Download Excel'}</button>
      </div>
      {err && <div style={{ color: T.red, fontSize: '12px', marginBottom: '8px' }}>{err}</div>}
      <div style={{ ...cardStyle, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>
            <th style={th}>Item</th><th style={th}>Unit</th>
            {cols.map(l => <th key={l.id} style={{ ...th, textAlign: 'right' }} title={`${latest[l.id].title}`}>{l.name}<div style={{ fontWeight: 500, textTransform: 'none', letterSpacing: 0 }}>{fmtDate(latest[l.id].count_date)}</div></th>)}
            <th style={{ ...th, textAlign: 'right' }}>Total</th><th style={{ ...th, textAlign: 'right' }}>Unit cost</th><th style={{ ...th, textAlign: 'right' }}>Value</th>
          </tr></thead>
          <tbody>
            {rows == null && <tr><td colSpan={cols.length + 5} style={{ ...td, textAlign: 'center', color: T.textMuted }}>Loading…</td></tr>}
            {rows && shown.length === 0 && <tr><td colSpan={cols.length + 5} style={{ ...td, textAlign: 'center', color: T.textMuted, padding: '22px' }}>No items.</td></tr>}
            {(() => {
              let lc = null
              return shown.flatMap(r => {
                const out = []
                if (r.category !== lc) { lc = r.category; out.push(<tr key={`c-${lc}`}><td colSpan={cols.length + 5} style={{ ...td, background: T.bgMuted, fontWeight: 800, fontSize: '11px', color: T.textSecondary, borderLeft: `3px solid ${T.green}` }}>{lc}</td></tr>) }
                const tq = total(r)
                out.push(
                  <tr key={r.key}>
                    <td style={{ ...td, fontWeight: 600 }}>{r.item_name}</td><td style={td}>{r.unit}</td>
                    {cols.map(l => <td key={l.id} style={{ ...numTd, color: r.qty[l.id] ? T.textPrimary : T.textMuted }}>{r.qty[l.id] != null ? fmtQty(r.qty[l.id]) : '—'}</td>)}
                    <td style={{ ...numTd, fontWeight: 800 }}>{fmtQty(tq)}</td>
                    <td style={numTd}>{r.unit_cost == null ? '—' : money(r.unit_cost, r.currency)}</td>
                    <td style={numTd}>{r.unit_cost == null ? '—' : money(tq * r.unit_cost, r.currency)}</td>
                  </tr>
                )
                return out
              })
            })()}
            {rows && shown.length > 0 && (
              <tr>
                <td colSpan={2} style={{ ...td, fontWeight: 800, background: T.bgRow }}>Value per location</td>
                {cols.map(l => <td key={l.id} style={{ ...numTd, fontWeight: 700, background: T.bgRow }}>{moneyMap(locValue[l.id] || {})}</td>)}
                <td style={{ ...td, background: T.bgRow }} colSpan={2} />
                <td style={{ ...numTd, fontWeight: 800, background: T.bgRow }}>{moneyMap(valueTotals)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: '11px', color: T.textMuted, marginTop: '8px' }}>From the latest finalised stock take at each location; draft counts are not included. Locations without a finalised count are not shown.</div>
    </div>
  )
}

// ═════════════════════════════════════════════════════════════════════════════
function LocationsManager({ ui, locations, takes, reload }) {
  const { T, cardStyle, btn, ghost, inp, th, td, selectStyle } = ui
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [err, setErr] = useState('')
  const [edit, setEdit] = useState(null)
  const counts = useMemo(() => {
    const m = {}; takes.forEach(t => { m[t.location_id] = (m[t.location_id] || 0) + 1 }); return m
  }, [takes])

  async function add() {
    if (!name.trim()) return
    setErr('')
    const { error } = await supabase.from('stock_locations').insert([{ name: name.trim(), description: desc.trim() || null }])
    if (error) setErr(/duplicate/i.test(error.message) ? 'A location with that name already exists.' : error.message)
    else { setName(''); setDesc(''); reload() }
  }
  async function save() {
    if (!edit.name.trim()) return
    const { error } = await supabase.from('stock_locations').update({ name: edit.name.trim(), description: edit.description?.trim() || null }).eq('id', edit.id)
    if (error) setErr(error.message); else { setEdit(null); reload() }
  }
  async function toggle(l) {
    const { error } = await supabase.from('stock_locations').update({ active: !l.active }).eq('id', l.id)
    if (error) setErr(error.message); else reload()
  }
  async function remove(l) {
    if (counts[l.id]) { setErr(`“${l.name}” has stock takes, so it can’t be deleted. Deactivate it instead.`); return }
    if (!window.confirm(`Delete location “${l.name}”?`)) return
    const { error } = await supabase.from('stock_locations').delete().eq('id', l.id)
    if (error) setErr(error.message); else reload()
  }

  return (
    <div>
      <div style={{ ...cardStyle, padding: '14px 16px', marginBottom: '12px', display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
        <input placeholder="New location, e.g. Bakkie 2 or Site store – Polokwane" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} style={{ ...inp, width: '300px' }} />
        <input placeholder="Description (optional)" value={desc} onChange={e => setDesc(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} style={{ ...inp, width: '260px' }} />
        <button onClick={add} disabled={!name.trim()} style={btn(T.blue)}><i className="ti ti-plus" />Add location</button>
      </div>
      {err && <div style={{ color: T.red, fontSize: '12px', marginBottom: '8px', fontWeight: 600 }}>{err}</div>}
      <div style={{ ...cardStyle, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Location</th><th style={th}>Description</th><th style={{ ...th, textAlign: 'right' }}>Stock takes</th><th style={th}>Status</th><th style={th} /></tr></thead>
          <tbody>
            {locations.length === 0 && <tr><td colSpan={5} style={{ ...td, textAlign: 'center', color: T.textMuted, padding: '22px' }}>No locations yet.</td></tr>}
            {locations.map(l => edit?.id === l.id ? (
              <tr key={l.id}>
                <td style={td}><input autoFocus value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} style={inp} /></td>
                <td style={td}><input value={edit.description || ''} onChange={e => setEdit({ ...edit, description: e.target.value })} style={inp} /></td>
                <td style={td} /><td style={td} />
                <td style={{ ...td, whiteSpace: 'nowrap', textAlign: 'right' }}>
                  <button onClick={() => setEdit(null)} style={ghost}>Cancel</button>{' '}
                  <button onClick={save} style={btn(T.blue)}>Save</button>
                </td>
              </tr>
            ) : (
              <tr key={l.id} style={{ opacity: l.active ? 1 : 0.55 }}>
                <td style={{ ...td, fontWeight: 700 }}>{l.name}</td>
                <td style={{ ...td, color: T.textSecondary }}>{l.description || '—'}</td>
                <td style={{ ...td, textAlign: 'right' }}>{counts[l.id] || 0}</td>
                <td style={td}><span style={{ fontSize: '11px', fontWeight: 700, color: l.active ? T.green : T.textMuted }}>{l.active ? 'Active' : 'Inactive'}</span></td>
                <td style={{ ...td, whiteSpace: 'nowrap', textAlign: 'right' }}>
                  <button onClick={() => setEdit({ id: l.id, name: l.name, description: l.description })} style={{ ...selectStyle, padding: '4px 8px' }} title="Rename"><i className="ti ti-pencil" /></button>{' '}
                  <button onClick={() => toggle(l)} style={{ ...selectStyle, padding: '4px 8px' }} title={l.active ? 'Deactivate (hidden when starting a new stock take)' : 'Activate'}><i className={`ti ${l.active ? 'ti-eye-off' : 'ti-eye'}`} /></button>{' '}
                  <button onClick={() => remove(l)} style={{ ...selectStyle, padding: '4px 8px', color: T.red }} title="Delete"><i className="ti ti-trash" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
