"use server";

import { redirect } from "next/navigation";
import { readSchedule, type RawSchedule } from "@/lib/accounts/expenses";
import { readDocument, type RawDocument } from "@/lib/accounts/input";
import { CHECK, draftFields, GARBLED, isId, parsed, run, text, version, type FormState } from "@/lib/server/accounts/form";
import { getClient, getRecurring, getSettings } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { staffRpc } from "@/lib/server/staff/supabase";

/** What to put on each draft, and when. The database's timer makes the drafts; nothing is issued or sent. */
export async function saveRecurring(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const raw = parsed<RawDocument>(f, "doc");
  if (!raw) return { error: GARBLED };
  const id = text(f, "id");
  let saved = "";
  const state = await run(async () => {
    const [settings, client, before] = await Promise.all([getSettings(), getClient(text(f, "client_id")), getRecurring(id)]);
    const when = readSchedule({ every: text(f, "every"), start_on: text(f, "start_on"), end_on: text(f, "end_on") } satisfies RawSchedule, before);
    const what = client && readDocument(raw, settings, client);
    const errors = { ...(when.ok ? {} : when.errors), ...(!what ? { client_id: "Choose a client." } : what.ok ? {} : what.errors) };
    if (!client || !when.ok || !what?.ok) return { error: CHECK, errors };
    const { reason, ...fields } = draftFields(what.data);
    void reason;
    saved = await staffRpc<string>("acc_save_recurring", { p_actor: me.userId, p_id: isId(id) ? id : null, p_version: version(f), p_data: { client_id: client.id, ...fields, ...when.data } });
    return {};
  });
  if (saved) redirect(`/admin/accounts/recurring/${saved}`);
  return state;
}

export async function setRecurring(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const id = text(f, "id");
  if (!isId(id)) return { error: GARBLED };
  const active = text(f, "active") === "yes";
  return run(async () => {
    await staffRpc("acc_set_recurring", { p_actor: me.userId, p_id: id, p_active: active });
    return { done: active ? "Resumed. Dates missed while it was paused are skipped." : "Paused. No more drafts until you resume it." };
  });
}
