/** Reads for the Accounts pages (server-only; every page and action checks the role before calling these). */
import { serviceSelect } from "@/lib/server/supabase-admin";
import type { Currency } from "@/lib/accounts/money";
import { todayIst, type Bank, type Client, type Doc, type Kind, type Party, type Settings, type StoredStatus } from "@/lib/accounts/types";

const isId = (v: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

async function one<T>(table: string, query: Record<string, string>) {
  const [row] = await serviceSelect<T>(table, query);
  return row ?? null;
}
async function single<T>(table: string) {
  const row = await one<T>(table, { select: "*", id: "eq.1" });
  if (!row) throw new Error(`${table} has no row`);
  return row;
}
export const getSettings = () => single<Settings>("acc_settings");
export const getBank = () => single<Bank & { version: number }>("acc_bank");
export const getClient = async (id: string) => (isId(id) ? one<Client>("acc_clients", { select: "*", id: `eq.${id}` }) : null);
export const getDocument = async (id: string) => (isId(id) ? one<Doc>("acc_documents", { select: "*", id: `eq.${id}` }) : null);

/** The invoice made from this quote or proforma, if there is one. */
export const getConversion = (sourceId: string) => one<{ id: string; kind: Kind; number: string | null }>("acc_documents", { select: "id,kind,number", source_id: `eq.${sourceId}`, status: "neq.cancelled" });

export const PAGE_SIZE = 50;
/** Text that is safe inside a PostgREST filter. */
const clean = (q: string) => q.replace(/[^\p{L}\p{N} @./&-]/gu, " ").trim().slice(0, 80);
const paged = (page: number) => ({ limit: String(PAGE_SIZE + 1), offset: String((page - 1) * PAGE_SIZE) });
const split = <T>(rows: T[]) => ({ rows: rows.slice(0, PAGE_SIZE), more: rows.length > PAGE_SIZE });

export async function listClients({ q = "", archived = false, page = 1 } = {}) {
  const text = clean(q);
  return split(await serviceSelect<Client>("acc_clients", { select: "*", archived: `is.${archived}`, order: "name.asc,id.asc", ...(text ? { name: `ilike.*${text}*` } : {}), ...paged(page) }));
}
/** Every client that can be put on a document, for the picker. */
export const clientChoices = () =>
  serviceSelect<Pick<Client, "id" | "name" | "country" | "sez" | "state_code" | "currency" | "due_days">>("acc_clients", { select: "id,name,country,sez,state_code,currency,due_days", archived: "is.false", order: "name.asc", limit: "1000" });

export interface DocRow {
  id: string;
  kind: Kind;
  status: StoredStatus;
  number: string | null;
  issue_date: string | null;
  due_date: string | null;
  created_at: string;
  currency: Currency;
  total: number;
  /** The name on the issued copy, or the client's name now for a draft. */
  name: string;
}
type RawRow = Omit<DocRow, "name"> & { client_name: string | null; acc_clients: Pick<Party, "name"> | null };
export const DOC_FILTERS = ["draft", "issued", "overdue", "cancelled"] as const;
export type DocFilter = (typeof DOC_FILTERS)[number];

export async function listDocuments({ kind, filter, client, q = "", page = 1, limit }: { kind?: Kind; filter?: DocFilter; client?: string; q?: string; page?: number; limit?: number }) {
  const today = todayIst();
  const query: Record<string, string> = { select: "id,kind,status,number,issue_date,due_date,created_at,currency,total,client_name:client_snapshot->>name,acc_clients(name)", order: "created_at.desc,id.desc", ...paged(page) };
  if (limit) query.limit = String(limit);
  if (kind) query.kind = `eq.${kind}`;
  if (client && isId(client)) query.client_id = `eq.${client}`;
  if (filter) query.status = `eq.${filter === "overdue" ? "issued" : filter}`;
  if (filter === "overdue") query.due_date = `lt.${today}`;
  if (filter === "issued") query.due_date = `gte.${today}`;
  const text = clean(q);
  if (text) {
    // Matches the number, or any client whose name contains it.
    const ids = (await serviceSelect<{ id: string }>("acc_clients", { select: "id", name: `ilike.*${text}*`, limit: "200" })).map((c) => c.id);
    query.or = `(number.ilike."*${text}*"${ids.length ? `,client_id.in.(${ids.join(",")})` : ""})`;
  }
  const { rows, more } = split(await serviceSelect<RawRow>("acc_documents", query));
  return { rows: rows.map(({ client_name, acc_clients, ...r }): DocRow => ({ ...r, name: client_name ?? acc_clients?.name ?? "" })), more };
}

export interface EmailRow {
  id: string;
  to_email: string;
  cc_email: string | null;
  subject: string;
  status: "sending" | "sent" | "failed";
  error: string | null;
  sent_by_name: string | null;
  created_at: string;
}
export const listEmails = (documentId: string) => serviceSelect<EmailRow>("acc_emails", { select: "id,to_email,cc_email,subject,status,error,sent_by_name,created_at", document_id: `eq.${documentId}`, order: "created_at.desc", limit: "50" });

export const listNotices = (userId: string) => serviceSelect<{ id: number; message: string; created_at: string }>("acc_notices", { select: "id,message,created_at", for_user: `eq.${userId}`, read_at: "is.null", order: "id.desc", limit: "20" });
