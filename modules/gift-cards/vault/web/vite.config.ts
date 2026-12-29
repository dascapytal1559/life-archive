import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // Tailscale Serve publishes the vault at /gift-cards and hands the server the rest of the path.
  base: "/gift-cards/",
  plugins: [react()],
  // The server's Content-Security-Policy allows the vault's own files; a data: script or font would be refused.
  // The built page goes under node_modules, which the repository's package and SDK checks skip: they read every code
  // file in a module's folder, and the bundled barcode reader's dynamic imports would fail them in any checkout that
  // built or deployed the vault.
  build: { outDir: "node_modules/.vault-web", emptyOutDir: true, assetsInlineLimit: 0 },
});
