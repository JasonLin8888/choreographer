import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from "vite";
import react from "@vitejs/plugin-react";
import type { IncomingMessage, ServerResponse } from "node:http";

// In development, run the server's Vercel functions (api/auth/*.js, and api/assistant.js) inside Vite's dev server, so signing in
// works on localhost without Vercel. Each function file exports GET or POST taking a web Request.
function devApi(): Plugin {
  return {
    name: "dev-api",
    configureServer(server: ViteDevServer) {
      Object.assign(process.env, loadEnv(server.config.mode, process.cwd(), ""));
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
        const match = url.pathname.match(/^\/api\/(auth\/\w+|assistant)$/);
        if (!match) return next();
        try {
          const mod = await server.ssrLoadModule(`/api/${match[1]}.js`);
          const handler = mod[req.method ?? "GET"] as ((r: Request) => Promise<Response>) | undefined;
          if (!handler) {
            res.statusCode = 405;
            return res.end();
          }
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
          const request = new Request(url, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
          const response = await handler(request);
          res.statusCode = response.status;
          const error = response.headers.get("location")?.match(/signin_error=([^&#]*)/)?.[1];
          server.config.logger.info(`[sign-in server] ${req.method} ${url.pathname} → ${response.status}${error ? ` (${decodeURIComponent(error)})` : ""}`, { timestamp: true });
          response.headers.forEach((v, k) => k !== "set-cookie" && res.setHeader(k, v));
          const cookies = response.headers.getSetCookie();
          if (cookies.length) res.setHeader("Set-Cookie", cookies);
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (e) {
          if ((e as Error).message?.includes("Failed to load url")) return next();
          res.statusCode = 500;
          res.end(String(e));
        }
      });
    },
  };
}

// ffmpeg.wasm (the final edit's MP4 export) starts its own worker, which Vite's dependency prebundling would break.
export default defineConfig({ plugins: [react(), devApi()], optimizeDeps: { exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"] } });
