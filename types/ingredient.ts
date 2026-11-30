/**
 * รายการในคลัง (อ่านจาก view public.v_inventory → ตาราง public.items)
 * ชื่อ type ยังเป็น Ingredient เพื่อให้คอมโพเนนต์เดิมใช้ต่อได้
 */
export interface Ingredient {
  id: string;
  sku: string | null;
  name: string;
  unit: string; // ชื่อหน่วยภาษาไทย (units.name_th) เช่น กรัม, ใบ, ถุง
  unitCode: string; // รหัสหน่วย (units.code) เช่น g, each, bag
  tareWeight: number; // น้ำหนักภาชนะเปล่า (กรัม) สำหรับชั่งตัดภาชนะ
  currentStock: number;
  minStockLevel: number; // จุดสั่งซื้อ (items.reorder_point)
  suggestedOrderQty: number;
  category: string | null;
  costPerUnit: number;
  sellingPrice: number | null; // ราคาขาย (items.selling_price) — null = ยังไม่ตั้ง
  stockValue: number;
  barcode: string | null;
  supplier: string | null;
  notes: string | null;
  packageQuantity: number | null; // 1 หน่วยซื้อ = กี่หน่วยนับ (items.purchase_pack_size)
  status: 'ok' | 'low' | 'out';
  alertEnabled: boolean; // false = ไม่ต้องแจ้งเตือนใน LINE เมื่อใกล้หมด/หมด (items.alert_enabled)
  lastMovementAt: string | null;
  countLocations: CountLocation[]; // จุดนับ (ว่าง = นับช่องเดียวแบบเดิม)
  createdAt?: string;
  updatedAt?: string;
}

/**
 * จุดนับของสินค้าที่วางไว้หลายที่ (ตาราง public.item_count_locations)
 * ตอนนับ: ยอดที่กรอกแต่ละจุด (หักภาชนะของจุดนั้น) รวมกัน = ยอดสต็อก
 * ระบบจำยอดของแต่ละจุด "ตอนนับล่าสุด" ไว้ดูอย่างเดียว — รับเข้า/ใช้ออกไม่ปรับยอดรายจุด
 */
export interface CountLocation {
  id: string;
  name: string;
  tareWeight: number; // น้ำหนักภาชนะของจุดนี้ (กรัม)
  lastCount: number | null; // ยอดสุทธิของจุดนี้ตอนนับล่าสุด (หน่วยของสินค้า) — null = ยังไม่เคยนับ
  lastCountedAt: string | null;
}

/** จุดนับในฟอร์มแก้ไขสินค้า (ไม่มี id = จุดใหม่) */
export interface CountLocationInput {
  id?: string;
  name: string;
  tareWeight: number;
}

/** การเปลี่ยนยอดแบบมีประเภท: รับเข้า (purchase) หรือ จ่ายออก/ใช้ไป (usage) */
export interface StockMovementInput {
  type: 'purchase' | 'usage';
  quantity: number; // จำนวนบวกเสมอ ระบบใส่เครื่องหมายให้ตามประเภท
  note?: string;
}

export interface IngredientInput {
  name: string;
  unit: string; // ชื่อหน่วยภาษาไทย ต้องมีในตาราง units
  tareWeight: number;
  currentStock: number; // ตอนสร้าง = ยอดเริ่มต้น, ตอนแก้ = ยอดใหม่ (ระบบบันทึกส่วนต่างเป็น "นับสต็อก")
  minStockLevel: number;
  alertEnabled?: boolean; // ส่งเฉพาะเมื่อเปลี่ยน
  category?: string;
  costPerUnit?: number;
  sellingPrice?: number | null; // null = ล้างราคาขาย
  barcode?: string;
  supplier?: string;
  packageQuantity?: number;
  notes?: string;
  stockMovement?: StockMovementInput; // ถ้ามี ใช้แทน currentStock
  countLocations?: CountLocationInput[]; // ถ้ามี = ตั้งจุดนับใหม่ทั้งชุด (จุดที่ไม่อยู่ในรายการถูกลบ)
}

export interface InventoryStats {
  totalItems: number;
  lowStockCount: number;
  outOfStockCount: number;
  categoriesCount: number;
  totalEstimatedValue: number;
}

/** ตัวเลือกในฟอร์ม (โหลดจากฐานข้อมูล) */
export interface InventoryLookups {
  categories: string[];
  units: string[]; // ชื่อหน่วยภาษาไทย
  suppliers: string[];
}

export const EMPTY_LOOKUPS: InventoryLookups = { categories: [], units: [], suppliers: [] };
