import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import path from "node:path"

export default defineConfig({
  base: "/island-creek-hoa-app/",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  build: {
    rollupOptions: {
      input: {
        index: path.resolve(__dirname, "index.html"),
        directory: path.resolve(__dirname, "directory.html"),
        rollCall: path.resolve(__dirname, "roll-call.html"),
        proxy: path.resolve(__dirname, "proxy.html"),
        settings: path.resolve(__dirname, "settings.html"),
        projects: path.resolve(__dirname, "projects.html"),
        bid: path.resolve(__dirname, "bid.html"),
        library: path.resolve(__dirname, "library.html"),
        members: path.resolve(__dirname, "members.html"),
        codes: path.resolve(__dirname, "codes.html"),
        contractors: path.resolve(__dirname, "contractors.html"),
        myHouse: path.resolve(__dirname, "my-house.html"),
      },
    },
  },
})
