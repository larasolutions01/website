"use client";

import { useState } from "react";
import { Download, Mail } from "lucide-react";
import { Spinner } from "@/components/forms/fields";
import { saveStatement } from "@/app/admin/accounts/actions";
import type { StatementDoc } from "@/lib/accounts/pdf";
import { Result, smallButton, useAccountsForm } from "./form";

/** Save the statement as a PDF, or keep a copy of it and go on to preview the email. */
export function StatementActions({ statement, client, fy, part, canSend }: { statement: StatementDoc; client: string; fy: number; part: string; canSend: boolean }) {
  const { state, pending, send } = useAccountsForm(saveStatement);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (then: (pdf: { blob: Blob; name: string }) => void) => {
    setBusy(true);
    setError("");
    try {
      const { makeStatement } = await import("./pdf-client");
      then(await makeStatement(statement));
    } catch {
      setError("The PDF couldn't be made. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button" disabled={busy || pending} className={smallButton}
          onClick={() =>
            run(({ blob, name }) => {
              const href = URL.createObjectURL(blob);
              Object.assign(document.createElement("a"), { href, download: name }).click();
              setTimeout(() => URL.revokeObjectURL(href), 60_000);
            })
          }
        >
          {busy ? <Spinner /> : <Download aria-hidden className="size-4" />} Save PDF
        </button>
        {canSend && (
          <button
            type="button" disabled={busy || pending} className={smallButton}
            onClick={() =>
              run(({ blob, name }) => {
                const f = new FormData();
                for (const [k, v] of Object.entries({ client_id: client, currency: statement.currency, fy, part, closing: statement.closing })) f.set(k, String(v));
                f.set("file", blob, name);
                send(f);
              })
            }
          >
            {pending ? <Spinner /> : <Mail aria-hidden className="size-4" />} Email to client
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <Result state={state} />
    </div>
  );
}
