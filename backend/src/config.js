import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Hardhat's well-known dev accounts #0–#2. NEVER use these on a real network.
const HARDHAT_KEYS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", // admin
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", // investigator
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a", // viewer
];

export const config = {
  port: Number(process.env.PORT || 4000),
  jwtSecret: process.env.JWT_SECRET || "dev-only-change-me",
  rpcUrl: process.env.RPC_URL || "http://127.0.0.1:8545",
  contractFile: path.join(root, "src", "contract", "EvidenceRegistry.json"),
  dataDir: path.join(root, "data"),
  storageDir: path.join(root, "data", "vault"),
  // 32-byte hex key for AES-256-GCM encryption of evidence at rest
  encryptionKey: process.env.ENCRYPTION_KEY || "0".repeat(63) + "1",
  // Set to a Kubo (go-ipfs) API, e.g. http://127.0.0.1:5001, to store on IPFS
  ipfsApiUrl: process.env.IPFS_API_URL || "",
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB || 100) * 1024 * 1024,
  // One signing wallet per application role
  walletKeys: {
    admin: process.env.ADMIN_PRIVATE_KEY || HARDHAT_KEYS[0],
    investigator: process.env.INVESTIGATOR_PRIVATE_KEY || HARDHAT_KEYS[1],
    viewer: process.env.VIEWER_PRIVATE_KEY || HARDHAT_KEYS[2],
  },
};
