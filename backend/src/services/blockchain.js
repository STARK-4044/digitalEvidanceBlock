import fs from "node:fs";
import { ethers } from "ethers";
import { config } from "../config.js";

const ACTIONS = ["Registered", "Verified", "TamperDetected", "Accessed", "Transferred", "Note"];
const ACTION_INDEX = Object.fromEntries(ACTIONS.map((a, i) => [a, i]));

let provider, contracts = {}, info = null;

export function initBlockchain() {
  if (!fs.existsSync(config.contractFile)) {
    throw new Error(`Contract not deployed. Run "npm run deploy" in /blockchain first (missing ${config.contractFile}).`);
  }
  info = JSON.parse(fs.readFileSync(config.contractFile, "utf8"));
  provider = new ethers.JsonRpcProvider(config.rpcUrl);
  for (const [role, pk] of Object.entries(config.walletKeys)) {
    // NonceManager avoids nonce clashes when several requests send transactions at once
    const signer = new ethers.NonceManager(new ethers.Wallet(pk, provider));
    contracts[role] = new ethers.Contract(info.address, info.abi, signer);
  }
  return info;
}

const c = (role = "viewer") => contracts[role] || contracts.viewer;

export async function chainStatus() {
  try {
    const [net, block] = await Promise.all([provider.getNetwork(), provider.getBlockNumber()]);
    const count = await c().evidenceCount();
    return { connected: true, chainId: Number(net.chainId), block, contract: info.address, onChainEvidence: Number(count) };
  } catch (e) {
    return { connected: false, error: e.shortMessage || e.message, contract: info?.address };
  }
}

function reason(e) {
  return e?.revert?.args?.[0] || e?.reason || e?.shortMessage || e?.message || "Blockchain error";
}

export async function registerOnChain(rec, role) {
  try {
    const tx = await c(role).registerEvidence(
      rec.evidenceId, rec.sha256, rec.cid, rec.caseId, rec.mimeType, rec.size, rec.metadataHash, rec.uploaderName
    );
    const receipt = await tx.wait();
    return { txHash: receipt.hash, blockNumber: receipt.blockNumber };
  } catch (e) {
    throw new Error(reason(e));
  }
}

export async function getOnChain(evidenceId) {
  try {
    const e = await c().getEvidence(evidenceId);
    return {
      evidenceId: e.evidenceId, sha256: e.sha256Hash, cid: e.cid, caseId: e.caseId, fileType: e.fileType,
      fileSize: Number(e.fileSize), metadataHash: e.metadataHash, uploader: e.uploader,
      uploaderName: e.uploaderName, timestamp: new Date(Number(e.timestamp) * 1000).toISOString(),
    };
  } catch (e) {
    if (reason(e).includes("unknown evidence")) return null;
    throw new Error(reason(e));
  }
}

export async function getCustody(evidenceId) {
  const log = await c().getCustodyLog(evidenceId);
  return log.map((x) => ({
    action: ACTIONS[Number(x.action)], actor: x.actor, actorName: x.actorName, details: x.details,
    timestamp: new Date(Number(x.timestamp) * 1000).toISOString(),
  }));
}

export async function findIdByHash(hash) {
  const id = await c().findByHash(hash);
  return id || null;
}

export async function verifyAndRecord(evidenceId, hash, verifierName, role) {
  try {
    const matched = await c(role).checkHash(evidenceId, hash); // read result first (free)
    const tx = await c(role).verifyAndRecord(evidenceId, hash, verifierName);
    const receipt = await tx.wait();
    return { matched, txHash: receipt.hash, blockNumber: receipt.blockNumber };
  } catch (e) {
    throw new Error(reason(e));
  }
}

export async function recordCustody(evidenceId, action, actorName, details, role) {
  try {
    const tx = await c(role).recordCustody(evidenceId, ACTION_INDEX[action], actorName, details);
    const receipt = await tx.wait();
    return { txHash: receipt.hash };
  } catch (e) {
    throw new Error(reason(e));
  }
}
