// supabase/functions/_shared/line.ts
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const API = "https://api.line.me/v2/bot";
const token = () => Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN")!;

export type Row = {
  product_id: string;
  name: string;
  sku: string | null;
  quantity: number;
  reorder_point: number;
  status: "ok" | "low" | "out";
  isNew?: boolean; // เพิ่งเข้าเกณฑ์ (ใช้ใน stock-alert) → แสดง 🆕 ท้ายชื่อ
};

// ตรวจลายเซ็นจาก LINE ว่าคำขอมาจาก LINE จริง (HMAC-SHA256 ด้วย Channel secret)
export async function verifySignature(body: string, signature: string | null) {
  if (!signature) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(Deno.env.get("LINE_CHANNEL_SECRET")!),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const sig = Uint8Array.from(atob(signature), (c) => c.charCodeAt(0));
    return await crypto.subtle.verify("HMAC", key, sig, new TextEncoder().encode(body));
  } catch {
    return false;
  }
}

export async function lineGet(path: string) {
  const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token()}` } });
  if (!r.ok) throw new Error(`LINE GET ${path} -> ${r.status} ${await r.text()}`);
  return r.json();
}

// reply ไม่นับโควตา แต่ใช้ได้เฉพาะตอบเหตุการณ์ที่เพิ่งเข้ามา (replyToken หมดอายุเร็ว)
export async function replyText(replyToken: string, text: string) {
  const r = await fetch(`${API}/message/reply`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` },
    body: JSON.stringify({ replyToken, messages: [{ type: "text", text: text.slice(0, 4900) }] }),
  });
  if (!r.ok) console.error("reply failed", r.status, await r.text());
}

// push นับโควตา (นับตามจำนวนสมาชิกในกลุ่ม)
export async function pushText(to: string, text: string) {
  const r = await fetch(`${API}/message/push`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token()}`,
      "X-Line-Retry-Key": crypto.randomUUID(),
    },
    body: JSON.stringify({ to, messages: [{ type: "text", text: text.slice(0, 4900) }] }),
  });
  if (!r.ok) console.error("push failed", r.status, await r.text());
  return r.ok;
}

// เช็กก่อนว่าโควตาเดือนนี้พอไหม (ถ้าเช็กไม่ได้ ให้ลองส่งไปเลย LINE จะปฏิเสธเองถ้าเกิน)
export async function canPush(groupId: string) {
  try {
    const quota = await lineGet("/message/quota");
    if (quota.type !== "limited") return { ok: true };
    const used = (await lineGet("/message/quota/consumption")).totalUsage as number;
    let members = Number(Deno.env.get("GROUP_SIZE_FALLBACK") ?? 10);
    try {
      members = (await lineGet(`/group/${groupId}/members/count`)).count;
    } catch (e) {
      console.warn("members count unavailable, using fallback", String(e));
    }
    return { ok: used + members <= quota.value, used, members, limit: quota.value as number };
  } catch (e) {
    console.warn("quota check failed", String(e));
    return { ok: true };
  }
}

// ---------------------------------------------------------------------
// ข้อความสต็อก (แจ้งเตือนตอนเช้า + /สต็อก) — จัดกลุ่มตามหมวด เว้นบรรทัด มีหน่วย
// (เจ้าของสั่ง 1 ธ.ค. 2026: แบบเดิมอ่านยาก ตัวเลขมี .000 ไม่มีหน่วย ของปนกันทุกหมวด)
// ---------------------------------------------------------------------
type Extra = { category: string; unit: string };

// ลำดับและอีโมจิของหมวด (หมวดที่ไม่อยู่ในรายการ → ต่อท้าย ใช้ 📌)
const CATEGORY_ORDER: [string, string][] = [
  ["กาแฟ", "☕"], ["ชา", "🍵"], ["วัตถุดิบ", "🥛"], ["ไซรัป", "🍯"], ["Bakery", "🥐"],
  ["เค้ก", "🍰"], ["อุปกรณ์", "🥤"], ["แพ็กกิ้ง", "📦"], ["ทั่วไป", "🧽"],
];
const OTHER = "อื่นๆ";
const LINE_SEP = "━━━━━━━━━━━━";

/** ดึงหมวดและหน่วย (ชื่อไทย) ของสินค้าแต่ละตัว — key = product_id (items.id) */
export async function loadStockExtras(db: SupabaseClient, rows: Row[]) {
  const extras = new Map<string, Extra>();
  if (!rows.length) return extras;
  const [items, units, cats] = await Promise.all([
    db.from("items").select("id,unit_code,category_id").in("id", rows.map((r) => Number(r.product_id))),
    db.from("units").select("code,name_th"),
    db.from("item_categories").select("id,name"),
  ]);
  // ดึงไม่ได้ก็ยังส่งข้อความได้ แค่ไม่มีหมวด/หน่วย
  if (items.error || units.error || cats.error) {
    console.warn("stock extras unavailable", items.error ?? units.error ?? cats.error);
    return extras;
  }
  const unitName = new Map((units.data ?? []).map((u) => [u.code, u.name_th as string]));
  const catName = new Map((cats.data ?? []).map((c) => [c.id, c.name as string]));
  for (const i of items.data ?? []) {
    extras.set(String(i.id), {
      category: catName.get(i.category_id) ?? OTHER,
      unit: unitName.get(i.unit_code) ?? "",
    });
  }
  return extras;
}

const n = (v: number | string) => Number(v).toLocaleString("th-TH", { maximumFractionDigits: 2 });

export function stockDate() {
  return new Date().toLocaleDateString("th-TH", {
    timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "2-digit",
  });
}

/** จัดกลุ่มตามหมวด เรียงตาม CATEGORY_ORDER แล้วตามชื่อ */
function byCategory(rows: Row[], extras: Map<string, Extra>) {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const c = extras.get(r.product_id)?.category ?? OTHER;
    groups.set(c, [...(groups.get(c) ?? []), r]);
  }
  const rank = (c: string) => {
    const i = CATEGORY_ORDER.findIndex(([name]) => name === c);
    return i < 0 ? CATEGORY_ORDER.length : i;
  };
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, "th"))
    .map(([cat, items]) => ({
      cat,
      icon: CATEGORY_ORDER.find(([name]) => name === cat)?.[1] ?? "📌",
      items: items.sort((a, b) => a.name.localeCompare(b.name, "th")),
    }));
}

/** ตัดชื่อหมวดหน้าชื่อสินค้า เช่น หมวดไซรัป: "ไซรัปลิ้นจี่" → "ลิ้นจี่" */
function shortName(r: Row, cat: string) {
  const name = r.name.startsWith(cat) && r.name.length > cat.length ? r.name.slice(cat.length).trim() : r.name;
  return r.isNew ? `${name} 🆕` : name;
}

/**
 * ข้อความสต็อกทั้งข้อความ
 *   title  — บรรทัดแรก เช่น "⚠️ สต็อกวันนี้ 1 ธ.ค. 69"
 *   footer — บรรทัดท้าย (ไม่บังคับ)
 */
export function formatStockMessage(rows: Row[], extras: Map<string, Extra>, title: string, footer?: string) {
  const out = rows.filter((r) => r.status === "out");
  const low = rows.filter((r) => r.status === "low");
  const unit = (r: Row) => extras.get(r.product_id)?.unit ?? "";
  const lines: string[] = [title];
  const counts = [out.length && `🔴 หมด ${out.length}`, low.length && `🟠 ใกล้หมด ${low.length}`].filter(Boolean);
  lines.push(counts.join(" · "));

  if (out.length) {
    lines.push("", LINE_SEP, "🔴 หมดแล้ว", LINE_SEP);
    for (const g of byCategory(out, extras)) {
      lines.push("", `${g.icon} ${g.cat}`, g.items.map((r) => shortName(r, g.cat)).join(", "));
    }
  }

  if (low.length) {
    lines.push("", LINE_SEP, "🟠 ใกล้หมด (เหลือ / ควรมี)", LINE_SEP);
    for (const g of byCategory(low, extras)) {
      // ตัวที่ยอดเหลือ/ควรมี/หน่วยเท่ากันตั้งแต่ 3 ตัว → รวมบรรทัดเดียว (เช่น ไซรัปเหลือขวดเดียวหลายรส)
      const same = new Map<string, Row[]>();
      for (const r of g.items) {
        const k = `${r.quantity}|${r.reorder_point}|${unit(r)}`;
        same.set(k, [...(same.get(k) ?? []), r]);
      }
      const merged = [...same.values()].filter((rs) => rs.length >= 3);
      const mergedIds = new Set(merged.flat().map((r) => r.product_id));
      const lone = g.items.filter((r) => !mergedIds.has(r.product_id));

      if (merged.length === 1 && !lone.length) {
        // ทั้งหมวดยอดเท่ากัน → ใส่ยอดไว้ที่หัวหมวด
        const r0 = merged[0][0];
        lines.push("", `${g.icon} ${g.cat} (เหลืออย่างละ ${n(r0.quantity)} ${unit(r0)})`.trimEnd());
        lines.push(`• ${merged[0].map((r) => shortName(r, g.cat)).join(", ")}`);
        continue;
      }
      lines.push("", `${g.icon} ${g.cat}`);
      for (const r of lone) {
        lines.push(`• ${shortName(r, g.cat)}: ${n(r.quantity)} / ${n(r.reorder_point)} ${unit(r)}`.trimEnd());
      }
      for (const rs of merged) {
        const r0 = rs[0];
        lines.push(
          `• ${rs.map((r) => shortName(r, g.cat)).join(", ")} — อย่างละ ${n(r0.quantity)} / ${n(r0.reorder_point)} ${unit(r0)}`
            .trimEnd(),
        );
      }
    }
  }

  if (footer) lines.push("", LINE_SEP, footer);
  return lines.join("\n");
}

