import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { config } from "./config.js";
import { users } from "./store.js";

const RANK = { viewer: 1, investigator: 2, admin: 3 };

export function login(username, password) {
  const u = users.findByUsername(username);
  if (!u || !bcrypt.compareSync(password, u.passwordHash)) return null;
  const user = { id: u.id, username: u.username, name: u.name, role: u.role };
  return { token: jwt.sign(user, config.jwtSecret, { expiresIn: "8h" }), user };
}

export function requireAuth(minRole = "viewer") {
  return (req, res, next) => {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: "Not signed in" });
    try {
      req.user = jwt.verify(token, config.jwtSecret);
    } catch {
      return res.status(401).json({ error: "Session expired — sign in again" });
    }
    if (RANK[req.user.role] < RANK[minRole]) return res.status(403).json({ error: `Requires ${minRole} role` });
    next();
  };
}
