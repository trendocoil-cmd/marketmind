"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, Download, Smartphone } from "lucide-react";
import type { Messages } from "@/i18n/messages";
import { removePushAction, savePushAction, testPushAction } from "../actions";

type T = Messages<"settings">["notifications"]["push"];
type State = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on";
interface InstallPrompt extends Event { prompt: () => Promise<void> }

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

/** Turns phone / computer notifications on for this device, and offers installing the app. */
export function PushCard({ t, publicKey }: { t: T; publicKey: string | null }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [install, setInstall] = useState<InstallPrompt | null>(null);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallPrompt);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    (async () => {
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!supported) return setState(isIos() && !standalone() ? "ios-install" : "unsupported");
      if (!publicKey) return setState("unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setState(sub && Notification.permission === "granted" ? "on" : "off");
    })().catch(() => setState("unsupported"));
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, [publicKey]);

  async function enable() {
    if (!publicKey) return;
    setBusy(true);
    setMsg(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const res = await savePushAction({ sub: { endpoint: json.endpoint, keys: json.keys }, ua: navigator.userAgent.slice(0, 300) });
      if (res && "error" in res && res.error) throw new Error(res.error);
      setState("on");
    } catch {
      setMsg(t.error);
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await removePushAction({ endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setState("off");
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    const res = await testPushAction({ title: t.testTitle, body: t.testBody });
    setMsg(res && "error" in res && res.error ? t.error : t.testSent);
    setBusy(false);
  }

  const btn = "inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition disabled:opacity-60";
  return (
    <section className="flex flex-col gap-4 rounded-3xl border border-border bg-surface p-6 shadow-soft">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand"><Smartphone className="size-5" /></span>
        <div>
          <h2 className="text-lg font-semibold">{t.title}</h2>
          <p className="mt-1 text-sm text-muted">{t.subtitle}</p>
        </div>
      </div>

      {state === "ios-install" && (
        <div className="rounded-2xl bg-surface-muted p-4 text-sm">
          <p className="font-semibold">{t.iosTitle}</p>
          <p className="mt-2 leading-relaxed text-muted">{t.iosSteps}</p>
        </div>
      )}
      {state === "unsupported" && <p className="text-sm text-muted">{t.unsupported}</p>}
      {state === "denied" && <p className="text-sm text-danger">{t.denied}</p>}

      <div className="flex flex-wrap gap-2">
        {state === "off" && (
          <button type="button" onClick={enable} disabled={busy} className={`${btn} bg-brand text-white hover:brightness-110`}>
            <Bell className="size-4" /> {t.enable}
          </button>
        )}
        {state === "on" && (
          <>
            <span className={`${btn} bg-emerald-50 text-emerald-700`}>{t.enabled}</span>
            <button type="button" onClick={test} disabled={busy} className={`${btn} border border-border hover:bg-surface-muted`}>{t.test}</button>
            <button type="button" onClick={disable} disabled={busy} className={`${btn} text-muted hover:bg-surface-muted`}>
              <BellOff className="size-4" /> {t.disable}
            </button>
          </>
        )}
        {install && (
          <button type="button" onClick={() => install.prompt().then(() => setInstall(null))} className={`${btn} border border-border hover:bg-surface-muted`}>
            <Download className="size-4" /> {t.install}
          </button>
        )}
      </div>
      {msg && <p className="text-sm text-muted" role="status">{msg}</p>}
    </section>
  );
}
