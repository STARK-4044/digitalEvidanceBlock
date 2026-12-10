import express from "express";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { loadStore } from "./store.js";
import { initBlockchain, chainStatus } from "./services/blockchain.js";
import { storageMode } from "./services/storage.js";
import routes from "./routes.js";

loadStore();
const contract = initBlockchain();

const app = express();
app.disable("x-powered-by");
app.use(cors({ exposedHeaders: ["X-Evidence-SHA256", "Content-Disposition"] }));
app.use(express.json({ limit: "1mb" }));
app.use("/api", routes);

// Serve the built frontend if present (single-port production mode)
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "frontend", "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.use((err, _req, res, _next) => {
  const status = err.code === "LIMIT_FILE_SIZE" ? 413 : err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: err.message || "Server error" });
});

app.listen(config.port, async () => {
  const s = await chainStatus();
  console.log(`Evidence API on http://localhost:${config.port}`);
  console.log(`Contract ${contract.address} | chain ${s.connected ? `OK (chainId ${s.chainId}, block ${s.block})` : "NOT REACHABLE: " + s.error}`);
  console.log(`Storage: ${storageMode()}${config.ipfsApiUrl ? ` (${config.ipfsApiUrl})` : " (encrypted local vault)"}`);
});
