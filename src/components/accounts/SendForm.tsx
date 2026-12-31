"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { sendDocument } from "@/app/admin/accounts/actions";
import { isEmail } from "@/lib/accounts/input";
import { Area, Input, Result, smallButton, useAccountsForm } from "./form";

/** Write, then preview, then send. There is no way to send without seeing the preview first. */
export function SendForm({ id, request, from, replyTo, file, pdfHref, docHref, start }: { id: string; request: string; from: string; replyTo: string | null; file: string; pdfHref: string; docHref: string; start: { to: string; subject: string; body: string } }) {
  const { state, pending, send } = useAccountsForm(sendDocument);
  const [once] = useState(request); // kept for as long as this form is open, so it can only send once
  const [mail, setMail] = useState({ ...start, cc: "" });
  const [preview, setPreview] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof mail) => (e: { target: { value: string } }) => setMail((m) => ({ ...m, [k]: e.target.value }));

  if (state.done) {
    return (
      <>
        <Result state={state} className="mt-0" />
        <Link href={docHref} className={`${smallButton} mt-4`}>
          Back to the document
        </Link>
      </>
    );
  }
  if (!preview) {
    return (
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const next: Record<string, string> = {};
          if (!isEmail(mail.to.trim())) next.to = "Enter one valid email address.";
          if (mail.cc.trim() && !isEmail(mail.cc.trim())) next.cc = "Enter one valid email address, or leave this empty.";
          if (!mail.subject.trim()) next.subject = "Enter a subject.";
          if (!mail.body.trim()) next.body = "Enter a message.";
          setErrors(next);
          if (!Object.keys(next).length) setPreview(true);
        }}
        className="grid gap-4"
      >
        <Input id="to" label="To" type="email" errors={errors} value={mail.to} onChange={set("to")} />
        <Input id="cc" label="Copy to" type="email" optional errors={errors} value={mail.cc} onChange={set("cc")} />
        <Input id="subject" label="Subject" errors={errors} maxLength={200} value={mail.subject} onChange={set("subject")} />
        <Area id="body" label="Message" errors={errors} rows={9} maxLength={5000} value={mail.body} onChange={set("body")} />
        <div>
          <Button type="submit">Preview</Button>
        </div>
      </form>
    );
  }
  const rows: [string, string][] = [["From", from], ["To", mail.to.trim()], ...(mail.cc.trim() ? [["Copy to", mail.cc.trim()] as [string, string]] : []), ...(replyTo ? [["Replies go to", replyTo] as [string, string]] : []), ["Subject", mail.subject.trim()]];
  return (
    <div>
      <p className="text-sm text-muted">This is exactly what the client will get. Nothing is sent until you press Send.</p>
      <div className="mt-4 rounded-xl border border-line">
        <dl className="space-y-1 border-b border-line p-4 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex flex-wrap gap-x-3">
              <dt className="w-24 text-muted">{k}</dt>
              <dd className="min-w-0 break-all text-fg">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="whitespace-pre-wrap break-words p-4 text-sm text-fg">{mail.body.trim()}</p>
        <p className="border-t border-line p-4 text-sm">
          Attached:{" "}
          <a href={pdfHref} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
            {file}
          </a>
        </p>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          disabled={pending || Boolean(state.error)}
          onClick={() => {
            const f = new FormData();
            for (const [k, v] of Object.entries({ id, request: once, ...mail })) f.set(k, v);
            send(f);
          }}
        >
          {pending ? "Sending…" : "Send"}
        </Button>
        {!state.error && (
          <button type="button" onClick={() => setPreview(false)} disabled={pending} className={smallButton}>
            Edit
          </button>
        )}
      </div>
      <Result state={state} />
      {state.error && (
        <p className="mt-3 text-sm text-body">
          To try again, go <Link href={docHref} className="text-accent hover:underline">back to the document</Link> and press Email to client.
        </p>
      )}
    </div>
  );
}
