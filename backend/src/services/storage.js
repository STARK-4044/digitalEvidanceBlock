// Evidence storage. Files are always encrypted (AES-256-GCM) before leaving the server.
//  - If IPFS_API_URL is set, the encrypted blob is added to IPFS and the real CID is returned.
//  - Otherwise it is kept in a local content-addressed vault (data/vault/<sha256-of-blob>).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "../config.js";
import { encrypt, decrypt } from "./crypto.js";

export const storageMode = () => (config.ipfsApiUrl ? "ipfs" : "local");

export async function putEvidence(plainBuffer) {
  const blob = encrypt(plainBuffer);
  if (config.ipfsApiUrl) {
    const form = new FormData();
    form.append("file", new Blob([blob]), "evidence.bin");
    const res = await fetch(`${config.ipfsApiUrl}/api/v0/add?pin=true&cid-version=1`, { method: "POST", body: form });
    if (!res.ok) throw new Error(`IPFS add failed: ${res.status} ${await res.text()}`);
    const { Hash } = await res.json();
    return { cid: Hash, storage: "ipfs", storedBytes: blob.length };
  }
  const addr = crypto.createHash("sha256").update(blob).digest("hex");
  fs.writeFileSync(path.join(config.storageDir, addr), blob);
  return { cid: `local:${addr}`, storage: "local", storedBytes: blob.length };
}

export async function getEvidence(cid) {
  let blob;
  if (cid.startsWith("local:")) {
    const file = path.join(config.storageDir, cid.slice(6));
    if (!fs.existsSync(file)) throw new Error("Stored evidence file not found");
    blob = fs.readFileSync(file);
  } else {
    if (!config.ipfsApiUrl) throw new Error("IPFS_API_URL not configured");
    const res = await fetch(`${config.ipfsApiUrl}/api/v0/cat?arg=${encodeURIComponent(cid)}`, { method: "POST" });
    if (!res.ok) throw new Error(`IPFS cat failed: ${res.status}`);
    blob = Buffer.from(await res.arrayBuffer());
  }
  try {
    return decrypt(blob); // GCM auth tag fails if even one byte of the stored blob changed
  } catch {
    throw new Error("Encrypted copy failed authentication — the stored file has been altered");
  }
}
