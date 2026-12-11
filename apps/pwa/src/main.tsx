import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./design-system.css";

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register("/sw.js").catch(() => undefined);
}
createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
