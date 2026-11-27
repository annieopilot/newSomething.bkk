-- =====================================================================
-- แก้ยอดนมจืด Meiji Ray (item 2) ของ 26 พ.ย. 2026 ให้เหลือ 8 แกลลอน — แก้เฉพาะเว็บ ไม่แตะ Google Sheets
--   เดิม: 25 พ.ย. เหลือ 5, 26 พ.ย. รับ +4, ใช้ −8 → 1 (ยอดใช้ 8 น่าจะลงผิด)
--   บันทึกเป็น movement "count" (ส่วนต่าง) เวลา 26 พ.ย. 23:59 แล้วคำนวณ snapshot 26 พ.ย. เป็นต้นไปใหม่
--   ยกเลิกถ้ามีรายการของนม Ray หลัง 26 พ.ย. 23:59 อยู่แล้ว (ส่วนต่างจะคิดผิด) หรือเคยรันแล้ว
-- =====================================================================
begin;

do $$
declare v_cur numeric; t timestamptz := '2026-11-26 23:59:00+07';
begin
  if exists (select 1 from public.stock_movements where item_id = 2 and occurred_at >= t) then
    raise exception 'มีรายการของนม Ray หลัง 26 พ.ย. 23:59 แล้ว — ตรวจก่อน';
  end if;
  select current_stock into v_cur from public.items where id = 2 for update;
  if v_cur <> 8 then
    insert into public.stock_movements (item_id, movement_type, quantity, note, occurred_at, created_at)
    values (2, 'count', 8 - v_cur, 'แก้ยอดย้อนหลัง 26 พ.ย.: เหลือจริง 8 (ยอดใช้ 8 ลงผิด)', t, now());
  end if;
end $$;

update public.stock_daily_snapshots s
   set quantity    = c.qty,
       stock_value = round(c.qty * s.cost_per_unit, 2),
       status      = case when c.qty <= 0 then 'out' when c.qty <= s.reorder_point then 'low' else 'ok' end,
       recorded_at = now()
  from (select s2.snapshot_date, s2.item_id,
               i.current_stock - coalesce((select sum(m.quantity) from public.stock_movements m
                  where m.item_id = s2.item_id
                    and m.occurred_at >= ((s2.snapshot_date + 1)::timestamp at time zone 'Asia/Bangkok')), 0) as qty
          from public.stock_daily_snapshots s2 join public.items i on i.id = s2.item_id
         where s2.item_id = 2 and s2.snapshot_date >= '2026-11-26') c
 where s.snapshot_date = c.snapshot_date and s.item_id = c.item_id;

select i.name, i.current_stock,
       (select json_agg(json_build_object('d', snapshot_date, 'q', quantity, 's', status) order by snapshot_date)
          from public.stock_daily_snapshots where item_id = 2 and snapshot_date >= '2026-11-25') as snapshots
  from public.items i where i.id = 2;
commit;
