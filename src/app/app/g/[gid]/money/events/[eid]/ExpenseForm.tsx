"use client";
import { useActionState, useRef, useState } from "react";
import type { Dict } from "@/i18n";
import type { ActionResult } from "@/lib/actions";
import { METHODS } from "@/lib/offline/types";
import { supabaseBrowser } from "@/lib/supabase/browser";

/** Shrink a phone photo to a small JPEG before sending (receipts only need to be readable). */
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("photo"))), "image/jpeg", 0.72));
}

export function ExpenseForm({ t, gid, eid, cur, action }: {
  t: Pick<Dict, "events" | "errors" | "money" | "methods">; gid: string; eid: string; cur: string;
  action: (p: ActionResult, f: FormData) => Promise<ActionResult>;
}) {
  const E = t.events;
  const form = useRef<HTMLFormElement>(null);
  const [photoError, setPhotoError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [chosen, setChosen] = useState<{ name: string; url: string } | null>(null);
  const [opId, setOpId] = useState(() => crypto.randomUUID());
  const [state, run, pending] = useActionState<ActionResult, FormData>(async (prev, fd) => {
    setPhotoError(false);
    const file = fd.get("photo");
    fd.delete("photo");
    if (file instanceof File && file.size > 0) {
      setUploading(true);
      try {
        const blob = await shrink(file);
        const path = `${gid}/${eid}/${crypto.randomUUID()}.jpg`;
        const { error } = await supabaseBrowser().storage.from("receipts").upload(path, blob, { contentType: "image/jpeg" });
        if (error) throw error;
        fd.set("receipt", path);
      } catch {
        setPhotoError(true);
        return prev;
      } finally {
        setUploading(false);
      }
    }
    const r = await action(prev, fd);
    if (r?.ok) {
      form.current?.reset();
      setChosen(null);
      setOpId(crypto.randomUUID());
    }
    return r;
  }, null);

  return (
    <form ref={form} action={run} className="stack">
      {state?.error && <p className="error" role="alert">{t.errors[state.error]}</p>}
      {photoError && <p className="error" role="alert">{E.photoFailed}</p>}
      <input type="hidden" name="op_id" value={opId} />
      <div className="field">
        <label htmlFor="exp-label">{E.spentOn}</label>
        <input id="exp-label" name="label" className="input" required maxLength={120} placeholder={E.spentOnPlaceholder} />
      </div>
      <div className="grid2">
        <div className="field">
          <label htmlFor="exp-amount">{t.money.amount.replace("{cur}", cur)}</label>
          <input id="exp-amount" name="amount" className="input num" inputMode="numeric" required autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="exp-method">{t.money.method}</label>
          <select id="exp-method" name="method" className="input" defaultValue="cash">
            {METHODS.map((m) => <option key={m} value={m}>{t.methods[m]}</option>)}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="exp-photo">{E.receipt}</label>
        <input id="exp-photo" name="photo" type="file" accept="image/*" className="input"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (chosen) URL.revokeObjectURL(chosen.url);
            setChosen(file ? { name: file.name, url: URL.createObjectURL(file) } : null);
          }} />
        {chosen && (
          <p className="note small" style={{ display: "flex", gap: "var(--s2)", alignItems: "center", margin: 0 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={chosen.url} alt="" width={48} height={48} style={{ objectFit: "cover", borderRadius: 6 }} />
            {E.photoChosen.replace("{name}", chosen.name)}
          </p>
        )}
      </div>
      <button className="btn btn-block" disabled={pending}>{uploading ? E.uploading : E.addSpending}</button>
    </form>
  );
}
