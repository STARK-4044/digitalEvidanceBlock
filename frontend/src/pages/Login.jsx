import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ShieldCheck, Fingerprint, Link2, Lock } from "lucide-react";
import { api, session } from "../api.js";

const DEMO = [
  ["investigator", "invest123", "Investigator — register & verify"],
  ["auditor", "audit123", "Auditor — verify only"],
  ["admin", "admin123", "Admin — everything + audit log"],
];

export default function Login() {
  const nav = useNavigate();
  const [username, setU] = useState("");
  const [password, setP] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      const { token, user } = await api.login(username, password);
      session.set(token, user);
      nav("/");
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  return (
    <div className="login-page">
      <div className="login-hero">
        <div className="brand big"><ShieldCheck size={34} /> <span>Evidence<b>Chain</b></span></div>
        <h1>Prove digital evidence is exactly what it was the day it was collected.</h1>
        <ul className="hero-points">
          <li><Fingerprint size={18} /> SHA-256 fingerprint for every file</li>
          <li><Link2 size={18} /> Fingerprint anchored on a blockchain smart contract</li>
          <li><Lock size={18} /> AES-256 encrypted storage (local vault or IPFS)</li>
        </ul>
      </div>
      <form className="login-card" onSubmit={submit}>
        <h2>Sign in</h2>
        <label>Username<input value={username} onChange={(e) => setU(e.target.value)} autoFocus /></label>
        <label>Password<input type="password" value={password} onChange={(e) => setP(e.target.value)} /></label>
        {err && <div className="alert bad">{err}</div>}
        <button className="btn primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <div className="demo-accounts">
          <div className="muted small">Demo accounts</div>
          {DEMO.map(([u, p, d]) => (
            <button type="button" key={u} className="demo" onClick={() => { setU(u); setP(p); }}>
              <code>{u}</code><span>{d}</span>
            </button>
          ))}
        </div>
      </form>
    </div>
  );
}
