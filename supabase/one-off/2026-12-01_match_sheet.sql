-- 1 ธ.ค. 2026 — เจ้าของสั่งให้แก้เว็บให้ตรงชีต "เฉพาะตัวที่ต่างกัน" (ผลจาก scripts/compare-sheet-vs-web.mjs 2026-12-01)
-- ยอด: บันทึกเป็น movement (ชีต OUT → usage, ชีต ADJUST/นับ → count) ไม่แก้ current_stock ตรง
-- เวลาที่เกิด = เวลาที่ชีตบันทึก (เวลาไทย)
begin;

insert into public.stock_movements (item_id, movement_type, quantity, occurred_at, note)
select i.id, v.t, v.q, v.at::timestamptz, v.note
from (values
  ('P_1787385040853482', 'usage', -200::numeric, '2026-12-01 18:43:04+07', 'ปรับให้ตรงชีต 1 ธ.ค.: ชีตลงใช้ออก 200 (2000 → 1800)'),
  ('P_1787385263654941', 'usage', -100,          '2026-12-01 18:44:06+07', 'ปรับให้ตรงชีต 1 ธ.ค.: ชีตลงใช้ออก 100 (1229 → 1129)'),
  ('P_1787386388755732', 'count',  12,           '2026-12-01 18:50:17+07', 'ปรับให้ตรงชีต 1 ธ.ค.: ชีต 204 (เว็บนับได้ 192)'),
  ('P_1787387098356136', 'count',  1.5,          '2026-12-01 18:53:12+07', 'ปรับให้ตรงชีต 1 ธ.ค.: ชีต 224.5 (เว็บนับได้ 223)'),
  ('P_1795956790926327', 'count', -66,           '2026-12-01 19:06:53+07', 'ปรับให้ตรงชีต 1 ธ.ค.: ชีตนับได้ 0')
) as v(legacy, t, q, at, note)
join public.items i on i.legacy_id = v.legacy;

update public.items set reorder_point = 10 where legacy_id = 'P_1787628178254922';                    -- ถุงขยะถังเล็ก 5 → 10
update public.items set name = 'ColdBrew LAOs',     sku = '46' where legacy_id = 'P_1795956581767842'; -- เดิม Cold Brew Laos
update public.items set name = 'ColdBrew HONDURUS', sku = '47' where legacy_id = 'P_1795956625309600'; -- เดิม Cold Brew Hondurus

select i.name, i.sku, i.current_stock, i.reorder_point
from public.items i
where i.legacy_id in ('P_1787385040853482','P_1787385263654941','P_1787386388755732','P_1787387098356136',
                      'P_1795956790926327','P_1787628178254922','P_1795956581767842','P_1795956625309600')
order by i.name;

commit;
