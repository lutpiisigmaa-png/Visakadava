/* Konfigurasi Kawakib Visa Operations v0.4 */
window.KH_CONFIG = {
  appName: "Kawakib Haramain — Visa Operations",
  storageKey: "kawakib_visa_ops_v04",
  version: "0.5.0",
  sources: {
    Hanif: { label: "Hanif", emoji: "🟢", colorClass: "source-hanif", hex: "#159b76" },
    Miftah: { label: "Miftah", emoji: "🔴", colorClass: "source-miftah", hex: "#d65b5b" },
    Dilan: { label: "Dilan", emoji: "🟡", colorClass: "source-dilan", hex: "#c99b27" },
    "Belum dipilih": { label: "Belum dipilih", emoji: "⚪", colorClass: "", hex: "#aab4ba" }
  },
  services: ["Long Stay", "Short Stay", "Visa + Hotel"],
  handlers: ["Tala", "Daleel"],
  airports: ["Madinah", "Jeddah", "Other"],
  statuses: {
    paid: { label: "Sudah dibayar", emoji: "💰" },
    recorded: { label: "Sudah dicatat", emoji: "📚" }
  },
  defaultDurations: { "Long Stay": 90, "Short Stay": 8, "Visa + Hotel": 30 }
};
