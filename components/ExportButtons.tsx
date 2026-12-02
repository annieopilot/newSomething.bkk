'use client';

import React, { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { downloadTable, ExportKind, ExportTable } from '@/lib/stock-export';

interface Props {
  /** สร้างตารางตอนกดปุ่ม — คืน null = ยังไม่มีข้อมูล */
  getTable: () => ExportTable | null;
  disabled?: boolean;
  className?: string;
}

/** ปุ่มโหลดตารางที่แสดงอยู่เป็น Excel / CSV */
export function ExportButtons({ getTable, disabled, className = '' }: Props) {
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const off = disabled || busy !== null;

  const run = async (kind: ExportKind) => {
    const table = getTable();
    if (!table) return;
    setBusy(kind);
    try {
      await downloadTable(table, kind);
    } catch (error) {
      console.error('Export failed:', error);
      alert('สร้างไฟล์ไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setBusy(null);
    }
  };

  const btn =
    'h-8 px-3 rounded-lg border border-slate-300 bg-card text-xs font-semibold text-slate-700 flex items-center gap-1.5 hover:bg-slate-50 disabled:opacity-40 touch-press';
  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      {(['xlsx', 'csv'] as const).map((kind) => (
        <button
          key={kind}
          onClick={() => run(kind)}
          disabled={off}
          className={btn}
          aria-label={kind === 'xlsx' ? 'ดาวน์โหลดไฟล์ Excel' : 'ดาวน์โหลดไฟล์ CSV'}
        >
          {busy === kind ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
          {kind === 'xlsx' ? 'Excel' : 'CSV'}
        </button>
      ))}
    </div>
  );
}
