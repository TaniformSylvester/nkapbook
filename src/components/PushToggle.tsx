"use client";
import { useEffect, useState } from "react";
import type { Dict } from "@/i18n";
import { removePush, savePush, testPush } from "@/app/app/push-actions";

type State = "loading" | "unsupported" | "ios-install" | "blocked" | "off" | "on" | "busy";

const toKey = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** Turns phone alerts on or off for this phone, for the signed-in official. */
export function PushToggle({ publicKey, gid, lang, t }: { publicKey: string; gid: string; lang: string; t: Dict["push"] }) {
  const [state, setState] = useState<State>("loading");
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState(ios && !standalone ? "ios-install" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") return setState("blocked");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) await savePush(sub.toJSON()); // keep the server copy up to date
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function turnOn() {
    setState("busy");
    setNote(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "blocked" : "off");
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) }));
      setState((await savePush(sub.toJSON())) ? "on" : "off");
    } catch {
      setNote(t.failed);
      setState("off");
    }
  }

  async function turnOff() {
    setState("busy");
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await removePush(sub.endpoint);
      await sub.unsubscribe();
    }
    setState("off");
  }

  async function test() {
    setNote(null);
    const n = await testPush(gid, lang);
    setNote(n > 0 ? t.testSent : t.failed);
  }

  return (
    <div className="stack">
      {state === "on" && <p className="note small" style={{ margin: 0 }}>{t.on}</p>}
      {state === "unsupported" && <p className="small muted" style={{ margin: 0 }}>{t.unsupported}</p>}
      {state === "ios-install" && <p className="small muted" style={{ margin: 0 }}>{t.iosInstall}</p>}
      {state === "blocked" && <p className="small muted" style={{ margin: 0 }}>{t.blocked}</p>}
      {(state === "off" || state === "busy" || state === "loading") && (
        <button className="btn btn-block" onClick={turnOn} disabled={state !== "off"}>{t.turnOn}</button>
      )}
      {state === "on" && (
        <div className="grid2">
          <button className="btn btn-ghost btn-block" onClick={test}>{t.test}</button>
          <button className="btn btn-ghost btn-block" onClick={turnOff}>{t.turnOff}</button>
        </div>
      )}
      {note && <p className="small" role="status" style={{ margin: 0 }}>{note}</p>}
    </div>
  );
}
