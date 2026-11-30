'use client';

import React, { useState, useEffect } from 'react';
import { X, Scale, Save, AlertCircle, MapPin, Plus, Trash2, BellOff } from 'lucide-react';
import { CountLocationInput, Ingredient, IngredientInput, InventoryLookups, EMPTY_LOOKUPS } from '@/types/ingredient';

type StockMode = 'add' | 'subtract' | 'set';

const STOCK_MODES: { value: StockMode; label: string; sign: string; activeClass: string }[] = [
  { value: 'add', label: 'รับเข้า', sign: '+', activeClass: 'bg-success-strong text-white' },
  { value: 'subtract', label: 'จ่ายออก', sign: '−', activeClass: 'bg-danger-strong text-white' },
  { value: 'set', label: 'แก้ไขยอด', sign: '', activeClass: 'bg-primary text-white' },
];

interface IngredientModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: IngredientInput) => Promise<boolean>;
  initialData?: Ingredient | null;
  loading: boolean;
  lookups?: InventoryLookups; // หมวด / หน่วย / ผู้ขาย จากฐานข้อมูล
}

const DEFAULT_UNIT = 'ชิ้น';

const emptyForm = (): IngredientInput => ({
  name: '',
  category: '',
  unit: DEFAULT_UNIT,
  currentStock: 0,
  tareWeight: 0,
  minStockLevel: 0,
  costPerUnit: 0,
  sellingPrice: null,
  barcode: '',
  supplier: '',
  notes: '',
});

export function IngredientModal({
  isOpen,
  onClose,
  onSubmit,
  initialData,
  loading,
  lookups = EMPTY_LOOKUPS,
}: IngredientModalProps) {
  const isEditMode = Boolean(initialData);

  const [formData, setFormData] = useState<IngredientInput>(emptyForm);

  const [errorMessage, setErrorMessage] = useState<string>('');
  const [stockMode, setStockMode] = useState<StockMode>('set');
  const [stockAmount, setStockAmount] = useState<number>(0);

  // จุดนับ — ส่งไปบันทึกเฉพาะเมื่อมีการแก้ (กันพังถ้ายังไม่ได้สร้างตาราง item_count_locations)
  const [locations, setLocations] = useState<CountLocationInput[]>([]);
  const [locationsDirty, setLocationsDirty] = useState<boolean>(false);
  // แจ้งเตือนใน LINE — ส่งไปบันทึกเฉพาะเมื่อเปลี่ยน (กันพังถ้ายังไม่ได้รัน supabase/one-off/2026-11-14_item_alert_toggle.sql)
  const initialAlertEnabled = initialData?.alertEnabled ?? true;
  const [alertEnabled, setAlertEnabled] = useState<boolean>(true);
  const updateLocations = (next: CountLocationInput[]) => {
    setLocations(next);
    setLocationsDirty(true);
  };

  const baseStock = initialData?.currentStock ?? 0;
  const activeMode = STOCK_MODES.find((mode) => mode.value === stockMode) ?? STOCK_MODES[2];
  const resultingStock =
    stockMode === 'add'
      ? baseStock + stockAmount
      : stockMode === 'subtract'
        ? Math.max(0, baseStock - stockAmount)
        : formData.currentStock;

  useEffect(() => {
    if (initialData) {
      setFormData({
        name: initialData.name,
        category: initialData.category || '',
        unit: initialData.unit || DEFAULT_UNIT,
        currentStock: initialData.currentStock,
        tareWeight: initialData.tareWeight || 0,
        minStockLevel: initialData.minStockLevel || 0,
        costPerUnit: initialData.costPerUnit || 0,
        sellingPrice: initialData.sellingPrice ?? null,
        barcode: initialData.barcode || '',
        supplier: initialData.supplier || '',
        notes: initialData.notes || '',
      });
    } else {
      setFormData(emptyForm());
    }
    setErrorMessage('');
    setStockMode('set');
    setStockAmount(0);
    setLocations(
      (initialData?.countLocations ?? []).map((loc) => ({
        id: loc.id,
        name: loc.name,
        tareWeight: loc.tareWeight,
      }))
    );
    setLocationsDirty(false);
    setAlertEnabled(initialData?.alertEnabled ?? true);
  }, [initialData, isOpen]);

  const hasLocations = locations.length > 0;

  // หน่วยของรายการเดิมอาจไม่อยู่ในรายการตัวเลือก (เช่นโหลดตัวเลือกไม่สำเร็จ) ให้ยังเลือกค้างไว้ได้
  const unitOptions = lookups.units.includes(formData.unit) ? lookups.units : [formData.unit, ...lookups.units];

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setErrorMessage('กรุณาระบุชื่อวัตถุดิบ');
      return;
    }
    if (!formData.unit) {
      setErrorMessage('กรุณาเลือกหน่วยนับ');
      return;
    }

    const locationNames = locations.map((loc) => loc.name.trim());
    if (locationNames.some((name) => name === '')) {
      setErrorMessage('กรุณาตั้งชื่อจุดนับให้ครบ (หรือลบจุดที่ไม่ใช้)');
      return;
    }
    if (new Set(locationNames).size !== locationNames.length) {
      setErrorMessage('ชื่อจุดนับซ้ำกัน');
      return;
    }

    if (stockMode !== 'set' && stockAmount <= 0) {
      setErrorMessage(`กรุณาระบุจำนวนที่${activeMode.label}`);
      return;
    }

    setErrorMessage('');
    // รับเข้า/จ่ายออก → บันทึกเป็นประวัติสต็อกตามประเภท, แก้ไขยอด → ตั้งยอดใหม่ (ระบบบันทึกเป็นการนับสต็อก)
    const countLocations = locationsDirty ? locations : undefined;
    const alertChange = alertEnabled !== initialAlertEnabled ? alertEnabled : undefined;
    const success = await onSubmit(
      isEditMode && stockMode !== 'set'
        ? {
            ...formData,
            currentStock: baseStock,
            stockMovement: { type: stockMode === 'add' ? 'purchase' : 'usage', quantity: stockAmount },
            countLocations,
            alertEnabled: alertChange,
          }
        : { ...formData, currentStock: resultingStock, countLocations, alertEnabled: alertChange }
    );
    if (success) {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 overscroll-contain">
      <div 
        className="relative w-full max-w-2xl bg-card rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[92dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between bg-page shrink-0">
          <div className="flex items-center space-x-2.5 sm:space-x-3">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-primary flex items-center justify-center text-white shrink-0">
              <Scale className="w-5 h-5 text-latte" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-ink">
                {isEditMode ? 'แก้ไขข้อมูลวัตถุดิบ' : 'เพิ่มวัตถุดิบใหม่เข้าคลัง'}
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500">
                {isEditMode ? `กำลังแก้ไข: ${initialData?.name}` : 'กำหนดข้อมูลวัตถุดิบและค่าน้ำหนักภาชนะเปล่า (Tare Weight)'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 touch-press transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="p-4 sm:p-6 space-y-4 overflow-y-auto overscroll-contain flex-1">
            
            {errorMessage && (
              <div className="p-3.5 rounded-lg bg-danger/10 border border-danger/20 text-danger text-sm flex items-center space-x-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Field: Name */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ชื่อวัตถุดิบ <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="เช่น เมล็ดกาแฟปางขอน Washed, ไซรัปวานิลลา Monin, แก้ว 16oz"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full h-12 px-3.5 rounded-lg border border-slate-300 bg-card text-sm text-ink placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent transition-all"
              />
            </div>

            {/* CURRENT STOCK (Highlighted — ช่องที่แก้บ่อยที่สุดตอนนับสต็อกรายวัน) */}
            <div className="p-4 rounded-xl bg-accent/5 border border-accent/25 space-y-3">
              <label className="block text-sm font-bold text-accent">
                สต็อกสุทธิคงเหลือ (Current Stock)
              </label>

              {isEditMode && (
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-card border border-slate-200">
                  {STOCK_MODES.map((mode) => (
                    <button
                      key={mode.value}
                      type="button"
                      onClick={() => {
                        setStockMode(mode.value);
                        setStockAmount(0);
                        setFormData({ ...formData, currentStock: baseStock });
                      }}
                      className={`h-11 rounded-md text-sm font-semibold touch-press transition-colors ${
                        stockMode === mode.value ? mode.activeClass : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="relative">
                <input
                  key={stockMode}
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min="0"
                  required={stockMode === 'set'}
                  autoFocus={isEditMode && window.matchMedia('(pointer: fine)').matches}
                  enterKeyHint="done"
                  onFocus={(e) => e.target.select()}
                  placeholder={stockMode === 'set' ? '0' : `จำนวนที่${activeMode.label}`}
                  value={stockMode === 'set' ? formData.currentStock || '' : stockAmount || ''}
                  onChange={(e) => {
                    const value = parseFloat(e.target.value) || 0;
                    if (stockMode === 'set') setFormData({ ...formData, currentStock: value });
                    else setStockAmount(value);
                  }}
                  className="w-full h-16 pl-4 pr-16 rounded-lg border-2 border-accent/40 bg-card text-2xl font-bold text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent transition-all"
                />
                <span className="absolute inset-y-0 right-0 pr-4 flex items-center text-sm text-slate-500 font-semibold">
                  {formData.unit}
                </span>
              </div>

              {isEditMode && stockMode !== 'set' && (
                <p className="text-sm text-slate-600">
                  ยอดเดิม <span className="font-semibold">{baseStock}</span> {activeMode.sign} {stockAmount} ={' '}
                  <span className="font-bold text-ink">{resultingStock} {formData.unit}</span>
                  {stockMode === 'subtract' && stockAmount > baseStock && (
                    <span className="block text-xs text-danger mt-0.5">จ่ายออกมากกว่ายอดที่มี ระบบจะตั้งยอดเป็น 0</span>
                  )}
                </p>
              )}

              {isEditMode && initialData && initialData.countLocations.length > 0 && (
                <div className="text-xs text-slate-500 space-y-1">
                  {initialData.countLocations.some((loc) => loc.lastCount !== null) && (
                    <ul className="rounded-lg bg-slate-50 px-3 py-2 space-y-0.5">
                      <li className="font-semibold text-slate-600">ยอดรายจุด (ตอนนับล่าสุด)</li>
                      {initialData.countLocations.map((loc) => (
                        <li key={loc.id} className="flex justify-between gap-2">
                          <span className="truncate">{loc.name}</span>
                          <span className="shrink-0 text-slate-600">
                            {loc.lastCount === null ? (
                              'ยังไม่เคยนับ'
                            ) : (
                              <>
                                <span className="font-semibold">
                                  {loc.lastCount} {initialData.unit}
                                </span>
                                {loc.lastCountedAt &&
                                  ` · ${new Date(loc.lastCountedAt).toLocaleString('th-TH', {
                                    timeZone: 'Asia/Bangkok',
                                    day: 'numeric',
                                    month: 'short',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}`}
                              </>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p>
                    รายการนี้นับแยกจุด — รับเข้า/ใช้ออกไม่ได้ปรับยอดรายจุด ยอดรายจุดจะอัปเดตเมื่อนับที่หน้านับสต็อก
                  </p>
                </div>
              )}
            </div>

            {/* Grid 2 Cols: Category & Unit */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              
              {/* Category */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  หมวดหมู่วัตถุดิบ
                </label>
                <input
                  type="text"
                  list="ingredient-category-options"
                  placeholder="เลือกหรือพิมพ์หมวดใหม่"
                  value={formData.category || ''}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  className="w-full h-12 px-3 rounded-lg border border-slate-300 bg-card text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent transition-all"
                />
                <datalist id="ingredient-category-options">
                  {lookups.categories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>

              {/* Unit */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  หน่วยนับ (Unit) <span className="text-danger">*</span>
                </label>
                <select
                  value={formData.unit}
                  onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                  className="w-full h-12 px-3 rounded-lg border border-slate-300 bg-card text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent transition-all"
                >
                  {unitOptions.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </div>

            </div>

            {/* Grid 2 Cols: Min Stock Level & Tare Weight */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

              {/* Min Stock Level */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  จุดสั่งซื้อ (เหลือเท่านี้ = ใกล้หมด)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={formData.minStockLevel || ''}
                    onChange={(e) => setFormData({ ...formData, minStockLevel: parseFloat(e.target.value) || 0 })}
                    className="w-full h-12 pl-4 pr-14 rounded-lg border border-slate-300 bg-card text-base font-bold text-warning focus:outline-none focus:ring-2 focus:ring-warning focus:border-transparent transition-all"
                  />
                  <span className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-xs text-slate-500 font-semibold">
                    {formData.unit}
                  </span>
                </div>
                <label className="mt-2 flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={!alertEnabled}
                    onChange={(e) => setAlertEnabled(!e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer"
                  />
                  <span className="text-xs text-slate-700">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <BellOff className="w-3.5 h-3.5 text-slate-500" />
                      ถ้าสินค้านี้หมด ไม่ต้องเตือน
                    </span>
                    <span className="block text-[11px] text-slate-500">ไม่แจ้งใน LINE และไม่ขึ้นในคำสั่ง /สต็อก</span>
                  </span>
                </label>
              </div>

              {/* Tare Weight */}
              <div>
                <label className="flex items-center space-x-1 text-xs font-semibold text-slate-700 mb-1.5">
                  <Scale className="w-3.5 h-3.5 text-tare" />
                  <span>น้ำหนักภาชนะเปล่า (Tare Weight)</span>
                </label>
                {hasLocations ? (
                  <p className="h-12 flex items-center text-xs text-slate-500">ใช้น้ำหนักภาชนะของแต่ละจุดนับด้านล่างแทน</p>
                ) : (
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    placeholder="0.0"
                    value={formData.tareWeight || ''}
                    onChange={(e) => setFormData({ ...formData, tareWeight: parseFloat(e.target.value) || 0 })}
                    className="w-full h-12 pl-4 pr-12 rounded-lg border border-slate-300 bg-card text-sm text-tare focus:outline-none focus:ring-2 focus:ring-tare focus:border-transparent transition-all"
                  />
                  <span className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-xs text-slate-500">
                    กรัม (g)
                  </span>
                </div>
                )}
              </div>

            </div>

            {/* Count Locations — ของที่วางไว้หลายที่ นับแยกแต่ละจุด หักภาชนะของจุดนั้น แล้วรวมเป็นยอดเดียว */}
            <div className="p-4 rounded-xl border border-slate-200 space-y-3">
              <div>
                <label className="flex items-center space-x-1 text-xs font-semibold text-slate-700">
                  <MapPin className="w-3.5 h-3.5 text-accent" />
                  <span>จุดนับ (ถ้าวางของไว้หลายที่)</span>
                </label>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  เช่น กระปุกหน้าบาร์ + ถุงใหญ่หลังร้าน — ตอนนับกรอกแยกแต่ละจุด ระบบหักภาชนะของจุดนั้นแล้วบวกรวมเป็นยอดสต็อก (จุดที่ไม่กรอก = 0)
                </p>
              </div>

              {locations.map((loc, index) => (
                <div key={loc.id ?? `new-${index}`} className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder={index === 0 ? 'เช่น หน้าบาร์' : 'เช่น หลังร้าน'}
                    value={loc.name}
                    onChange={(e) =>
                      updateLocations(locations.map((l, i) => (i === index ? { ...l, name: e.target.value } : l)))
                    }
                    aria-label={`ชื่อจุดนับที่ ${index + 1}`}
                    className="flex-1 min-w-0 h-11 px-3 rounded-lg border border-slate-300 bg-card text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent"
                  />
                  <div className="relative w-28 shrink-0">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      min="0"
                      placeholder="ภาชนะ"
                      value={loc.tareWeight || ''}
                      onChange={(e) =>
                        updateLocations(
                          locations.map((l, i) => (i === index ? { ...l, tareWeight: parseFloat(e.target.value) || 0 } : l))
                        )
                      }
                      aria-label={`น้ำหนักภาชนะของจุดนับที่ ${index + 1} (กรัม)`}
                      className="w-full h-11 pl-3 pr-7 rounded-lg border border-slate-300 bg-card text-sm text-tare focus:outline-none focus:ring-2 focus:ring-tare focus:border-transparent"
                    />
                    <span className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-xs text-slate-500 pointer-events-none">
                      g
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateLocations(locations.filter((_, i) => i !== index))}
                    className="w-10 h-10 shrink-0 rounded-lg flex items-center justify-center text-slate-400 hover:text-danger hover:bg-danger/10 touch-press"
                    aria-label={`ลบจุดนับ ${loc.name || index + 1}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}

              <button
                type="button"
                onClick={() =>
                  updateLocations(
                    locations.length === 0
                      ? [{ name: '', tareWeight: formData.tareWeight || 0 }, { name: '', tareWeight: 0 }]
                      : [...locations, { name: '', tareWeight: 0 }]
                  )
                }
                className="h-10 px-3 rounded-lg border border-dashed border-slate-300 text-xs font-semibold text-slate-600 flex items-center gap-1.5 hover:bg-slate-50 touch-press"
              >
                <Plus className="w-4 h-4" />
                {locations.length === 0 ? 'แยกนับหลายจุด' : 'เพิ่มจุดนับ'}
              </button>
            </div>

            {/* Cost, Selling price, Supplier & Barcode */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  ต้นทุนต่อหน่วย (บาท / {formData.unit})
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="any" // ฐานข้อมูลเก็บ 4 ตำแหน่ง เช่น โกโก้ 0.675 บาท/กรัม
                    min="0"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={formData.costPerUnit || ''}
                    onChange={(e) => setFormData({ ...formData, costPerUnit: parseFloat(e.target.value) || 0 })}
                    className="w-full h-12 pl-4 pr-12 rounded-lg border border-slate-300 bg-card text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent"
                  />
                  <span className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-xs text-slate-500">
                    บาท
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  ราคาขาย (บาท / {formData.unit})
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    inputMode="decimal"
                    placeholder="ยังไม่ตั้ง"
                    value={formData.sellingPrice ?? ''}
                    onChange={(e) =>
                      setFormData({ ...formData, sellingPrice: e.target.value === '' ? null : parseFloat(e.target.value) })
                    }
                    className="w-full h-12 pl-4 pr-12 rounded-lg border border-slate-300 bg-card text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent"
                  />
                  <span className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-xs text-slate-500">
                    บาท
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  ผู้จัดจำหน่าย / ซัพพลายเออร์
                </label>
                <input
                  type="text"
                  list="ingredient-supplier-options"
                  placeholder="เลือกหรือพิมพ์ชื่อผู้ขายใหม่"
                  value={formData.supplier || ''}
                  onChange={(e) => setFormData({ ...formData, supplier: e.target.value })}
                  className="w-full h-12 px-3.5 rounded-lg border border-slate-300 bg-card text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent"
                />
                <datalist id="ingredient-supplier-options">
                  {lookups.suppliers.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>
            </div>

            {/* Barcode / SKU */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                บาร์โค้ดสินค้า (ถ้ามี)
              </label>
              <input
                type="text"
                placeholder="เช่น 885000100001 สำหรับสแกนบาร์โค้ดหน้าร้าน POS"
                value={formData.barcode || ''}
                onChange={(e) => setFormData({ ...formData, barcode: e.target.value })}
                className="w-full h-12 px-3.5 rounded-lg border border-slate-300 bg-card text-sm font-mono text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent"
              />
            </div>

            {/* Notes */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                หมายเหตุเพิ่มเติม / ขนาดบรรจุภัณฑ์
              </label>
              <textarea
                rows={2}
                placeholder="เช่น ถุง 1kg พร้อมวาล์ว, ขวดแก้วหัวปั๊ม, เก็บในตู้เย็น 4°C"
                value={formData.notes || ''}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                className="w-full p-3 rounded-lg border border-slate-300 bg-card text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent"
              />
            </div>

          </div>

          {/* Modal Footer */}
          <div className="px-4 sm:px-6 py-3 sm:py-4 border-t border-slate-200 bg-page flex items-center justify-end space-x-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="flex-1 sm:flex-none h-11 sm:h-12 px-5 rounded-xl border border-slate-300 bg-card text-slate-700 font-semibold text-sm hover:bg-slate-50 touch-press transition-colors disabled:opacity-50"
            >
              ยกเลิก
            </button>

            <button
              type="submit"
              disabled={loading}
              className="flex-2 sm:flex-none h-11 sm:h-12 px-6 rounded-xl bg-primary hover:bg-primary-hover active:bg-primary-active text-white font-semibold text-sm flex items-center justify-center space-x-2 shadow-xs touch-press transition-colors disabled:opacity-50"
            >
              <Save className="w-4 h-4 text-latte" />
              <span>{loading ? 'กำลังบันทึก...' : isEditMode ? 'บันทึกการแก้ไข' : 'เพิ่มวัตถุดิบเข้าคลัง'}</span>
            </button>
          </div>
        </form>

      </div>
    </div>
  );
}
