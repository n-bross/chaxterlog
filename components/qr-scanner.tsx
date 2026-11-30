"use client";
import { useEffect, useRef, useState } from "react";
import { Modal } from "./interior/modal";
import { signInWithQr, tokenFromQr } from "@/lib/qr-login";
import { errorMessage } from "@/lib/errors";

const OVERLAY = { starting: "Kamera wird gestartet …", "signing-in": "Anmelden …", error: "Gestoppt" } as const;

// Reads the login QR code with this device's camera, so the session lands in the same app or browser
// that is used for counting (a code scanned with the camera app may open a different browser).
export default function QrScanner({ open, onClose }: { open: boolean; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"starting" | "scanning" | "signing-in" | "error">("starting");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    // `cancelled`: this dialog session ended (closed or reopened). `stopped`: the camera was released.
    let stream: MediaStream | null = null, frame = 0, stopped = false, cancelled = false;
    const stopCamera = () => { stopped = true; cancelAnimationFrame(frame); stream?.getTracks().forEach((track) => track.stop()); };
    const fail = (message: string) => { stopCamera(); if (!cancelled) { setError(message); setState("error"); } };
    setState("starting"); setError("");
    (async () => {
      try {
        const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        if (!context) return fail("Der QR-Code kann in diesem Browser nicht gelesen werden.");
        const canvas = context.canvas;
        const { default: jsQR } = await import("jsqr");
        if (stopped) return;
        const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        stream = media;
        if (stopped || !video.current) return stopCamera();
        video.current.srcObject = media;
        await video.current.play();
        if (stopped) return;
        setState("scanning");
        let lastTime = -1;
        const scan = () => {
          if (stopped || !video.current) return;
          const { videoWidth: width, videoHeight: height, currentTime } = video.current;
          // Decode only new video frames; resizing the canvas clears and reallocates it.
          if (width && height && currentTime !== lastTime) {
            lastTime = currentTime;
            if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
            context.drawImage(video.current, 0, 0, width, height);
            const code = jsQR(context.getImageData(0, 0, width, height).data, width, height, { inversionAttempts: "dontInvert" });
            const token = code ? tokenFromQr(code.data) : null;
            if (token) {
              stopCamera();
              setState("signing-in");
              // A sign-in that already started still completes the redirect; only a late failure is ignored.
              signInWithQr(token).then(() => window.location.assign("/"), (err) => { if (!cancelled) { setError(errorMessage(err, "Anmeldung fehlgeschlagen.")); setState("error"); } });
              return;
            }
          }
          frame = requestAnimationFrame(tick);
        };
        const tick = () => { try { scan(); } catch { fail("Der QR-Code konnte nicht gelesen werden. Bitte erneut versuchen."); } };
        tick();
      } catch (err) {
        fail((err as Error)?.name === "NotAllowedError" ? "Kein Zugriff auf die Kamera. Bitte in den Browser-Einstellungen erlauben." : "Die Kamera konnte nicht gestartet werden.");
      }
    })();
    return () => { cancelled = true; stopCamera(); };
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} title="Mit QR-Code anmelden" description="Halte deinen Anmelde-QR-Code vor die Kamera." maxWidth={420} className="interior-modal">
      <div className="qr-scanner">
        <div className="qr-viewport" data-state={state}>
          <video ref={video} playsInline muted aria-label="Kamerabild" />
          <span className="qr-frame" aria-hidden="true" />
          {state !== "scanning" && <span className="qr-overlay" role="status">{OVERLAY[state]}</span>}
        </div>
        {error && <p role="alert" className="error-message">{error}</p>}
        <p className="muted">Den QR-Code erstellt jeder Mitarbeiter selbst unter „Konto“.</p>
      </div>
    </Modal>
  );
}
