import { useEffect, useState } from "react";
import { api, fmtDate } from "../api.js";

export default function AuditLog() {
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState("");
  useEffect(() => { api.audit().then(setRows).catch((e) => setErr(e.message)); }, []);
  return (
    <>
      <header className="page-head"><div><h1>System audit log</h1><p className="muted">Application-level events (logins, uploads, downloads, verifications). Evidence-level custody lives on-chain.</p></div></header>
      {err && <div className="alert bad">{err}</div>}
      <div className="card">
        <table className="table">
          <thead><tr><th>Time</th><th>Event</th><th>User</th><th>Evidence</th><th>Details</th></tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const { at, type, user, evidenceId, ...rest } = r;
              return (
                <tr key={i} className="no-hover">
                  <td className="small">{fmtDate(at)}</td>
                  <td><span className={`badge ${type.includes("failed") || rest.matched === false || rest.intact === false ? "risk-high" : ""}`}>{type}</span></td>
                  <td>{user || "—"}</td>
                  <td><code className="small">{evidenceId || "—"}</code></td>
                  <td className="small muted">{Object.entries(rest).map(([k, v]) => `${k}: ${String(v).slice(0, 24)}`).join(" · ")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
