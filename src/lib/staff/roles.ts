/** Admin roles and what each one may do. Shared by server and browser; the server enforces it. */
export const ROLES = ["owner", "admin", "accounts", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "insights", // Insights, Leads, Members, Content link
  "accounts:read",
  "accounts:write",
  "accounts:bank", // bank details
  "staff", // staff logins and the activity log
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const GRANTS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  admin: ["insights"],
  accounts: ["accounts:read", "accounts:write"],
  viewer: ["accounts:read"],
};

export const ROLE_INFO: Record<Role, { label: string; description: string }> = {
  owner: { label: "Owner", description: "Everything, including staff logins and bank details" },
  admin: { label: "Admin", description: "Insights, Leads, Members and Content. No Accounts." },
  accounts: { label: "Accounts", description: "The Accounts area only" },
  viewer: { label: "Viewer", description: "Reads and exports Accounts, changes nothing (for your CA)" },
};

export const isRole = (v: unknown): v is Role => (ROLES as readonly unknown[]).includes(v);
export const can = (role: Role, permission: Permission) => GRANTS[role].includes(permission);
/** The first page this role can open. */
export const homeFor = (role: Role) => (can(role, "insights") ? "/admin" : "/admin/accounts");
