/** The staff rules the database itself enforces (supabase/migrations/0004_staff.sql). Needs a local Supabase. */
import { beforeAll, describe, expect, it } from "vitest";
import { createUser, hasLocalSupabase, memberToken, newEmail, newToken, PUBLIC_KEY, rest, rpc, sha256, takeTurns, auth } from "./helpers/local-supabase";
import { randomUUID } from "node:crypto";

takeTurns();

const TABLES = ["staff_members", "staff_invites", "staff_sessions", "staff_login_attempts", "staff_activity"];

async function listStaff() {
  const rows = (await rest("staff_members?select=user_id,role,created_at&order=created_at.asc")).body as { user_id: string; role: string }[];
  return rows;
}

/** Add a staff member the way the app does: an owner invites, the person accepts. */
async function addStaff(owner: string, role: string, who = role) {
  const email = newEmail(who);
  const id = await createUser(email);
  const token = newToken();
  const inv = await rpc("staff_create_invite", { p_actor: owner, p_token_hash: sha256(token), p_email: email, p_name: `Test ${who}`, p_role: role });
  expect(inv.ok, JSON.stringify(inv.body)).toBe(true);
  const acc = await rpc("staff_accept_invite", { p_token_hash: sha256(token), p_user: id, p_email: email, p_factor: randomUUID(), p_ip: "test" });
  expect(acc.ok, JSON.stringify(acc.body)).toBe(true);
  return { id, email };
}
async function startSession(user: string) {
  const token = newToken();
  const r = await rpc("staff_start_session", { p_user: user, p_token_hash: sha256(token), p_ttl_seconds: 3600, p_ip: "test", p_user_agent: "vitest" });
  expect(r.ok, JSON.stringify(r.body)).toBe(true);
  return token;
}
const lookup = async (token: string) => (await rpc("staff_session_lookup", { p_token_hash: sha256(token) })).body as { user_id: string; role: string }[];

let owner = "";

describe.skipIf(!hasLocalSupabase)("staff database rules", { concurrent: true }, () => {
  beforeAll(async () => {
    const existing = (await listStaff()).find((r) => r.role === "owner");
    if (existing) owner = existing.user_id;
    else {
      // The very first owner can't be invited by anyone, so seed one directly.
      const email = newEmail("owner");
      owner = await createUser(email);
      const r = await rest("staff_members", { method: "POST", body: JSON.stringify({ user_id: owner, email, full_name: "Test Owner", role: "owner", factor_id: randomUUID() }) });
      expect(r.ok, JSON.stringify(r.body)).toBe(true);
    }
  });

  it.each(TABLES)("hides %s from the public key and from signed-in AI Lab members", async (table) => {
    const email = newEmail("member");
    await createUser(email);
    const token = await memberToken(email);
    for (const t of [PUBLIC_KEY, token]) {
      const read = await rest(`${table}?select=*&limit=1`, {}, PUBLIC_KEY, t);
      expect([401, 403]).toContain(read.status);
      const write = await rest(table, { method: "POST", body: "{}" }, PUBLIC_KEY, t);
      expect([401, 403]).toContain(write.status);
    }
  });

  it("doesn't let the public key or an AI Lab member call the staff functions", async () => {
    const email = newEmail("member");
    const id = await createUser(email);
    const token = await memberToken(email);
    for (const t of [PUBLIC_KEY, token]) {
      const calls = [
        rpc("staff_session_lookup", { p_token_hash: "x" }, PUBLIC_KEY, t),
        rpc("staff_create_invite", { p_actor: owner, p_token_hash: sha256("x"), p_email: email, p_name: "Nope", p_role: "owner" }, PUBLIC_KEY, t),
        rpc("staff_set_role", { p_actor: owner, p_user: id, p_role: "owner" }, PUBLIC_KEY, t),
        rpc("staff_first_owner_link", { p_email: email, p_name: "Nope" }, PUBLIC_KEY, t),
        rpc("staff_owner_recovery_link", { p_email: email }, PUBLIC_KEY, t),
      ];
      for (const r of await Promise.all(calls)) expect([401, 403, 404]).toContain(r.status);
    }
  });

  it("keeps the first-owner and recovery commands out of the website's reach", async () => {
    expect((await rpc("staff_first_owner_link", { p_email: "a@example.test", p_name: "Someone" })).ok).toBe(false);
    expect((await rpc("staff_owner_recovery_link", { p_email: "a@example.test" })).ok).toBe(false);
  });

  it("lets only an owner invite, change roles, reset or remove", async () => {
    const target = await addStaff(owner, "viewer");
    for (const role of ["admin", "accounts", "viewer"]) {
      const s = await addStaff(owner, role);
      const tries = await Promise.all([
        rpc("staff_create_invite", { p_actor: s.id, p_token_hash: sha256(newToken()), p_email: newEmail(), p_name: "Friend", p_role: "owner" }),
        rpc("staff_set_role", { p_actor: s.id, p_user: s.id, p_role: "owner" }),
        rpc("staff_create_reset", { p_actor: s.id, p_user: target.id, p_token_hash: sha256(newToken()) }),
        rpc("staff_remove", { p_actor: s.id, p_user: target.id }),
      ]);
      for (const r of tries) expect(r.body.message).toBe("NOT_OWNER");
    }
  });

  it("ends every session the moment someone is removed", async () => {
    const s = await addStaff(owner, "accounts");
    const token = await startSession(s.id);
    expect((await lookup(token))[0]?.role).toBe("accounts");
    expect((await rpc("staff_remove", { p_actor: owner, p_user: s.id })).ok).toBe(true);
    expect(await lookup(token)).toEqual([]);
    expect((await rpc("staff_start_session", { p_user: s.id, p_token_hash: sha256(newToken()), p_ttl_seconds: 60, p_ip: "", p_user_agent: "" })).body.message).toBe("NOT_STAFF");
  });

  it("applies a role change to sessions that are already open", async () => {
    const s = await addStaff(owner, "accounts");
    const token = await startSession(s.id);
    await rpc("staff_set_role", { p_actor: owner, p_user: s.id, p_role: "viewer" });
    expect((await lookup(token))[0]?.role).toBe("viewer");
  });

  it("ignores expired sessions", async () => {
    const s = await addStaff(owner, "accounts");
    const token = newToken();
    await rpc("staff_start_session", { p_user: s.id, p_token_hash: sha256(token), p_ttl_seconds: -1, p_ip: "", p_user_agent: "" });
    expect(await lookup(token)).toEqual([]);
  });

  it("uses an invite once, for the invited email only, and not after it is cancelled", async () => {
    const email = newEmail();
    const id = await createUser(email);
    const token = newToken();
    const accept = (over = {}) => rpc("staff_accept_invite", { p_token_hash: sha256(token), p_user: id, p_email: email, p_factor: randomUUID(), p_ip: "", ...over });
    await rpc("staff_create_invite", { p_actor: owner, p_token_hash: sha256(token), p_email: email.toUpperCase(), p_name: "Once Only", p_role: "viewer" });
    expect((await accept({ p_email: "someone-else@example.test" })).body.message).toBe("INVITE_INVALID");
    const both = await Promise.all([accept(), accept()]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);

    const second = newToken();
    const e2 = newEmail();
    const id2 = await createUser(e2);
    const inv = await rpc("staff_create_invite", { p_actor: owner, p_token_hash: sha256(second), p_email: e2, p_name: "Cancelled", p_role: "viewer" });
    await rpc("staff_cancel_invite", { p_actor: owner, p_invite: inv.body });
    expect((await rpc("staff_accept_invite", { p_token_hash: sha256(second), p_user: id2, p_email: e2, p_factor: randomUUID(), p_ip: "" })).body.message).toBe("INVITE_INVALID");
  });

  it("cancels the open invites of an owner who is removed or no longer an owner", async () => {
    for (const how of ["remove", "demote"]) {
      const other = await addStaff(owner, "owner", "second-owner");
      const token = newToken();
      await rpc("staff_create_invite", { p_actor: other.id, p_token_hash: sha256(token), p_email: newEmail(), p_name: "Later", p_role: "owner" });
      expect((await rpc("staff_invite_lookup", { p_token_hash: sha256(token) })).body).toHaveLength(1);
      if (how === "remove") await rpc("staff_remove", { p_actor: owner, p_user: other.id });
      else await rpc("staff_set_role", { p_actor: owner, p_user: other.id, p_role: "viewer" });
      expect((await rpc("staff_invite_lookup", { p_token_hash: sha256(token) })).body).toEqual([]);
    }
  });

  it("signs someone out and blocks sign-in when their authenticator is reset", async () => {
    const s = await addStaff(owner, "accounts");
    const session = await startSession(s.id);
    const token = newToken();
    expect((await rpc("staff_create_reset", { p_actor: owner, p_user: s.id, p_token_hash: sha256(token) })).ok).toBe(true);
    expect(await lookup(session)).toEqual([]);
    expect((await rpc("staff_start_session", { p_user: s.id, p_token_hash: sha256(newToken()), p_ttl_seconds: 60, p_ip: "", p_user_agent: "" })).body.message).toBe("NOT_STAFF");
    const factor = randomUUID();
    expect((await rpc("staff_accept_invite", { p_token_hash: sha256(token), p_user: s.id, p_email: s.email, p_factor: factor, p_ip: "" })).ok).toBe(true);
    const row = (await rest(`staff_members?user_id=eq.${s.id}&select=role,factor_id`)).body[0];
    expect(row).toEqual({ role: "accounts", factor_id: factor });
  });

  it("refuses to delete the login of someone who is staff", async () => {
    const s = await addStaff(owner, "viewer");
    expect((await auth(`admin/users/${s.id}`, { method: "DELETE" })).ok).toBe(false);
    await rpc("staff_remove", { p_actor: owner, p_user: s.id });
    expect((await auth(`admin/users/${s.id}`, { method: "DELETE" })).ok).toBe(true);
  });

  it("records who did what, and lets nobody edit or delete it", async () => {
    const s = await addStaff(owner, "viewer", "logged");
    await rpc("staff_remove", { p_actor: owner, p_user: s.id });
    const rows = (await rest(`staff_activity?target=eq.${encodeURIComponent(s.email)}&select=id,action,actor_id,actor_name&order=id.asc`)).body as { id: number; action: string; actor_id: string; actor_name: string }[];
    expect(rows.map((r) => r.action)).toEqual(["staff.invited", "staff.joined", "staff.removed"]);
    expect(rows[2]!.actor_id).toBe(owner);
    expect(rows[2]!.actor_name).toBeTruthy();
    const id = rows[0]!.id;
    expect((await rest(`staff_activity?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ action: "nothing" }) })).ok).toBe(false);
    expect((await rest(`staff_activity?id=eq.${id}`, { method: "DELETE" })).ok).toBe(false);
    expect((await rest(`staff_activity?id=eq.${id}&select=action`)).body[0].action).toBe("staff.invited");
  });

  it("limits attempts per key, even when they arrive together", async () => {
    const key = `test:${newToken()}`;
    const tries = await Promise.all(Array.from({ length: 12 }, () => rpc("staff_attempt", { p_key: key, p_limit: 5, p_window_seconds: 900 })));
    expect(tries.filter((r) => r.body === true)).toHaveLength(5);
    await rpc("staff_clear_attempts", { p_key: key });
    expect((await rpc("staff_attempt", { p_key: key, p_limit: 5, p_window_seconds: 900 })).body).toBe(true);
  });
});

// Changes who the owner is, so it runs on its own after the rest.
describe.skipIf(!hasLocalSupabase)("the last owner", () => {
  it("always keeps one owner, even when two owners remove each other at once", async () => {
    // Leave exactly two owners.
    const owners = (await rest("staff_members?role=eq.owner&select=user_id")).body as { user_id: string }[];
    for (const o of owners) if (o.user_id !== owner) await rpc("staff_remove", { p_actor: owner, p_user: o.user_id });
    expect((await rpc("staff_remove", { p_actor: owner, p_user: owner })).body.message).toBe("LAST_OWNER");
    expect((await rpc("staff_set_role", { p_actor: owner, p_user: owner, p_role: "admin" })).body.message).toBe("LAST_OWNER");
    // Straight at the table, skipping the functions.
    expect((await rest(`staff_members?user_id=eq.${owner}`, { method: "DELETE" })).body.message).toBe("LAST_OWNER");
    expect((await rest(`staff_members?user_id=eq.${owner}`, { method: "PATCH", body: JSON.stringify({ role: "viewer" }) })).body.message).toBe("LAST_OWNER");

    for (let i = 0; i < 5; i++) {
      const other = await addStaff(owner, "owner", "rival");
      await Promise.all([rpc("staff_remove", { p_actor: owner, p_user: other.id }), rpc("staff_remove", { p_actor: other.id, p_user: owner })]);
      const left = (await rest("staff_members?role=eq.owner&select=user_id")).body as { user_id: string }[];
      expect(left).toHaveLength(1);
      owner = left[0]!.user_id;
    }
  });
});
