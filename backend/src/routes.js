import express from "express";
import multer from "multer";
import { config } from "./config.js";
import { login, requireAuth } from "./auth.js";
import { evidenceStore, audit, users } from "./store.js";
import { sha256Hex, canonicalJson } from "./services/crypto.js";
import { putEvidence, getEvidence, storageMode } from "./services/storage.js";
import { analyseEvidence } from "./services/analysis.js";
import * as chain from "./services/blockchain.js";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes } });
const r = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

// Which on-chain signing wallet each application role uses
const walletFor = (user) => user.role;

// ─────────────────────────── Auth ───────────────────────────
r.post("/auth/login", (req, res) => {
  const result = login(req.body?.username, req.body?.password);
  audit.log({ type: result ? "login" : "login_failed", user: req.body?.username, ip: req.ip });
  if (!result) return res.status(401).json({ error: "Invalid username or password" });
  res.json(result);
});

r.get("/auth/me", requireAuth(), (req, res) => res.json({ user: req.user }));

// ────────────────────────── System ──────────────────────────
r.get("/status", wrap(async (_req, res) => {
  res.json({ chain: await chain.chainStatus(), storage: storageMode(), evidence: evidenceStore.list().length });
}));

r.get("/stats", requireAuth(), wrap(async (_req, res) => {
  const list = evidenceStore.list();
  const byLevel = { low: 0, medium: 0, high: 0 };
  list.forEach((e) => byLevel[e.analysis?.level || "low"]++);
  res.json({
    total: list.length,
    cases: new Set(list.map((e) => e.caseId)).size,
    verifications: list.reduce((s, e) => s + (e.verifications || 0), 0),
    tamperAlerts: list.reduce((s, e) => s + (e.tamperAlerts || 0), 0),
    riskLevels: byLevel,
    chain: await chain.chainStatus(),
  });
}));

r.get("/audit", requireAuth("admin"), (_req, res) => res.json(audit.list(200)));
r.get("/users", requireAuth("admin"), (_req, res) => res.json(users.list()));

// ───────────────────────── Evidence ─────────────────────────
r.get("/evidence", requireAuth(), (req, res) => {
  const q = (req.query.q || "").toLowerCase();
  const list = evidenceStore.list().filter((e) =>
    !q || [e.evidenceId, e.caseId, e.title, e.originalName, e.uploaderName].join(" ").toLowerCase().includes(q));
  res.json(list.map(({ description, ...e }) => e));
});

r.post("/evidence", requireAuth("investigator"), upload.single("file"), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  const { caseId, title, description = "", location = "", clientLastModified, clientHash } = req.body;
  if (!caseId || !title) return res.status(400).json({ error: "Case ID and title are required" });

  const buf = req.file.buffer;
  const sha256 = sha256Hex(buf);

  // Browser computes the hash too; mismatch means the file changed in transit.
  if (clientHash && clientHash.toLowerCase() !== sha256) {
    return res.status(400).json({ error: "Upload corrupted in transit: client and server hashes differ", clientHash, serverHash: sha256 });
  }

  const existingId = await chain.findIdByHash(sha256);
  if (existingId) return res.status(409).json({ error: `This exact file is already registered as ${existingId}`, evidenceId: existingId });

  const analysis = await analyseEvidence(buf, {
    originalName: req.file.originalname, declaredMime: req.file.mimetype,
    clientLastModified: clientLastModified ? Number(clientLastModified) : undefined,
  });

  const stored = await putEvidence(buf);
  const evidenceId = evidenceStore.nextId();
  const uploadedAt = new Date().toISOString();

  // Off-chain metadata whose hash is anchored on-chain (detects later edits to the DB record)
  const metadata = {
    evidenceId, caseId, title, description, location,
    originalName: req.file.originalname, mimeType: req.file.mimetype, size: buf.length,
    uploader: req.user.username, uploaderName: req.user.name, uploadedAt,
  };
  const metadataHash = sha256Hex(Buffer.from(canonicalJson(metadata)));

  const tx = await chain.registerOnChain({
    evidenceId, sha256, cid: stored.cid, caseId, mimeType: req.file.mimetype, size: buf.length,
    metadataHash, uploaderName: req.user.name,
  }, walletFor(req.user));

  const rec = evidenceStore.add({
    ...metadata, sha256, metadataHash, cid: stored.cid, storage: stored.storage,
    txHash: tx.txHash, blockNumber: tx.blockNumber, analysis, verifications: 0, tamperAlerts: 0, lastVerified: null,
  });
  audit.log({ type: "evidence_registered", user: req.user.username, evidenceId, sha256, txHash: tx.txHash });
  res.status(201).json(rec);
}));

r.get("/evidence/:id", requireAuth(), wrap(async (req, res) => {
  const rec = evidenceStore.get(req.params.id);
  const onChain = await chain.getOnChain(req.params.id);
  if (!rec && !onChain) return res.status(404).json({ error: "Evidence not found" });
  const custody = onChain ? await chain.getCustody(req.params.id) : [];

  // Cross-check the off-chain record against the blockchain
  let consistency = null;
  if (rec && onChain) {
    const metadata = {
      evidenceId: rec.evidenceId, caseId: rec.caseId, title: rec.title, description: rec.description,
      location: rec.location, originalName: rec.originalName, mimeType: rec.mimeType, size: rec.size,
      uploader: rec.uploader, uploaderName: rec.uploaderName, uploadedAt: rec.uploadedAt,
    };
    const recomputed = sha256Hex(Buffer.from(canonicalJson(metadata)));
    consistency = {
      hashMatches: rec.sha256 === onChain.sha256,
      cidMatches: rec.cid === onChain.cid,
      metadataMatches: recomputed === onChain.metadataHash,
    };
    consistency.ok = consistency.hashMatches && consistency.cidMatches && consistency.metadataMatches;
  }
  res.json({ record: rec || null, onChain, custody, consistency });
}));

// Download: decrypt, re-hash and compare with chain before releasing the file
r.get("/evidence/:id/download", requireAuth(), wrap(async (req, res) => {
  const onChain = await chain.getOnChain(req.params.id);
  if (!onChain) return res.status(404).json({ error: "Evidence not found on-chain" });
  const rec = evidenceStore.get(req.params.id);
  let buf;
  try { buf = await getEvidence(onChain.cid); }
  catch (e) {
    await chain.recordCustody(req.params.id, "Accessed", req.user.name, `Download blocked: ${e.message}`, walletFor(req.user)).catch(() => {});
    return res.status(409).json({ error: e.message });
  }
  const intact = sha256Hex(buf) === onChain.sha256;
  await chain.recordCustody(req.params.id, "Accessed", req.user.name,
    `File downloaded (${intact ? "integrity OK" : "INTEGRITY FAILURE"})`, walletFor(req.user));
  audit.log({ type: "evidence_downloaded", user: req.user.username, evidenceId: req.params.id, intact });
  if (!intact) return res.status(409).json({ error: "Stored copy does not match on-chain hash — download blocked" });
  res.setHeader("Content-Type", onChain.fileType || "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(rec?.originalName || req.params.id)}"`);
  res.setHeader("X-Evidence-SHA256", onChain.sha256);
  res.send(buf);
}));

// Re-verify the copy held in storage (detects tampering of the vault/IPFS copy)
r.post("/evidence/:id/verify-stored", requireAuth(), wrap(async (req, res) => {
  const onChain = await chain.getOnChain(req.params.id);
  if (!onChain) return res.status(404).json({ error: "Evidence not found" });
  let hash, error = null;
  try { hash = sha256Hex(await getEvidence(onChain.cid)); }
  catch (e) { error = e.message; hash = "0x" + "0".repeat(63) + "1"; }
  const result = await chain.verifyAndRecord(req.params.id, hash, `${req.user.name} (stored copy check)`, walletFor(req.user));
  bumpCounters(req.params.id, result.matched);
  audit.log({ type: "stored_copy_verified", user: req.user.username, evidenceId: req.params.id, matched: result.matched });
  res.json({ ...result, computedHash: error ? null : hash, expectedHash: onChain.sha256, error });
}));

r.post("/evidence/:id/custody", requireAuth(), wrap(async (req, res) => {
  const { action = "Note", details } = req.body || {};
  if (!["Accessed", "Transferred", "Note"].includes(action)) return res.status(400).json({ error: "Invalid action" });
  if (!details) return res.status(400).json({ error: "Details are required" });
  const tx = await chain.recordCustody(req.params.id, action, req.user.name, details, walletFor(req.user));
  audit.log({ type: "custody_entry", user: req.user.username, evidenceId: req.params.id, action });
  res.json(tx);
}));

// ───────────────────────── Verification ─────────────────────────
// Submit a file (and optionally the evidence ID it claims to be).
r.post("/verify", requireAuth(), upload.single("file"), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  const hash = sha256Hex(req.file.buffer);
  let evidenceId = (req.body.evidenceId || "").trim();

  if (!evidenceId) {
    evidenceId = await chain.findIdByHash(hash);
    if (!evidenceId) {
      audit.log({ type: "verify_unknown", user: req.user.username, hash });
      return res.json({ status: "unregistered", matched: false, computedHash: hash,
        message: "No evidence with this fingerprint exists on the blockchain. Either it was never registered or it has been modified." });
    }
  }

  const onChain = await chain.getOnChain(evidenceId);
  if (!onChain) return res.status(404).json({ error: `Evidence ${evidenceId} is not registered on-chain` });

  const result = await chain.verifyAndRecord(evidenceId, hash, req.user.name, walletFor(req.user));
  bumpCounters(evidenceId, result.matched);

  const analysis = result.matched ? null : await analyseEvidence(req.file.buffer, {
    originalName: req.file.originalname, declaredMime: req.file.mimetype,
  });
  audit.log({ type: "verify", user: req.user.username, evidenceId, matched: result.matched });
  res.json({
    status: result.matched ? "authentic" : "tampered",
    matched: result.matched,
    evidenceId,
    computedHash: hash,
    expectedHash: onChain.sha256,
    registeredAt: onChain.timestamp,
    txHash: result.txHash,
    blockNumber: result.blockNumber,
    sizeSubmitted: req.file.size,
    sizeOriginal: onChain.fileSize,
    analysis,
  });
}));

function bumpCounters(id, matched) {
  const rec = evidenceStore.get(id);
  if (!rec) return;
  evidenceStore.update(id, {
    verifications: (rec.verifications || 0) + 1,
    tamperAlerts: (rec.tamperAlerts || 0) + (matched ? 0 : 1),
    lastVerified: { at: new Date().toISOString(), matched },
  });
}

export default r;
