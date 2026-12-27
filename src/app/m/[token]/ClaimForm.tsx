"use client";
import { useState } from "react";
import type { Dict } from "@/i18n";
import { SubmitButton } from "@/components/SubmitButton";
import { MAX_SLIP_BYTES } from "@/lib/slip-photo";
import { SmsFill } from "./SmsFill";

type Method = "mtn_momo" | "orange_money" | "bank";

/** Shrink a phone photo to a small JPEG before sending (a slip only needs to be readable). */
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("photo"))), "image/jpeg", 0.7));
}

/** "Paid by MoMo or bank?": MoMo asks for the transaction ID, bank asks for what is on the deposit slip. */
export function ClaimForm({ s, methods, action, code, owing }: {
  s: Dict["me"]["claim"]; methods: Dict["methods"]; action: (f: FormData) => Promise<void>; code: string | null; owing: number;
}) {
  const [method, setMethod] = useState<Method>("mtn_momo");
  const [busy, setBusy] = useState(false);
  const [tooBig, setTooBig] = useState(false);
  const bank = method === "bank";

  // Swap the chosen photo for a small one, so the form itself stays a plain form.
  async function pick(input: HTMLInputElement) {
    setTooBig(false);
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const list = new DataTransfer();
      list.items.add(new File([await shrink(file)], "slip.jpg", { type: "image/jpeg" }));
      input.files = list.files;
    } catch {
      // this phone can't shrink it: keep the original if the server can take it
      if (file.size > MAX_SLIP_BYTES) {
        input.value = "";
        setTooBig(true);
      }
    }
    setBusy(false);
  }

  return (
    <form action={action} className="stack" onReset={() => setMethod("mtn_momo")}>
      <div className="field">
        <label htmlFor="claim-method">{s.method}</label>
        <select id="claim-method" name="method" className="input" defaultValue="mtn_momo" onChange={(e) => setMethod(e.target.value as Method)}>
          {(["mtn_momo", "orange_money", "bank"] as const).map((m) => <option key={m} value={m}>{m === "bank" ? s.bank.option : methods[m]}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="claim-amount">{s.amount}</label>
        <input id="claim-amount" name="amount" className="input num" inputMode="numeric" pattern="[0-9 ,.]*" required defaultValue={owing > 0 ? owing : undefined} />
      </div>
      {bank ? (
        <>
          {code && <p className="note small">{s.bank.codeTip.replace("{code}", code)}</p>}
          <div className="field">
            <label htmlFor="claim-ref">{s.bank.slip}</label>
            <span className="hint" id="claim-ref-hint">{s.bank.slipHint}</span>
            <input key="slip" id="claim-ref" name="reference" className="input" required minLength={4} maxLength={64} autoComplete="off" aria-describedby="claim-ref-hint" />
          </div>
          <div className="grid2">
            <div className="field">
              <label htmlFor="claim-date">{s.bank.date}</label>
              <input id="claim-date" name="paid_on" type="date" className="input" required />
            </div>
            <div className="field">
              <label htmlFor="claim-branch">{s.bank.branch}</label>
              <input id="claim-branch" name="branch" className="input" maxLength={80} autoComplete="off" />
            </div>
          </div>
          <div className="field">
            <label htmlFor="claim-photo">{s.bank.photo}</label>
            <span className="hint" id="claim-photo-hint">{s.bank.photoHint}</span>
            <input id="claim-photo" name="photo" type="file" accept="image/*" className="input" aria-describedby="claim-photo-hint" onChange={(e) => void pick(e.currentTarget)} />
            {tooBig && <p className="error small" role="alert" style={{ margin: 0 }}>{s.bank.photoTooBig}</p>}
          </div>
        </>
      ) : (
        <>
          <SmsFill s={s.sms} />
          <div className="field">
            <label htmlFor="claim-ref">{s.reference}</label>
            <span className="hint" id="claim-ref-hint">{s.referenceHint}</span>
            <input key="momo" id="claim-ref" name="reference" className="input" required minLength={4} maxLength={64} autoComplete="off" aria-describedby="claim-ref-hint" />
          </div>
        </>
      )}
      <SubmitButton disabled={busy}>{s.send}</SubmitButton>
    </form>
  );
}
