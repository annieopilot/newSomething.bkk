'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef, useSyncExternalStore, useTransition } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { Header } from '@/components/dashboard/Header';
import { SummaryCards } from '@/components/dashboard/SummaryCards';
import { IngredientTable } from '@/components/dashboard/IngredientTable';
import { IngredientModal } from '@/components/dashboard/IngredientModal';
import { DeleteConfirmDialog } from '@/components/dashboard/DeleteConfirmDialog';
import { TareScaleModal } from '@/components/dashboard/TareScaleModal';
import { SupabaseConfigModal } from '@/components/dashboard/SupabaseConfigModal';
import { useAuthSession } from '@/components/auth/useAuthSession';
import { Ingredient, IngredientInput, InventoryLookups, EMPTY_LOOKUPS } from '@/types/ingredient';
import { filterInventory, computeInventoryStats, StockStatusFilter } from '@/lib/inventory';
import {
  loadInventory,
  createIngredient,
  updateIngredient,
  deleteIngredient,
  quickAdjustStock,
} from '@/app/actions/ingredients';
import { loadStockHistory } from '@/app/actions/stock-history';
import { StockSnapshotItem } from '@/types/stock-history';
import { ExportButtons } from '@/components/ExportButtons';
import { buildStockTable, type StockExportRow } from '@/lib/stock-export';
import Link from 'next/link';
import {
  CheckCircle2,
  AlertCircle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  History,
  Loader2,
  ShoppingCart,
} from 'lucide-react';

/** วันนี้ตามเวลาไทย "YYYY-MM-DD" — อ่านเฉพาะฝั่ง browser (ตอน prerender ห้ามเรียก new Date() เพราะเปิด cacheComponents) */
const noSubscribe = () => () => {};
const todayInThailand = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });

/** เลื่อนวันที่ "YYYY-MM-DD" ไป n วัน */
function shiftDate(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "2026-11-20" → "ศ. 20 พ.ย. 2569" */
const thaiDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('th-TH', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

/** ยอดสิ้นวันของสินค้า (stock_daily_snapshots) → รูปแบบเดียวกับรายการปัจจุบัน เพื่อใช้ตาราง/สรุปเดิมได้ */
function snapshotToIngredient(s: StockSnapshotItem, live: Ingredient | undefined): Ingredient {
  return {
    sku: null,
    unitCode: '',
    tareWeight: 0,
    suggestedOrderQty: 0,
    barcode: null,
    supplier: null,
    notes: null,
    packageQuantity: null,
    alertEnabled: true,
    sellingPrice: null,
    ...live,
    id: s.itemId,
    name: s.name,
    category: s.category,
    unit: s.unit,
    currentStock: s.quantity,
    minStockLevel: s.reorderPoint,
    costPerUnit: s.costPerUnit,
    stockValue: s.stockValue,
    status: s.status,
    lastMovementAt: null,
    countLocations: [],
  };
}

export default function StockDashboardPage() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, status: authStatus, signOut } = useAuthSession();
  const isAuthenticated = authStatus === 'authenticated';
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false);

  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [lookups, setLookups] = useState<InventoryLookups>(EMPTY_LOOKUPS);
  const [loadError, setLoadError] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isPending, startTransition] = useTransition();
  const [isSupabaseConnected, setIsSupabaseConnected] = useState<boolean>(false);

  // Filters State
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StockStatusFilter>('all');

  // ดูยอดของวันที่ผ่านมา — null = วันนี้ (ยอดล่าสุด แก้ไขได้) / มีวันที่ = ยอด ณ สิ้นวันนั้น ดูอย่างเดียว
  const [viewDate, setViewDate] = useState<string | null>(null);
  const [pastItems, setPastItems] = useState<Ingredient[]>([]);
  const [pastLoading, setPastLoading] = useState<boolean>(false);
  const [firstSnapshotDate, setFirstSnapshotDate] = useState<string | undefined>(undefined);
  const [pastIsBackfill, setPastIsBackfill] = useState<boolean>(false);
  const viewRequest = useRef(0);
  const today = useSyncExternalStore(noSubscribe, todayInThailand, () => null);

  // รายการที่แสดง: วันนี้ = ยอดล่าสุด, วันอื่น = ยอดสิ้นวันนั้น
  const shownIngredients = viewDate ? pastItems : ingredients;

  // กรอง/สรุปในเครื่องจากข้อมูลที่โหลดมาแล้ว (ไม่ต้องเรียก server ใหม่ทุกครั้งที่พิมพ์ค้นหาหรือกดกรอง)
  const visibleIngredients = useMemo(
    () => filterInventory(shownIngredients, { search: searchQuery, category: selectedCategory, status: statusFilter }),
    [shownIngredients, searchQuery, selectedCategory, statusFilter]
  );
  const stats = useMemo(() => computeInventoryStats(shownIngredients), [shownIngredients]);
  // แถวสำหรับไฟล์ Excel/CSV — ทุกรายการของวันที่แสดงอยู่ (ไม่ขึ้นกับตัวกรอง/ค้นหา)
  const exportRows = useMemo<StockExportRow[]>(
    () =>
      shownIngredients.map((i) => ({
        category: i.category,
        name: i.name,
        sku: i.sku,
        quantity: i.currentStock,
        unit: i.unit,
        costPerUnit: i.costPerUnit,
        stockValue: i.stockValue,
        reorderPoint: i.minStockLevel,
        status: i.status,
      })),
    [shownIngredients]
  );

  // Modals State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [selectedIngredient, setSelectedIngredient] = useState<Ingredient | null>(null);

  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState<boolean>(false);
  const [ingredientToDelete, setIngredientToDelete] = useState<Ingredient | null>(null);

  const [isScaleModalOpen, setIsScaleModalOpen] = useState<boolean>(false);
  const [ingredientForScale, setIngredientForScale] = useState<Ingredient | null>(null);

  const [isSupabaseConfigOpen, setIsSupabaseConfigOpen] = useState<boolean>(false);

  // Toast Notification
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, type === 'error' ? 7000 : 3500);
  };

  // Auth: พาไปหน้าล็อกอินแล้วกลับมาหน้าเดิมหลังล็อกอินสำเร็จ
  const goToLogin = useCallback(() => {
    router.push(`/login?next=${encodeURIComponent(pathname || '/')}`);
  }, [router, pathname]);

  // ป้องกันการเปิดฟอร์ม/ปุ่มแก้ไขเมื่อยังไม่ล็อกอิน (ฝั่ง server และ RLS ตรวจสิทธิ์ซ้ำอีกชั้น)
  const requireAuth = (): boolean => {
    if (isAuthenticated) return true;
    if (authStatus === 'loading') {
      showToast('กำลังตรวจสอบสถานะการเข้าสู่ระบบ กรุณาลองอีกครั้ง', 'error');
      return false;
    }
    showToast('กรุณาเข้าสู่ระบบก่อนแก้ไขข้อมูล', 'error');
    goToLogin();
    return false;
  };

  // เลือกวันดูสต็อก: วันนี้ (หรือหลังจากนั้น) = ยอดล่าสุด / วันก่อนหน้า = โหลดยอดสิ้นวันจาก stock_daily_snapshots
  const selectViewDate = async (next: string | null) => {
    const request = ++viewRequest.current; // กดเลื่อนวันเร็วๆ → ใช้ผลของครั้งล่าสุดเท่านั้น
    if (!today) return;
    if (!next || next >= today) {
      setViewDate(null);
      setPastItems([]);
      setPastLoading(false);
      return;
    }
    if (firstSnapshotDate && next < firstSnapshotDate) return;
    setViewDate(next);
    setPastLoading(true);
    const res = await loadStockHistory(next);
    if (request !== viewRequest.current) return;
    setPastLoading(false);
    if (!res.success) {
      handleWriteError(res, 'โหลดยอดของวันนั้นไม่ได้');
      setViewDate(null);
      setPastItems([]);
      return;
    }
    setFirstSnapshotDate(res.totals.at(-1)?.date);
    setPastIsBackfill(!!res.totals.find((t) => t.date === next)?.isBackfill);
    const live = new Map(ingredients.map((item) => [item.id, item]));
    setPastItems(res.items.map((s) => snapshotToIngredient(s, live.get(s.itemId))));
  };

  const handleWriteError = (res: { error?: string; code?: string }, fallback: string) => {
    showToast(res.error || fallback, 'error');
    if (res.code === 'UNAUTHENTICATED') goToLogin();
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await signOut();
      // ปิดหน้าต่างแก้ไขทั้งหมดหลังออกจากระบบ
      setIsModalOpen(false);
      setSelectedIngredient(null);
      setIsDeleteDialogOpen(false);
      setIngredientToDelete(null);
      setIsScaleModalOpen(false);
      setIngredientForScale(null);
      showToast('ออกจากระบบเรียบร้อยแล้ว');
      router.refresh();
    } catch (error) {
      showToast('ไม่สามารถออกจากระบบได้ กรุณาลองใหม่', 'error');
    } finally {
      setIsLoggingOut(false);
    }
  };

  // Fetch Data Function
  const loadData = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setIsRefreshing(true);

    try {
      const res = await loadInventory();

      if (res.success) {
        setIngredients(res.items);
        setLookups(res.lookups);
        setLoadError('');
      } else {
        // ข้อมูลสต็อกอ่านได้เฉพาะผู้ที่ล็อกอิน (RLS)
        setIngredients([]);
        setLoadError(
          res.code === 'UNAUTHENTICATED'
            ? 'กรุณาเข้าสู่ระบบเพื่อดูข้อมูลสต็อก'
            : res.error || 'ไม่สามารถดึงข้อมูลได้'
        );
      }
      setIsSupabaseConnected(res.isConfigured);
    } catch (error) {
      console.error('Error loading data:', error);
      showToast('ไม่สามารถเชื่อมต่อฐานข้อมูลได้', 'error');
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  // โหลดเมื่อเปิดหน้า และเมื่อล็อกอิน/ออกจากระบบ (ข้อมูลอ่านได้เฉพาะผู้ที่ล็อกอิน)
  useEffect(() => {
    if (authStatus === 'loading') return;
    loadData(true);
  }, [loadData, authStatus]);

  // Extract unique categories for filter pills
  const availableCategories = lookups.categories.length > 0
    ? lookups.categories
    : (Array.from(new Set(ingredients.map((item) => item.category).filter(Boolean))) as string[]);

  // Action: Add / Edit Save
  const handleSaveIngredient = async (formData: IngredientInput): Promise<boolean> => {
    try {
      if (selectedIngredient) {
        const res = await updateIngredient(selectedIngredient.id, formData);
        if (res.success) {
          showToast(`อัปเดต "${formData.name}" บน Supabase เรียบร้อยแล้ว`);
          loadData();
          return true;
        } else {
          handleWriteError(res, 'เกิดข้อผิดพลาดในการแก้ไข');
          return false;
        }
      } else {
        const res = await createIngredient(formData);
        if (res.success) {
          showToast(`เพิ่ม "${formData.name}" เข้าคลังแล้ว`);
          loadData();
          return true;
        } else {
          handleWriteError(res, 'เกิดข้อผิดพลาดในการบันทึก');
          return false;
        }
      }
    } catch (error) {
      showToast('เกิดข้อผิดพลาดของระบบ', 'error');
      return false;
    }
  };

  // Action: Confirm Delete
  const handleConfirmDelete = async () => {
    if (!ingredientToDelete) return;
    try {
      const res = await deleteIngredient(ingredientToDelete.id);
      if (res.success) {
        showToast(`นำ "${ingredientToDelete.name}" ออกจากคลังแล้ว`);
        setIsDeleteDialogOpen(false);
        setIngredientToDelete(null);
        loadData();
      } else {
        handleWriteError(res, 'ไม่สามารถลบรายการได้');
      }
    } catch (error) {
      showToast('เกิดข้อผิดพลาดในการลบรายการ', 'error');
    }
  };

  // Action: Quick Adjust Stock
  const handleQuickAdjust = async (ingredient: Ingredient, amount: number, mode: 'add' | 'subtract') => {
    if (!requireAuth()) return;
    try {
      const res = await quickAdjustStock(ingredient.id, amount, mode);
      if (res.success && res.newStock !== undefined) {
        showToast(`ปรับสต็อก "${ingredient.name}" เป็น ${res.newStock} ${ingredient.unit}`);
        loadData();
      } else {
        handleWriteError(res, 'ไม่สามารถปรับยอดสต็อกได้');
      }
    } catch (error) {
      showToast('ไม่สามารถปรับยอดสต็อกได้', 'error');
    }
  };

  // Action: Apply Stock from Scale Tare Calculation (Preserves core purpose)
  const handleApplyTareStock = async (id: string, netStock: number): Promise<boolean> => {
    try {
      const item = ingredients.find((i) => i.id === id);
      const res = await updateIngredient(id, { currentStock: netStock });
      if (res.success) {
        showToast(`หักน้ำหนักภาชนะสำเร็จ! อัปเดตสต็อกสุทธิเป็น ${netStock} ${item?.unit || 'ชิ้น'}`);
        loadData();
        return true;
      } else {
        handleWriteError(res, 'ไม่สามารถอัปเดตสต็อกได้');
        return false;
      }
    } catch (error) {
      showToast('เกิดข้อผิดพลาดในการอัปเดตสต็อก', 'error');
      return false;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-page">
      
      {/* Toast Notification Banner */}
      {toast && (
        <div className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:right-6 sm:bottom-6 z-50 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div
            className={`flex items-center justify-center sm:justify-start space-x-2.5 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium ${
              toast.type === 'success'
                ? 'bg-primary text-white border-slate-700'
                : 'bg-danger-strong text-white border-red-700'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-success shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-amber-300 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* Header */}
      <Header
        onAddNew={() => {
          if (!requireAuth()) return;
          setSelectedIngredient(null);
          setIsModalOpen(true);
        }}
        onOpenScaleModal={() => {
          if (!requireAuth()) return;
          setIngredientForScale(ingredients[0] || null);
          setIsScaleModalOpen(true);
        }}
        onRefresh={() => loadData()}
        isRefreshing={isRefreshing}
        totalLowStock={stats.lowStockCount + stats.outOfStockCount}
        isSupabaseConnected={isSupabaseConnected}
        onOpenSupabaseConfig={() => setIsSupabaseConfigOpen(true)}
        authStatus={authStatus}
        userEmail={user?.email}
        onLogin={goToLogin}
        onLogout={handleLogout}
        isLoggingOut={isLoggingOut}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-3.5 sm:py-6">
        
        {/* โหมดนับสต็อก (หน้าแยกสำหรับกรอกยอดทีละบรรทัด) */}
        <div className="mb-3.5 sm:mb-5 flex gap-2">
          <Link
            href="/count"
            className="h-12 flex-1 sm:flex-none px-5 rounded-xl bg-accent-strong active:bg-[#74491f] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-xs touch-press transition-colors"
          >
            <ClipboardList className="w-4 h-4" />
            <span>นับสต็อก</span>
          </Link>
          {/* ยอดสต็อกและมูลค่าที่บันทึกทุกคืน 23:59 */}
          <Link
            href="/history"
            className="h-12 flex-1 sm:flex-none px-5 rounded-xl bg-card border border-slate-200 active:bg-slate-50 text-ink font-semibold text-sm flex items-center justify-center gap-2 shadow-xs touch-press transition-colors"
          >
            <History className="w-4 h-4" />
            <span>ใช้ของไปเท่าไหร่</span>
          </Link>
          {/* รายการที่หมด/ใกล้หมด แยกตามร้านที่ซื้อ */}
          <Link
            href="/order"
            className="h-12 flex-1 sm:flex-none px-5 rounded-xl bg-card border border-slate-200 active:bg-slate-50 text-ink font-semibold text-sm flex items-center justify-center gap-2 shadow-xs touch-press transition-colors"
          >
            <ShoppingCart className="w-4 h-4" />
            <span>ของที่ต้องสั่ง</span>
          </Link>
        </div>

        {loadError && (
          <div className="mb-3.5 sm:mb-5 p-3.5 rounded-xl bg-danger/10 border border-danger/20 text-danger text-sm flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {loadError}
            </span>
            {authStatus === 'unauthenticated' && (
              <button
                onClick={goToLogin}
                className="h-9 px-3 rounded-lg bg-danger-strong text-white text-xs font-semibold shrink-0 touch-press"
              >
                เข้าสู่ระบบ
              </button>
            )}
          </div>
        )}

        {/* เลือกวันดูสต็อก — วันนี้ = ยอดล่าสุด / วันก่อนหน้า = ยอด ณ สิ้นวัน (ดูอย่างเดียว) */}
        <div
          className={`mb-3.5 sm:mb-5 p-3 rounded-xl border flex flex-wrap items-center gap-x-2 gap-y-1.5 ${
            viewDate ? 'bg-accent/5 border-accent/30' : 'bg-card border-slate-200'
          }`}
        >
          <CalendarDays className="w-4 h-4 text-accent shrink-0" />
          <span className="text-sm font-semibold text-ink">ดูสต็อกวันที่</span>
          <div className="ml-auto flex items-center gap-1">
            <button
              onClick={() => today && selectViewDate(shiftDate(viewDate ?? today, -1))}
              disabled={!today || pastLoading || (!!firstSnapshotDate && !!viewDate && viewDate <= firstSnapshotDate)}
              className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-30 touch-press"
              aria-label="วันก่อนหน้า"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <input
              type="date"
              value={viewDate ?? today ?? ""}
              min={firstSnapshotDate}
              max={today ?? undefined}
              onChange={(e) => selectViewDate(e.target.value || null)}
              aria-label="เลือกวันที่ดูสต็อก"
              className="h-10 px-2 rounded-lg border border-slate-300 bg-card text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
            />
            <button
              onClick={() => today && selectViewDate(shiftDate(viewDate ?? today, 1))}
              disabled={!viewDate || pastLoading}
              className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-30 touch-press"
              aria-label="วันถัดไป"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
          <div className="basis-full flex items-center justify-between gap-2 text-xs">
            {viewDate ? (
              <>
                <span className="text-slate-600">
                  {pastLoading && <Loader2 className="inline w-3.5 h-3.5 mr-1 animate-spin" />}
                  ยอด ณ สิ้นวัน <span className="font-semibold text-ink">{thaiDate(viewDate)}</span> · ดูอย่างเดียว
                  {!pastLoading && pastItems.length === 0 && ' · ไม่มีข้อมูลของวันนั้น'}
                </span>
                <button
                  onClick={() => selectViewDate(null)}
                  className="h-8 px-3 rounded-lg bg-accent-strong text-white font-semibold shrink-0 touch-press"
                >
                  กลับเป็นวันนี้
                </button>
              </>
            ) : (
              <span className="text-slate-500">วันนี้ · ยอดล่าสุด</span>
            )}
          </div>
          {/* โหลดยอดของวันที่แสดงอยู่เป็นไฟล์ */}
          <div className="basis-full flex items-center justify-end gap-2 text-xs">
            <span className="text-slate-500 mr-auto">โหลดเป็นไฟล์</span>
            <ExportButtons
              disabled={pastLoading || loading || !today || exportRows.length === 0}
              getTable={() =>
                buildStockTable(exportRows, {
                  date: viewDate ?? today ?? '',
                  label: viewDate ? 'ยอด ณ สิ้นวัน' : 'ยอดล่าสุด',
                  isBackfill: !!viewDate && pastIsBackfill,
                })
              }
            />
          </div>
        </div>

        {/* Summary Cards */}
        <SummaryCards
          stats={stats}
          currentFilter={statusFilter}
          onFilterChange={(newStatus) => setStatusFilter(newStatus)}
        />

        {/* Ingredient Table & Filter Grid */}
        <IngredientTable
          ingredients={visibleIngredients}
          categories={availableCategories}
          selectedCategory={selectedCategory}
          onCategorySelect={(cat) => setSelectedCategory(cat)}
          searchQuery={searchQuery}
          onSearchChange={(q) => setSearchQuery(q)}
          statusFilter={statusFilter}
          onStatusFilterChange={(s) => setStatusFilter(s)}
          onEdit={(item) => {
            if (!requireAuth()) return;
            setSelectedIngredient(item);
            setIsModalOpen(true);
          }}
          onDelete={(item) => {
            if (!requireAuth()) return;
            setIngredientToDelete(item);
            setIsDeleteDialogOpen(true);
          }}
          onOpenScaleModal={(item) => {
            if (!requireAuth()) return;
            setIngredientForScale(item);
            setIsScaleModalOpen(true);
          }}
          onQuickAdjust={handleQuickAdjust}
          loading={loading || pastLoading}
          readOnly={viewDate !== null}
        />

      </main>

      {/* CRUD Modal (Add / Edit) */}
      <IngredientModal
        isOpen={isModalOpen}
        lookups={lookups}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedIngredient(null);
        }}
        onSubmit={handleSaveIngredient}
        initialData={selectedIngredient}
        loading={isPending}
      />

      {/* Confirm Delete Dialog */}
      <DeleteConfirmDialog
        isOpen={isDeleteDialogOpen}
        ingredient={ingredientToDelete}
        onClose={() => {
          setIsDeleteDialogOpen(false);
          setIngredientToDelete(null);
        }}
        onConfirm={handleConfirmDelete}
        loading={isPending}
      />

      {/* Tare Scale Deduction Modal */}
      <TareScaleModal
        isOpen={isScaleModalOpen}
        ingredients={ingredients}
        selectedIngredient={ingredientForScale}
        onClose={() => {
          setIsScaleModalOpen(false);
          setIngredientForScale(null);
        }}
        onApplyStock={handleApplyTareStock}
        loading={isPending}
      />

      {/* Supabase Connection Guide Modal */}
      <SupabaseConfigModal
        isOpen={isSupabaseConfigOpen}
        onClose={() => setIsSupabaseConfigOpen(false)}
        isConfigured={isSupabaseConnected}
      />

    </div>
  );
}
