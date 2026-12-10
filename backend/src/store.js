// Minimal JSON-file datastore for off-chain data (users, metadata index, API audit log).
// The blockchain remains the source of truth for integrity; this is just an index.
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { config } from "./config.js";

const dbFile = path.join(config.dataDir, "db.json");

const empty = () => ({ users: [], evidence: [], audit: [], counter: 0 });

let db = empty();

export function loadStore() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.storageDir, { recursive: true });
  if (fs.existsSync(dbFile)) db = { ...empty(), ...JSON.parse(fs.readFileSync(dbFile, "utf8")) };
  if (db.users.length === 0) seedUsers();
  save();
}

function save() {
  const tmp = dbFile + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, dbFile);
}

function seedUsers() {
  const mk = (username, name, role, password) => ({
    id: username, username, name, role, passwordHash: bcrypt.hashSync(password, 10),
  });
  db.users = [
    mk("admin", "System Administrator", "admin", "admin123"),
    mk("investigator", "Insp. A. Sharma", "investigator", "invest123"),
    mk("auditor", "R. Mehta (Auditor)", "viewer", "audit123"),
  ];
}

export const users = {
  findByUsername: (u) => db.users.find((x) => x.username === u),
  list: () => db.users.map(({ passwordHash, ...u }) => u),
};

export const evidenceStore = {
  nextId() {
    db.counter += 1;
    save();
    return `EVD-${new Date().getFullYear()}-${String(db.counter).padStart(6, "0")}`;
  },
  add(rec) { db.evidence.push(rec); save(); return rec; },
  get: (id) => db.evidence.find((e) => e.evidenceId === id),
  findByHash: (h) => db.evidence.find((e) => e.sha256 === h),
  list: () => [...db.evidence].reverse(),
  update(id, patch) {
    const e = db.evidence.find((x) => x.evidenceId === id);
    if (e) { Object.assign(e, patch); save(); }
    return e;
  },
};

export const audit = {
  log(entry) {
    db.audit.push({ at: new Date().toISOString(), ...entry });
    if (db.audit.length > 5000) db.audit = db.audit.slice(-5000);
    save();
  },
  list: (limit = 100) => db.audit.slice(-limit).reverse(),
};
