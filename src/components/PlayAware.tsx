"use client";
import { useEffect, useState } from "react";
import { detectPlayApp } from "@/lib/play";

/**
 * Shows `web` in a browser and `play` inside the Play Store app, where Google's billing rules
 * don't allow pointing people to other ways of paying. Nothing shows until the check has run,
 * so the payment details never flash inside the app (`pending` shows meanwhile, if given).
 */
export function PlayAware({ web, play, pending = null }: { web: React.ReactNode; play: React.ReactNode; pending?: React.ReactNode }) {
  const [inPlay, setInPlay] = useState<boolean | null>(null);
  useEffect(() => {
    let store: Storage | null = null;
    try { store = window.sessionStorage; } catch {}
    setInPlay(detectPlayApp(document.referrer, store));
  }, []);
  if (inPlay === null) return <>{pending}</>;
  return <>{inPlay ? play : web}</>;
}
