-- =====================================================================
-- ราคาขายต่อสินค้า (items.selling_price) — รันซ้ำได้
-- null = ยังไม่ได้ตั้งราคาขาย (ไม่ใช่ทุกรายการที่ขายเป็นชิ้น)
-- =====================================================================

alter table public.items add column if not exists selling_price numeric(12, 2) check (selling_price >= 0);

-- v_inventory: เพิ่ม selling_price ต่อท้าย (create or replace เพิ่มคอลัมน์ท้ายสุดได้)
create or replace view public.v_inventory
with (security_invoker = true) as
select
  i.id,
  i.sku,
  i.name,
  c.name                                         as category,
  i.unit_code,
  u.name_th                                      as unit,
  i.current_stock,
  i.reorder_point,
  greatest(i.reorder_point - i.current_stock, 0) as suggested_order_qty,
  i.cost_per_unit,
  round(i.current_stock * i.cost_per_unit, 2)    as stock_value,
  s.name                                         as supplier,
  case
    when i.current_stock <= 0               then 'out'
    when i.current_stock <= i.reorder_point then 'low'
    else 'ok'
  end                                            as status,
  (select max(m.occurred_at) from public.stock_movements m where m.item_id = i.id) as last_movement_at,
  i.is_active,
  i.barcode,
  i.tare_weight,
  i.purchase_pack_size,
  i.notes,
  i.created_at,
  i.updated_at,
  i.updated_by,
  i.alert_enabled,
  i.selling_price
from public.items i
join public.units u                on u.code = i.unit_code
left join public.item_categories c on c.id = i.category_id
left join public.suppliers s       on s.id = i.default_supplier_id;

revoke all on public.v_inventory from anon;

-- ราคาขาย Cold Brew (30 พ.ย. 2026)
update public.items set selling_price = 150 where name = 'Cold Brew Hondurus';
update public.items set selling_price = 100 where name = 'Cold Brew Laos';
