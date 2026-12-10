import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Download, RefreshCw, ScanSearch, CheckCircle2, XCircle, Database, Link2, Loader2, Plus } from "lucide-react";
import { api, fmtBytes, fmtDate, session } from "../api.js";
import { Hash, RiskReport } from "../components.jsx";

const ACTION_TONE = { Registered: "info", Verified: "ok", TamperDetected: "bad", Accessed: "neutral", Transferred: "info", Note: "neutral" };

export default function EvidenceDetail() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState(null);
  const [note, setNote] = useState({ action: "Transferred", details: "" });

  const load = useCallback(() => api.get(id).then(setData).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  async function run(label, fn) {
    setBusy(label); setMsg(null);
    try { await fn(); } catch (e) { setMsg({ tone: "bad", text: e.message }); }
    finally { setBusy(""); load(); }
  }

  if (err) return <div className="alert bad">{err}</div>;
  if (!data) return <div className="empty tall"><Loader2 className="spin" /></div>;
  const { record: r, onChain: c, custody, consistency } = data;

  return (
    <>
      <header className="page-head">
        <div>
          <div className="crumbs"><Link to="/">Dashboard</Link> / {id}</div>
          <h1>{r?.title || id}</h1>
          <p className="muted">{r?.originalName} · {fmtBytes(c?.fileSize || 0)} · case <b>{c?.caseId}</b></p>
        </div>
        <div className="actions">
          <button className="btn" disabled={!!busy} onClick={() => run("stored", async () => {
            const v = await api.verifyStored(id);
            setMsg(v.matched ? { tone: "ok", text: "Stored copy verified: hash matches the blockchain." }
                             : { tone: "bad", text: `Stored copy FAILED verification. ${v.error || "Hash mismatch."}` });
          })}>{busy === "stored" ? <Loader2 className="spin" size={16} /> : <RefreshCw size={16} />} Re-verify stored copy</button>
          <Link className="btn" to={`/verify?id=${id}`}><ScanSearch size={16} /> Verify a copy</Link>
          <button className="btn primary" disabled={!!busy} onClick={() => run("dl", () => api.download(id, r?.originalName))}>
            {busy === "dl" ? <Loader2 className="spin" size={16} /> : <Download size={16} />} Download
          </button>
        </div>
      </header>
      {msg && <div className={`alert ${msg.tone}`}>{msg.text}</div>}

      {consistency && (
        <div className={`banner ${consistency.ok ? "ok" : "bad"}`}>
          {consistency.ok ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
          {consistency.ok ? "Off-chain record is consistent with the blockchain (file hash, storage pointer and metadata hash all match)."
            : `Inconsistency detected: ${[!consistency.hashMatches && "file hash", !consistency.cidMatches && "storage pointer", !consistency.metadataMatches && "metadata (database record edited after registration)"].filter(Boolean).join(", ")}.`}
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <h3><Link2 size={16} /> On-chain record</h3>
          {c ? (
            <dl className="kv">
              <div><dt>SHA-256</dt><dd><Hash value={c.sha256} /></dd></div>
              <div><dt>Metadata hash</dt><dd><Hash value={c.metadataHash} short /></dd></div>
              <div><dt>Storage CID</dt><dd><Hash value={c.cid} short /></dd></div>
              <div><dt>File type</dt><dd>{c.fileType}</dd></div>
              <div><dt>Registered by</dt><dd>{c.uploaderName}<div className="muted small"><code>{c.uploader}</code></div></dd></div>
              <div><dt>Block time</dt><dd>{fmtDate(c.timestamp)}</dd></div>
              {r && <div><dt>Transaction</dt><dd><Hash value={r.txHash} short /> · block #{r.blockNumber}</dd></div>}
            </dl>
          ) : <div className="alert bad">Not found on-chain.</div>}
        </div>

        <div className="card">
          <h3><Database size={16} /> Case metadata (off-chain)</h3>
          {r ? (
            <dl className="kv">
              <div><dt>Evidence ID</dt><dd><code>{r.evidenceId}</code></dd></div>
              <div><dt>Case</dt><dd>{r.caseId}</dd></div>
              <div><dt>Location</dt><dd>{r.location || "—"}</dd></div>
              <div><dt>Description</dt><dd>{r.description || "—"}</dd></div>
              <div><dt>Storage</dt><dd>{r.storage === "ipfs" ? "IPFS (encrypted)" : "Local vault (AES-256-GCM)"}</dd></div>
              <div><dt>Verifications</dt><dd>{r.verifications} ({r.tamperAlerts} tamper alerts)</dd></div>
            </dl>
          ) : <p className="muted">No off-chain record.</p>}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3>Integrity risk analysis</h3>
          {r?.analysis ? <RiskReport analysis={r.analysis} /> : <p className="muted">Not available.</p>}
        </div>

        <div className="card">
          <h3>Chain of custody <span className="muted small">({custody.length} on-chain entries)</span></h3>
          <ol className="timeline">
            {custody.map((e, i) => (
              <li key={i} className={`tl-${ACTION_TONE[e.action]}`}>
                <div className="tl-head"><b>{e.action.replace(/([a-z])([A-Z])/g, "$1 $2")}</b><span className="muted small">{fmtDate(e.timestamp)}</span></div>
                <div className="small">{e.details}</div>
                <div className="muted small">{e.actorName} · <code>{e.actor.slice(0, 10)}…</code></div>
              </li>
            ))}
          </ol>
          {session.user && (
            <form className="custody-form" onSubmit={(ev) => { ev.preventDefault(); if (!note.details) return;
              run("note", async () => { await api.addCustody(id, note.action, note.details); setNote({ ...note, details: "" }); }); }}>
              <select value={note.action} onChange={(e) => setNote({ ...note, action: e.target.value })}>
                <option>Transferred</option><option>Accessed</option><option>Note</option>
              </select>
              <input placeholder="e.g. Handed to forensic lab, seal #4471" value={note.details} onChange={(e) => setNote({ ...note, details: e.target.value })} />
              <button className="btn" disabled={!!busy}><Plus size={15} /> Record</button>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
