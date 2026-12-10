# EvidenceChain: Smart Digital Evidence Integrity Verification System

EvidenceChain is a full-stack system for proving that a piece of digital evidence (an image, video, audio file, document or system log) has not been altered since it was collected.

| Layer | Technology | Role |
|---|---|---|
| Smart contract | Solidity 0.8.24, Hardhat | Stores each file's SHA-256 fingerprint, storage CID, metadata hash and an append-only chain-of-custody log. Uses role-based access (Admin / Investigator / Viewer). |
| Backend API | Node.js, Express, ethers v6 | Handles hashing, AES-256-GCM encryption, IPFS or local vault storage, blockchain transactions, verification, risk analysis, JWT auth and the audit log. |
| Frontend | React + Vite | Has screens for login, the dashboard, registering evidence, verifying evidence, the evidence record with custody timeline, and the admin audit log. |
| Risk analysis | Explainable rule engine | Inspects metadata and file structure and gives an integrity risk score from 0 to 100, with the reason for every point. |

---

## 1. Architecture

```mermaid
flowchart LR
    U[Investigator / Auditor<br/>React UI] -- "file + case info<br/>(browser SHA-256)" --> API[Express API]
    API -- "SHA-256" --> H((Hash))
    API -- "AES-256-GCM encrypt" --> S[(IPFS / encrypted<br/>local vault)]
    API -- "risk analysis" --> AI[Risk engine]
    API -- "registerEvidence(hash, CID, metaHash)" --> SC[[EvidenceRegistry<br/>smart contract]]
    SC -- "custody log + events" --> API
    API -- "metadata index" --> DB[(db.json)]
```

### Registration flow
1. The browser computes the SHA-256 hash with Web Crypto, so the user sees the fingerprint before anything is sent.
2. The server recomputes the SHA-256 hash. If it differs from the browser's hash, the file was corrupted in transit and the upload is rejected.
3. The contract is checked for an identical file that was already registered (duplicate detection).
4. The risk engine analyses the file.
5. The file is encrypted with AES-256-GCM and stored on IPFS (if `IPFS_API_URL` is set) or in the local content-addressed vault.
6. A canonical JSON of the case metadata is hashed into `metadataHash`.
7. `registerEvidence()` writes the file hash, CID, metadata hash, uploader and block timestamp on-chain, together with the first custody entry.

### Verification flow
1. The submitted file is re-hashed.
2. If an Evidence ID is given, the hash is compared with that ID's on-chain hash. Otherwise the file is looked up by its hash.
3. `verifyAndRecord()` writes **Verified** or **TamperDetected** to the on-chain custody log, so every verification attempt is permanent.
4. If the file has been tampered with, the submitted copy is also analysed to show any editing traces.

### What the system detects
| Attack | How it is caught |
|---|---|
| A file presented in court or to an auditor has been edited | Its SHA-256 differs from the on-chain hash, so it is reported as **Tampered** |
| The stored copy in the vault or on IPFS was modified | The AES-GCM authentication tag fails and the re-hash differs, so **Re-verify stored copy** fails and download is blocked |
| Someone edits the case record in the database (title, description, uploader, time) | The recomputed metadata hash differs from the on-chain `metadataHash`, which triggers the **Inconsistency** banner |
| The file was changed during upload | The browser and server hashes differ, so the upload is rejected |
| Someone tries to forge a "Verified" custody entry | The contract reserves the `Verified` and `TamperDetected` actions for `verifyAndRecord()` only |
| An unauthorised user tries to register evidence | It is refused by both the API (JWT role) and the contract (`onlyInvestigator`) |

---

## 2. Running it locally

**Requirements:** Node.js 18 or newer (20+ recommended) and Git.

```bash
# 0. install all three packages
npm run setup

# 1. terminal A: start a local Ethereum chain (keep it running)
npm run chain

# 2. terminal B: compile, test and deploy the contract
npm run test:contract
npm run deploy          # writes backend/src/contract/EvidenceRegistry.json

# 3. terminal B: start the API
cp backend/.env.example backend/.env   # optional, defaults work for local dev
npm run backend         # http://localhost:4000

# 4. terminal C: start the UI
npm run frontend        # http://localhost:5173
```

You can also run everything on a single port with `npm run build` and then `npm run backend`. The API then serves the built UI at http://localhost:4000.

**Demo accounts**

| Username | Password | Can do |
|---|---|---|
| `investigator` | `invest123` | Register, verify, download, add custody entries |
| `auditor` | `audit123` | Verify, download, add custody entries |
| `admin` | `admin123` | Everything, plus the audit log |

> **Important:** `npx hardhat node` is an in-memory chain. If you restart it, run `npm run reset` and then `npm run deploy`. Otherwise the off-chain index will point at evidence that no longer exists on the chain.

> **If the compiler download is blocked** (some college networks block it), run `USE_SOLCJS=1 npm run deploy`. On Windows PowerShell, use `$env:USE_SOLCJS=1; npm run deploy`. This compiles with the bundled solc-js instead.

### Demo script (about 3 minutes)
The `samples/` folder contains ready-made test files.

1. Sign in as **investigator** and register `samples/contract.txt`, `samples/edited_photo.jpg`, `samples/server.log` and `samples/disguised.pdf` under one case ID.
   - `edited_photo.jpg` gets a **medium** risk score: its EXIF data shows Photoshop, and the modify date is later than the capture date.
   - `server.log` gets a **medium** score: one log entry goes backwards in time, and there is a 5-hour gap.
   - `disguised.pdf` gets a **medium** score: it is actually a JPEG renamed to `.pdf`.
2. Go to **Verify** and upload `samples/contract.txt`. It shows **Authentic**.
3. Upload `samples/contract_tampered.txt` (where Rs 50,000 was changed to Rs 90,000) with the contract's Evidence ID. It shows **Tampered** and a red entry appears in the custody timeline.
4. Open the evidence record and click **Re-verify stored copy**, then **Download**. Both actions are recorded on-chain.
5. Optional: change one byte of a file in `backend/data/vault/` and click **Re-verify stored copy** again. The check fails and download is blocked.

---

## 3. Using real IPFS

Install [Kubo](https://docs.ipfs.tech/install/command-line/), run `ipfs init` and `ipfs daemon`, then set:

```
IPFS_API_URL=http://127.0.0.1:5001
```

New evidence is then stored on IPFS as an **encrypted** blob, and the on-chain `cid` is a real IPFS CIDv1. Evidence is never put on IPFS unencrypted, because anything on public IPFS can be read by anyone who has the CID.

## 4. Deploying to a public testnet (e.g. Sepolia)

1. Uncomment the `sepolia` network in `blockchain/hardhat.config.js`. Set `SEPOLIA_RPC_URL` (from Alchemy or Infura) and `DEPLOYER_KEY`.
2. Run `npx hardhat run scripts/deploy.js --network sepolia`.
3. Grant roles with `grantRole(address, 2)` from the admin wallet.
4. In `backend/.env`, set `RPC_URL` and the three `*_PRIVATE_KEY` values to funded testnet wallets. **Never** use the Hardhat default keys on a public network.

---

## 5. Project structure

```
evidence-chain/
├── blockchain/
│   ├── contracts/EvidenceRegistry.sol   # smart contract
│   ├── test/EvidenceRegistry.test.js    # 9 unit tests
│   └── scripts/deploy.js                # deploys + exports ABI to backend
├── backend/
│   └── src/
│       ├── server.js, routes.js, auth.js, store.js, config.js
│       └── services/
│           ├── blockchain.js   # ethers v6 contract wrapper
│           ├── storage.js      # IPFS / encrypted local vault
│           ├── crypto.js       # SHA-256, AES-256-GCM, canonical JSON
│           └── analysis.js     # integrity risk engine
├── frontend/src/
│   ├── pages/  Login, Dashboard, Upload, Verify, EvidenceDetail, AuditLog
│   └── components.jsx, api.js, index.css
└── samples/                             # demo files incl. tampered copy
```

## 6. API reference

| Method | Endpoint | Role | Purpose |
|---|---|---|---|
| POST | `/api/auth/login` | none | Returns a JWT |
| GET | `/api/status` | none | Chain and storage health |
| GET | `/api/stats` | viewer | Dashboard counters |
| GET | `/api/evidence?q=` | viewer | List and search evidence |
| POST | `/api/evidence` (multipart) | investigator | Register evidence |
| GET | `/api/evidence/:id` | viewer | Off-chain record, on-chain record, custody log and consistency check |
| GET | `/api/evidence/:id/download` | viewer | Decrypts the file, checks its integrity, records the access on-chain and returns the file |
| POST | `/api/evidence/:id/verify-stored` | viewer | Re-verifies the stored copy |
| POST | `/api/evidence/:id/custody` | viewer | Adds a Transferred, Accessed or Note entry |
| POST | `/api/verify` (multipart) | viewer | Verifies a submitted file |
| GET | `/api/audit` | admin | Application audit log |

## 7. The risk analysis module

`backend/src/services/analysis.js` is a **transparent, rule-based** scorer. Each finding adds a fixed weight to the score, and the total is capped at 100. A score below 30 is Low, 30–59 is Medium, and 60 or above is High.

| Check | Weight |
|---|---|
| File signature does not match its extension (disguised file) | 25 |
| Executable content / double extension (`.jpg.exe`) | 35 / 20 |
| EXIF shows editing software (Photoshop, GIMP, Snapseed…) | 25 |
| EXIF modify date differs from the capture date / capture date is in the future | 15 / 20 |
| EXIF stripped / no camera make or model | 10 / 5 |
| PDF has multiple revisions, embedded JavaScript, was saved by a PDF editor, or has a ModDate that differs from its CreationDate | 15 / 20 / 15 / 10 |
| Log timestamps go backwards / an abnormal gap in the log | 20 / 15 |
| Text file with unusually high entropy (possible hidden data) | 15 |

This engine is explainable on purpose: in a forensic or legal setting, every point of the score has to be justified. It is a **heuristic aid, not a forgery detector**. The authoritative integrity check is always the hash comparison. To add a learned model (for example error-level analysis plus a CNN for image splicing, or an Isolation Forest over metadata features), pass a function in `extraChecks` that returns findings in the same format.

## 8. Limitations and future work
- The backend holds the signing keys on behalf of users (a custodial model). A production system would have each investigator sign with their own wallet (MetaMask or a hardware key) or use a permissioned chain such as Hyperledger Fabric.
- A hash proves that a file has not changed *since registration*. It cannot prove that the file was genuine *before* it was registered. Collection procedures still matter.
- `db.json` is fine for a prototype. Use PostgreSQL or MongoDB for multi-user deployments.
- Large videos are hashed in memory. For files of several GB, switch to streaming hashing and chunked upload.
- Possible future additions: Merkle-batched anchoring (one transaction for many files) to cut gas costs on a public chain, and an ML-based image forgery module.
