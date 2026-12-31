import { AccountsNav } from "@/components/accounts/AccountsNav";

/** Links only. Each page checks access itself. */
export default function AccountsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AccountsNav />
      {children}
    </>
  );
}
