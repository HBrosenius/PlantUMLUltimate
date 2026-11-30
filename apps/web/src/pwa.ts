import { useCallback, useEffect, useRef, useState } from "react";

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface NavigatorWithStandalone extends Navigator {
  standalone?: boolean;
}

export const PWA_UPDATE_INTERVAL_MS = 5 * 60 * 1_000;

/**
 * Decides what a tab does when a new service worker takes control. Only the tab that asked for the
 * update reloads; `clients.claim()` hands the new worker every open tab, and reloading them all would
 * drop a user's open dialog, selection and scroll mid-edit without warning. The other tabs keep their
 * "Update available" action, which from then on reloads directly because nothing is left waiting.
 */
export function serviceWorkerUpdateController(reload: () => void) {
  let requested = false;
  let activatedElsewhere = false;
  return {
    /** The user accepted the update in this tab. */
    request(waiting: Pick<ServiceWorker, "postMessage"> | undefined): void {
      if (activatedElsewhere) {
        reload();
        return;
      }
      if (!waiting) return;
      requested = true;
      waiting.postMessage("SKIP_WAITING");
    },
    /** A worker took control; `wasControlled` is false on the very first install, which needs no reload. */
    controllerChanged(wasControlled: boolean): "first-install" | "reloaded" | "deferred" {
      if (!wasControlled) return "first-install";
      if (requested) {
        reload();
        return "reloaded";
      }
      activatedElsewhere = true;
      return "deferred";
    },
    get activatedElsewhere() {
      return activatedElsewhere;
    },
  };
}

export function watchForServiceWorkerUpdates(
  registration: Pick<ServiceWorkerRegistration, "update">,
  intervalMs = PWA_UPDATE_INTERVAL_MS,
) {
  let checking = false;
  const check = () => {
    if (checking || !navigator.onLine || document.visibilityState !== "visible") return;
    checking = true;
    void registration
      .update()
      .catch(() => undefined)
      .finally(() => {
        checking = false;
      });
  };
  const checkWhenVisible = () => {
    if (document.visibilityState === "visible") check();
  };
  const interval = window.setInterval(check, intervalMs);
  window.addEventListener("focus", check);
  window.addEventListener("online", check);
  document.addEventListener("visibilitychange", checkWhenVisible);
  check();
  return () => {
    window.clearInterval(interval);
    window.removeEventListener("focus", check);
    window.removeEventListener("online", check);
    document.removeEventListener("visibilitychange", checkWhenVisible);
  };
}

export function isInstalledDisplayMode(
  matchesStandalone = window.matchMedia("(display-mode: standalone)").matches,
  navigatorStandalone = Boolean((navigator as NavigatorWithStandalone).standalone),
) {
  return matchesStandalone || navigatorStandalone;
}

export function usePwa(startupReady = true) {
  const [ready, setReady] = useState(startupReady);
  useEffect(() => {
    if (startupReady) setReady(true);
  }, [startupReady]);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent>();
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker>();
  const [activatedElsewhere, setActivatedElsewhere] = useState(false);
  const updates = useRef(serviceWorkerUpdateController(() => window.location.reload()));
  const installed = isInstalledDisplayMode();

  useEffect(() => {
    let stopUpdateChecks: (() => void) | undefined;
    let registrationTimer: number | undefined;
    let disposed = false;
    const connected = () => setOnline(true);
    const disconnected = () => setOnline(false);
    const beforeInstall = (event: Event) => {
      event.preventDefault();
      if (isInstalledDisplayMode()) return;
      setInstallPrompt(event as InstallPromptEvent);
    };
    const installedApp = () => setInstallPrompt(undefined);
    window.addEventListener("online", connected);
    window.addEventListener("offline", disconnected);
    window.addEventListener("beforeinstallprompt", beforeInstall);
    window.addEventListener("appinstalled", installedApp);

    if (ready && import.meta.env.PROD && "serviceWorker" in navigator) {
      const register = async () => {
        const registration = await navigator.serviceWorker.register("/service-worker.js", { updateViaCache: "none" });
        if (disposed) return;
        if (registration.waiting) setWaitingWorker(registration.waiting);
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          worker?.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) setWaitingWorker(worker);
          });
        });
        stopUpdateChecks = watchForServiceWorkerUpdates(registration);
      };
      // Give the current editor/preview its first turn before the worker precaches optional assets.
      registrationTimer = window.setTimeout(() => {
        if (!disposed) void register().catch(() => undefined);
      }, 150);
    }

    return () => {
      disposed = true;
      window.clearTimeout(registrationTimer);
      stopUpdateChecks?.();
      window.removeEventListener("online", connected);
      window.removeEventListener("offline", disconnected);
      window.removeEventListener("beforeinstallprompt", beforeInstall);
      window.removeEventListener("appinstalled", installedApp);
    };
  }, [ready]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let controlled = Boolean(navigator.serviceWorker.controller);
    const controllerChanged = () => {
      if (updates.current.controllerChanged(controlled) === "deferred") setActivatedElsewhere(true);
      controlled = true;
    };
    navigator.serviceWorker.addEventListener("controllerchange", controllerChanged);
    return () => navigator.serviceWorker.removeEventListener("controllerchange", controllerChanged);
  }, []);

  const install = useCallback(async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(undefined);
  }, [installPrompt]);

  const update = useCallback(() => updates.current.request(waitingWorker), [waitingWorker]);

  return {
    online,
    canInstall: !installed && Boolean(installPrompt),
    updateAvailable: Boolean(waitingWorker) || activatedElsewhere,
    install,
    update,
  };
}
