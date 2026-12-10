import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Search, CheckCircle2, XCircle, Clock } from "lucide-react";
import { api, fmtBytes, fmtDate } from "../api.js";
import { Hash, RiskBadge, Stat } from "../components.jsx";

export default function Dashboard() {
  const nav = useNavigate();
  const [stats, setStats] = useState(null);
  const [list, setList] = useState([]);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => { api.stats().then(setStats).catch((e) => setErr(e.message)); }, []);
  useEffect(() => {
    const t = setTimeout(() => api.list(q).then(setList).catch((e) => setErr(e.message)), 200);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Evidence dashboard</h1>
          <p className="muted">Every item below has its SHA-256 fingerprint anchored on-chain.</p>
        </div>
      </header>
      {err && <div className="alert bad">{err}</div>}
      {stats && (
        <div className="stats">
          <Stat label="Evidence items" value={stats.total} />
          <Stat label="Cases" value={stats.cases} />
          <Stat label="Verifications" value={stats.verifications} />
          <Stat label="Tamper alerts" value={stats.tamperAlerts} tone={stats.tamperAlerts ? "bad" : ""} />
          <Stat label="High-risk items" value={stats.riskLevels.high} tone={stats.riskLevels.high ? "warn" : ""} />
        </div>
      )}
      <div className="card">
        <div className="card-toolbar">
          <h3>Evidence register</h3>
          <div className="search"><Search size={15} /><input placeholder="Search ID, case, title, uploader…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        {list.length === 0 ? (
          <div className="empty">No evidence yet. <Link to="/upload">Register the first item →</Link></div>
        ) : (
          <table className="table">
            <thead><tr><th>Evidence ID</th><th>Title / file</th><th>Case</th><th>SHA-256</th><th>Risk</th><th>Last check</th><th>Registered</th></tr></thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.evidenceId} onClick={() => nav(`/evidence/${e.evidenceId}`)}>
                  <td><code className="id">{e.evidenceId}</code></td>
                  <td><div>{e.title}</div><div className="muted small">{e.originalName} · {fmtBytes(e.size)}</div></td>
                  <td>{e.caseId}</td>
                  <td><Hash value={e.sha256} short /></td>
                  <td><RiskBadge analysis={e.analysis} /></td>
                  <td>
                    {!e.lastVerified ? <span className="muted small"><Clock size={13} /> never</span>
                      : e.lastVerified.matched ? <span className="txt-low small"><CheckCircle2 size={13} /> authentic</span>
                      : <span className="txt-high small"><XCircle size={13} /> mismatch</span>}
                  </td>
                  <td className="small">{fmtDate(e.uploadedAt)}<div className="muted">{e.uploaderName}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
