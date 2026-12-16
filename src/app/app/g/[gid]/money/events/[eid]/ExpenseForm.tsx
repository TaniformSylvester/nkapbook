"use client";
import { startTransition, useActionState, useRef, useState } from "react";
import type { Dict } from "@/i18n";
import type { ActionResult } from "@/lib/actions";
import { METHODS } from "@/lib/offline/types";
import { supabaseBrowser } from "@/lib/supabase/browser";

/** Decode a photo. createImageBitmap fails on some phones (very large or unusual photos), so fall back to <img>. */
async function decode(file: File): Promise<{ src: CanvasImageSource; width: number; height: number; done: () => void }> {
  try {
    const bmp = await createImageBitmap(file);
    return { src: bmp, width: bmp.width, height: bmp.height, done: () => bmp.close() };
  } catch {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode();
    return { src: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  }
}

/** Shrink a phone photo to a small JPEG before sending (receipts only need to be readable). */
async function shrink(file: File): Promise<Blob> {
  const img = await decode(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext("2d")!.drawImage(img.src, 0, 0, canvas.width, canvas.height);
    return await new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("photo"))), "image/jpeg", 0.72));
  } finally {
    img.done();
  }
}

export function ExpenseForm({ t, gid, eid, cur, action, prefix = "exp", defaultLabel, defaultAmount, planItemId, submit }: {
  t: Pick<Dict, "events" | "errors" | "money" | "methods">; gid: string; eid: string; cur: string;
  action: (p: ActionResult, f: FormData) => Promise<ActionResult>;
  /** for several forms on one page (one per planned item) */
  prefix?: string; defaultLabel?: string; defaultAmount?: number; planItemId?: string; submit?: string;
}) {
  const E = t.events;
  const form = useRef<HTMLFormElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const picked = useRef(false); // a photo was chosen: never save the line silently without it
  const [photoError, setPhotoError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [chosen, setChosen] = useState<{ name: string; url: string } | null>(null);
  const [opId, setOpId] = useState(() => crypto.randomUUID());
  const [state, run, pending] = useActionState<ActionResult, FormData>(async (prev, fd) => {
    setPhotoError(false);
    // Read the photo from the picker itself; some phones leave it out of the form data.
    const fromForm = fd.get("photo");
    fd.delete("photo");
    const file = fileInput.current?.files?.[0] ?? (fromForm instanceof File ? fromForm : null);
    if (picked.current && (!file || file.size === 0)) {
      setPhotoError(true);
      return prev;
    }
    if (file && file.size > 0) {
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
      picked.current = false;
      setChosen(null);
      setOpId(crypto.randomUUID());
    }
    return r;
  }, null);

  return (
    <form ref={form} className="stack" onSubmit={(e) => {
      // Not the `action` prop: React would empty the form after every try, even when the photo failed.
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      startTransition(() => run(fd));
    }}>
      {state?.error && <p className="error" role="alert">{t.errors[state.error]}</p>}
      {photoError && <p className="error" role="alert">{E.photoFailed}</p>}
      <input type="hidden" name="op_id" value={opId} />
      {planItemId && <input type="hidden" name="plan_item_id" value={planItemId} />}
      <div className="field">
        <label htmlFor={`${prefix}-label`}>{E.spentOn}</label>
        <input id={`${prefix}-label`} name="label" className="input" required maxLength={120} placeholder={E.spentOnPlaceholder} defaultValue={defaultLabel} />
      </div>
      <div className="grid2">
        <div className="field">
          <label htmlFor={`${prefix}-amount`}>{t.money.amount.replace("{cur}", cur)}</label>
          <input id={`${prefix}-amount`} name="amount" className="input num" inputMode="numeric" required autoComplete="off" defaultValue={defaultAmount || undefined} />
        </div>
        <div className="field">
          <label htmlFor={`${prefix}-method`}>{t.money.method}</label>
          <select id={`${prefix}-method`} name="method" className="input" defaultValue="cash">
            {METHODS.map((m) => <option key={m} value={m}>{t.methods[m]}</option>)}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${prefix}-photo`}>{E.receipt}</label>
        <input ref={fileInput} id={`${prefix}-photo`} name="photo" type="file" accept="image/*" className="input"
          onChange={(e) => {
            const file = e.target.files?.[0];
            picked.current = Boolean(file);
            if (chosen) URL.revokeObjectURL(chosen.url);
            setChosen(file ? { name: file.name, url: URL.createObjectURL(file) } : null);
          }} />
        {chosen && (
          <p className="note small" style={{ display: "flex", gap: "var(--s2)", alignItems: "center", margin: 0 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={chosen.url} alt="" width={48} height={48} style={{ objectFit: "cover", borderRadius: 6 }} />
            <span style={{ flex: 1 }}>{E.photoChosen.replace("{name}", chosen.name)}</span>
            <button type="button" className="btn-link small" onClick={() => {
              URL.revokeObjectURL(chosen.url);
              if (fileInput.current) fileInput.current.value = "";
              picked.current = false;
              setChosen(null);
              setPhotoError(false);
            }}>{E.remove}</button>
          </p>
        )}
      </div>
      <button className="btn btn-block" disabled={pending}>{uploading ? E.uploading : submit ?? E.addSpending}</button>
    </form>
  );
}
