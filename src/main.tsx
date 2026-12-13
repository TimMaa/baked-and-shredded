import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import "./index.css";
import App from "./App";

// Exempt our IndexedDB from automatic eviction. Chrome decides silently (an installed PWA usually qualifies).
void navigator.storage?.persist?.();

declare global {
  interface Window { showCrash?: (text: string) => void }
}
document.documentElement.dataset.version = `v${import.meta.env.VITE_APP_VERSION}`;

createRoot(document.getElementById("root")!, {
  // Crash screen from index.html instead of a blank page.
  onUncaughtError: (error) => window.showCrash?.(error instanceof Error ? error.stack ?? error.message : String(error)),
}).render(
  <StrictMode>
    <App />
  </StrictMode>
);
