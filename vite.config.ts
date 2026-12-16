import { defineConfig, loadEnv } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import path from "node:path"
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "turnoya-local-api",
      configureServer(server) {
        Object.assign(process.env, loadEnv(mode, process.cwd(), ""))
        server.middlewares.use("/api", async (req, res) => {
          try {
            const { default: handler } =
              await server.ssrLoadModule("/api/index.ts")
            await handler(req, res)
          } catch {
            res.statusCode = 503
            res.setHeader("Content-Type", "application/json")
            res.end(
              JSON.stringify({
                error: "UNAVAILABLE",
                message: "El servidor no està disponible.",
              }),
            )
          }
        })
      },
    },
  ],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    watch: { usePolling: true },
  },
  preview: { host: "127.0.0.1", port: 5173, strictPort: true },
}))
