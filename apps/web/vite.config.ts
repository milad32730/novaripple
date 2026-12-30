import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const base = process.env.NOVARIPPLE_BASE ?? "/novaripple/";

export default defineConfig({
  base,
  plugins: [
    react(),
    {
      name: "novaripple-csp",
      transformIndexHtml(html, ctx) {
        if (ctx.server) return html;
        const csp =
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'";
        return html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`);
      },
    },
  ],
  worker: {
    format: "es",
  },
  build: {
    sourcemap: true,
    target: "es2022",
  },
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
  },
});
