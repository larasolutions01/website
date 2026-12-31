"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Eye, FileText } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/forms/fields";
import { cancelDocument, convertDocument, deleteDraft, issueDocument, savePdf } from "@/app/admin/accounts/actions";
import { docHref, KINDS, type Doc } from "@/lib/accounts/types";
import { cn } from "@/lib/utils";
import { Area, Result, smallButton, useAccountsForm } from "./form";

type Ref = Pick<Doc, "id" | "kind" | "version">;

export function IssueForm({ doc, ready }: { doc: Ref; ready: boolean }) {
  const { state, pending, onSubmit, form } = useAccountsForm(issueDocument);
  const noun = KINDS[doc.kind].one.toLowerCase();
  return (
    <form
      ref={form}
      onSubmit={(e) => {
        if (window.confirm(`Issue this ${noun}? It gets its number and today's date, and can't be changed after that.`)) onSubmit(e);
        else e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={doc.id} />
      <input type="hidden" name="version" value={doc.version} />
      <Button type="submit" disabled={pending || !ready}>
        {pending ? "Issuing…" : `Issue ${noun}`}
      </Button>
      <Result state={state} />
    </form>
  );
}

export function DeleteDraftForm({ doc }: { doc: Ref }) {
  const { state, pending, onSubmit, form } = useAccountsForm(deleteDraft);
  return (
    <form
      ref={form}
      onSubmit={(e) => {
        if (window.confirm("Delete this draft? This can't be undone.")) onSubmit(e);
        else e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={doc.id} />
      <button type="submit" disabled={pending} className={cn(smallButton, "text-danger! hover:border-danger!")}>
        Delete draft
      </button>
      <Result state={state} />
    </form>
  );
}

export function ConvertForm({ doc }: { doc: Ref }) {
  const { state, pending, onSubmit, form } = useAccountsForm(convertDocument);
  return (
    <form ref={form} onSubmit={onSubmit}>
      <input type="hidden" name="id" value={doc.id} />
      <Button type="submit" disabled={pending}>
        {pending ? "Making invoice…" : "Turn into invoice"}
      </Button>
      <Result state={state} />
    </form>
  );
}

export function CancelForm({ doc }: { doc: Ref }) {
  const { state, pending, onSubmit, form } = useAccountsForm(cancelDocument);
  const noun = KINDS[doc.kind].one.toLowerCase();
  return (
    <details className="rounded-2xl border border-line bg-white p-5">
      <summary className="cursor-pointer text-sm font-semibold text-fg">Cancel this {noun}</summary>
      <form
        ref={form}
        className="mt-4"
        onSubmit={(e) => {
          if (window.confirm(`Cancel this ${noun}? This can't be undone. The number stays on record.`)) onSubmit(e);
          else e.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={doc.id} />
        <Area id="reason" label="Reason" hint="For your records and the activity log. It isn't printed on the PDF." required maxLength={500} rows={2} />
        <button type="submit" disabled={pending} className={cn(smallButton, "mt-3 text-danger! hover:border-danger!")}>
          {pending ? "Cancelling…" : `Cancel ${noun}`}
        </button>
        <Result state={state} />
      </form>
    </details>
  );
}

/** Preview for drafts. For issued documents, makes and saves the PDF once, then opens the saved one. */
export function PdfPanel({ doc, saved, canWrite }: { doc: Doc; saved: boolean; canWrite: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const started = useRef("");
  const draft = doc.status === "draft";

  const preview = async () => {
    const tab = window.open("", "_blank"); // opened now, while the click still allows it
    setBusy(true);
    setError("");
    try {
      const { makePdf } = await import("./pdf-client");
      const { blob, name } = await makePdf(doc);
      const url = URL.createObjectURL(blob);
      if (tab) tab.location.href = url;
      else Object.assign(document.createElement("a"), { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      tab?.close();
      setError("The preview couldn't be made. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const store = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const { makePdf } = await import("./pdf-client");
      const { blob, name } = await makePdf(doc);
      const f = new FormData();
      f.set("id", doc.id);
      f.set("status", doc.status);
      f.set("file", blob, name);
      const r = await savePdf(f);
      if (r.error) setError(r.error);
      else router.refresh();
    } catch {
      setError("The PDF couldn't be made. Please try again.");
    } finally {
      setBusy(false);
    }
  }, [doc, router]);

  useEffect(() => {
    const key = `${doc.id}:${doc.status}`;
    if (draft || saved || !canWrite || started.current === key) return;
    started.current = key;
    void store();
  }, [doc.id, doc.status, draft, saved, canWrite, store]);

  if (draft) {
    return (
      <div>
        <button type="button" onClick={preview} disabled={busy} className={smallButton}>
          {busy ? <Spinner /> : <Eye aria-hidden className="size-4" />} Preview PDF
        </button>
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      </div>
    );
  }
  if (saved) {
    return (
      <div className="flex flex-wrap gap-2">
        <a href={docHref(doc, "/pdf")} target="_blank" rel="noopener noreferrer" className={smallButton}>
          <FileText aria-hidden className="size-4" /> Open PDF
        </a>
        <a href={docHref(doc, "/pdf?download=1")} className={smallButton}>
          <Download aria-hidden className="size-4" /> Download
        </a>
      </div>
    );
  }
  if (!canWrite) return <p className="text-sm text-muted">The PDF isn&apos;t saved yet. It&apos;s made when someone from Accounts opens this page.</p>;
  return (
    <div>
      {busy && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted">
          <Spinner /> Making the PDF…
        </p>
      )}
      {error && (
        <>
          <p role="alert" className="mb-2 text-sm text-danger">{error}</p>
          <button type="button" onClick={store} className={smallButton}>Try again</button>
        </>
      )}
    </div>
  );
}
