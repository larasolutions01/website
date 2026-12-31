"use server";

import { redirect } from "next/navigation";
import { readBill, readBillPayment, readVendor, type RawBill, type RawBillPayment } from "@/lib/accounts/expenses";
import { str } from "@/lib/accounts/input";
import { todayIst } from "@/lib/accounts/types";
import { CHECK, GARBLED, getter, isId, parsed, run, text, version, type FormState } from "@/lib/server/accounts/form";
import { getBill, getSettings, getVendor } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { staffRpc, StaffRuleError } from "@/lib/server/staff/supabase";

export async function saveVendor(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const r = readVendor(getter(f));
  if (!r.ok) return { error: CHECK, errors: r.errors };
  const id = text(f, "id");
  let saved = "";
  const state = await run(async () => {
    saved = await staffRpc<string>("acc_save_vendor", { p_actor: me.userId, p_id: isId(id) ? id : null, p_version: version(f), p_data: r.data });
    return { done: "Vendor saved." };
  });
  if (!id && saved) redirect(text(f, "then") === "bill" ? `/admin/accounts/expenses/new?vendor=${saved}` : `/admin/accounts/vendors/${saved}`);
  return state;
}

export async function archiveVendor(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const id = text(f, "id");
  if (!isId(id)) return { error: "That vendor doesn't exist." };
  const archived = text(f, "archived") === "yes";
  return run(async () => {
    await staffRpc("acc_archive_vendor", { p_actor: me.userId, p_id: id, p_archived: archived });
    return { done: archived ? "Archived. It no longer appears when adding expenses." : "Restored." };
  });
}

/** Add or change an expense. A new one's id comes from the form, so pressing Save twice saves once. */
export async function saveBill(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const id = text(f, "id");
  const typed = parsed<RawBill>(f, "bill");
  if (!typed || !isId(id)) return { error: GARBLED };
  const old = version(f);
  const raw = old === null ? typed : { ...typed, paid: false }; // payments on a saved bill have their own form
  let saved = false;
  const state = await run(async () => {
    const [vendor, settings, before] = await Promise.all([getVendor(str(raw.vendor_id)), getSettings(), old === null ? null : getBill(id)]);
    const r = readBill(raw, vendor, settings.gst_registered === true, todayIst(), raw.paid || before?.vendor_id === null);
    if (!r.ok) return { error: CHECK, errors: r.errors };
    try {
      await staffRpc("acc_save_bill", { p_actor: me.userId, p_id: id, p_version: old, p_data: r.data.bill, p_paid: r.data.paid && { id: crypto.randomUUID(), ...r.data.paid } });
    } catch (e) {
      if (!(e instanceof StaffRuleError && e.code === "ALREADY_SAVED")) throw e;
    }
    saved = true;
    return {};
  });
  if (saved) redirect(`/admin/accounts/expenses/${id}`);
  return state;
}

export async function payBill(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const raw = parsed<RawBillPayment>(f, "payment");
  const [bill, id] = [await getBill(text(f, "bill")), text(f, "id")];
  if (!raw || !bill || !isId(id)) return { error: GARBLED };
  return run(async () => {
    const r = readBillPayment(raw, bill);
    if (!r.ok) return { error: CHECK, errors: r.errors };
    try {
      await staffRpc("acc_pay_bill", { p_actor: me.userId, p_bill: bill.id, p_data: { id, ...r.data } });
    } catch (e) {
      if (!(e instanceof StaffRuleError && e.code === "ALREADY_SAVED")) throw e;
    }
    return { done: "Payment recorded." };
  });
}

/** Reverse a payment, or cancel the whole bill. Both need a reason and stay on record. */
async function undo(actor: string, f: FormData, fn: "acc_reverse_bill_payment" | "acc_cancel_bill", done: string): Promise<FormState> {
  const [id, reason] = [text(f, "id"), text(f, "reason").trim()];
  if (!isId(id)) return { error: GARBLED };
  if (reason.length > 500) return { error: "Keep the reason under 500 characters." };
  return run(async () => {
    await staffRpc(fn, { p_actor: actor, p_id: id, p_reason: reason });
    return { done };
  });
}
export async function reverseBillPayment(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  return undo(me.userId, f, "acc_reverse_bill_payment", "Reversed. It stays on record but no longer counts.");
}
export async function cancelBill(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  return undo(me.userId, f, "acc_cancel_bill", "Cancelled. It stays on record but no longer counts.");
}
