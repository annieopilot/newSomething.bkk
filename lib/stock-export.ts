/**
 * ดาวน์โหลดตารางเป็นไฟล์ Excel (.xlsx) หรือ CSV — สร้างในเบราว์เซอร์จากข้อมูลที่หน้าเว็บโหลดมาแล้ว
 *   buildStockTable  ยอดสต็อกของวันหนึ่ง (หน้าแรก, /history ของเหลือแต่ละวัน)
 *   buildUsageTable  ใช้ของไปเท่าไหร่ในช่วงที่เลือก (/history)
 * ไลบรารี xlsx โหลดเฉพาะตอนกดปุ่ม Excel
 */
import type { StockComparison } from '@/types/stock-history';

export type ExportKind = 'xlsx' | 'csv';
type Cell = string | number;

/** ตารางพร้อมส่งออก: แถวทั้งหมด (รวมหัว/หมายเหตุ/แถวรวม) + ชื่อไฟล์ (ไม่มีนามสกุล) */
export interface ExportTable {
  filename: string;
  sheetName: string;
  rows: Cell[][];
  /** ความกว้างคอลัมน์ใน Excel (จำนวนตัวอักษร) */
  widths: number[];
}

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

// ---------- ยอดสต็อกของวันหนึ่ง ----------

export interface StockExportRow {
  category: string | null;
  name: string;
  sku: string | null;
  quantity: number;
  unit: string;
  costPerUnit: number;
  stockValue: number;
  reorderPoint: number;
  status: 'ok' | 'low' | 'out';
}

export interface StockExportOptions {
  /** "YYYY-MM-DD" ตามเวลาไทย */
  date: string;
  /** คำอธิบายใต้หัวตาราง เช่น "ยอดล่าสุด" หรือ "ยอด ณ สิ้นวัน" */
  label: string;
  /** true = ยอดที่คำนวณย้อนหลัง มูลค่าคิดจากราคาทุนปัจจุบัน */
  isBackfill?: boolean;
}

const STATUS_TH: Record<StockExportRow['status'], string> = { ok: 'ปกติ', low: 'ใกล้หมด', out: 'หมด' };

/** แถวข้อมูล (เรียงมูลค่ามาก → น้อย) + แถวรวม — มูลค่ารวมคิดเฉพาะยอดที่ไม่ติดลบ ให้ตรงกับการ์ด "มูลค่าคลังประเมิน" */
export function buildStockTable(rows: StockExportRow[], opts: StockExportOptions): ExportTable {
  const sorted = [...rows].sort((a, b) => b.stockValue - a.stockValue || a.name.localeCompare(b.name, 'th'));
  const total = round(sorted.reduce((s, r) => s + Math.max(0, r.stockValue), 0), 2);
  const notes: Cell[][] = [[`สต็อกวันที่ ${opts.date} · ${opts.label}`]];
  if (opts.isBackfill) notes.push(['หมายเหตุ: ยอดวันนี้คำนวณย้อนหลังจากประวัติ มูลค่าคิดจากราคาทุนปัจจุบัน']);
  return {
    filename: `สต็อก_${opts.date}`,
    sheetName: opts.date,
    widths: [14, 32, 12, 10, 8, 10, 12, 10, 10],
    rows: [
      ...notes,
      [],
      ['หมวด', 'ชื่อ', 'SKU', 'คงเหลือ', 'หน่วย', 'ทุน/หน่วย', 'มูลค่าทุน', 'จุดสั่งซื้อ', 'สถานะ'],
      ...sorted.map((r) => [
        r.category ?? '',
        r.name,
        r.sku ?? '',
        round(r.quantity, 3),
        r.unit,
        round(r.costPerUnit, 4),
        round(r.stockValue, 2),
        round(r.reorderPoint, 3),
        STATUS_TH[r.status] ?? r.status,
      ]),
      [],
      ['', 'รวมมูลค่าทุน', '', '', '', '', total, '', `${sorted.length} รายการ`],
    ],
  };
}

// ---------- ใช้ของไปเท่าไหร่ในช่วง ----------

/**
 * ทุกสินค้าในช่วง เรียงมูลค่าที่ใช้ไปมาก → น้อย
 * firstDay = วันแรกของช่วง (วันถัดจากยอดเริ่ม data.from) ใช้แสดงผลและตั้งชื่อไฟล์
 */
export function buildUsageTable(data: StockComparison, firstDay: string): ExportTable {
  const sorted = [...data.items].sort((a, b) => b.usedValue - a.usedValue || a.name.localeCompare(b.name, 'th'));
  const range = firstDay === data.to ? firstDay : `${firstDay} ถึง ${data.to}`;
  const qty = (n: number | null) => (n == null ? '' : round(n, 3));
  return {
    filename: firstDay === data.to ? `ใช้ของ_${firstDay}` : `ใช้ของ_${firstDay}_ถึง_${data.to}`,
    sheetName: 'ใช้ของ',
    widths: [14, 32, 8, 10, 10, 12, 12, 10, 10, 10, 12],
    rows: [
      [`ใช้ของไปเท่าไหร่ ${range}`],
      [`ยอดเริ่ม = สิ้นวัน ${data.from} · ยอดท้าย = สิ้นวัน ${data.to}`],
      ['ใช้ไป = ยอดเริ่ม + รับเข้า − ยอดท้าย (รวมที่ขาย ใช้ ทิ้ง และส่วนต่างตอนนับ) · ติดลบ = ยอดเพิ่มเกินที่รับเข้า'],
      [],
      [
        'หมวด', 'ชื่อ', 'หน่วย', 'ยอดเริ่ม', 'รับเข้า', 'บันทึกใช้/ขาย/เสีย',
        'ปรับจากการนับ', 'ยอดท้าย', 'ใช้ไป', 'ทุน/หน่วย', 'มูลค่าที่ใช้ไป',
      ],
      ...sorted.map((i) => [
        i.category ?? '',
        i.name,
        i.unit,
        qty(i.fromQty),
        qty(i.receivedQty),
        qty(i.recordedUsageQty),
        qty(i.countAdjustQty),
        qty(i.toQty),
        qty(i.usedQty),
        round(i.costPerUnit, 4),
        round(i.usedValue, 2),
      ]),
      [],
      ['', 'รวมมูลค่าที่ใช้ไป', '', '', '', '', '', '', '', '', data.usedValue],
      ['', 'ซื้อของเข้า', '', '', '', '', '', '', '', '', data.receivedValue],
      ...(data.surplusValue > 0
        ? [['', 'ยอดเพิ่มเกินที่รับเข้า (เช่น นับได้มากกว่าในระบบ)', '', '', '', '', '', '', '', '', data.surplusValue]]
        : []),
      ['', `มูลค่าสต็อกสิ้นวัน ${data.from}`, '', '', '', '', '', '', '', '', data.fromTotal],
      ['', `มูลค่าสต็อกสิ้นวัน ${data.to}`, '', '', '', '', '', '', '', '', data.toTotal],
    ],
  };
}

// ---------- ดาวน์โหลด ----------

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const csvCell = (v: Cell) => {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function downloadTable(table: ExportTable, kind: ExportKind) {
  if (kind === 'csv') {
    const text = table.rows.map((line) => line.map(csvCell).join(',')).join('\r\n');
    // BOM ให้ Excel อ่านภาษาไทยเป็น UTF-8
    saveBlob(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }), `${table.filename}.csv`);
    return;
  }
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet(table.rows);
  ws['!cols'] = table.widths.map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, table.sheetName);
  const data: ArrayBuffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true });
  saveBlob(
    new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `${table.filename}.xlsx`
  );
}
