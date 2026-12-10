import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Loader2, ShieldCheck, ShieldX, ShieldQuestion } from "lucide-react";
import { api, sha256File, fmtBytes, fmtDate } from "../api.js";
import { Dropzone, Hash, RiskReport } from "../components.jsx";

export default function Verify() {
  const [params] = useSearchParams();
  const [file, setFile] = useState(null);
  const [hash, setHash] = useState("");
  const [evidenceId, setId] = useState(params.get("id") || "");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");

  async function pick(f) { setFile(f); setRes(null); setErr(""); setHash(await sha256File(f)); }

  async function submit(e) {
    e.preventDefault();
    if (!file) return setErr("Choose the file to verify");
    setBusy(true); setErr(""); setRes(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      if (evidenceId.trim()) fd.append("evidenceId", evidenceId.trim());
      setRes(await api.verify(fd));
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  return (
    <>
      <header className="page-head">
        <div><h1>Verify evidence</h1><p className="muted">Recalculate the file's SHA-256 and compare it with the fingerprint on the blockchain.</p></div>
      </header>
      <div className="grid-2">
        <form className="card form" onSubmit={submit}>
          <Dropzone file={file} onFile={pick} hint="The copy you were given / are about to present" />
          {hash && <div className="hash-preview"><div><div className="muted small">Local SHA-256 · {fmtBytes(file.size)}</div><Hash value={hash} /></div></div>}
          <label>Evidence ID (optional)
            <input value={evidenceId} onChange={(e) => setId(e.target.value)} placeholder="EVD-2026-000001 — leave empty to look up by fingerprint" />
          </label>
          {err && <div className="alert bad">{err}</div>}
          <button className="btn primary" disabled={busy}>{busy ? <><Loader2 className="spin" size={16} /> Checking blockchain…</> : "Verify integrity"}</button>
          <p className="muted small">Every verification is itself recorded in the evidence's on-chain chain-of-custody log.</p>
        </form>

        <div className="card">
          {!res && <div className="empty tall">Result appears here.</div>}
          {res?.status === "authentic" && (
            <>
              <div className="verdict ok"><ShieldCheck size={44} /><div><h2>Authentic</h2><p>The file is identical to <Link to={`/evidence/${res.evidenceId}`}>{res.evidenceId}</Link> as registered on {fmtDate(res.registeredAt)}.</p></div></div>
              <dl className="kv">
                <div><dt>On-chain hash</dt><dd><Hash value={res.expectedHash} /></dd></div>
                <div><dt>Submitted hash</dt><dd><Hash value={res.computedHash} /></dd></div>
                <div><dt>Recorded in tx</dt><dd><Hash value={res.txHash} short /> (block #{res.blockNumber})</dd></div>
              </dl>
            </>
          )}
          {res?.status === "tampered" && (
            <>
              <div className="verdict bad"><ShieldX size={44} /><div><h2>Tampered / modified</h2><p>This file does <b>not</b> match the original fingerprint of <Link to={`/evidence/${res.evidenceId}`}>{res.evidenceId}</Link>. A tamper alert has been written to the chain of custody.</p></div></div>
              <dl className="kv">
                <div><dt>Expected (on-chain)</dt><dd><Hash value={res.expectedHash} /></dd></div>
                <div><dt>Submitted</dt><dd><Hash value={res.computedHash} /></dd></div>
                <div><dt>Size</dt><dd>{fmtBytes(res.sizeSubmitted)} submitted vs {fmtBytes(res.sizeOriginal)} original</dd></div>
              </dl>
              <h4>Structural analysis of the submitted file</h4>
              <p className="muted small">The hash mismatch above is the definitive result. This analysis only shows whether the modified copy also carries visible editing traces.</p>
              <RiskReport analysis={res.analysis} compact />
            </>
          )}
          {res?.status === "unregistered" && (
            <div className="verdict warn"><ShieldQuestion size={44} /><div><h2>No match on blockchain</h2><p>{res.message}</p><p className="small">Tip: enter the Evidence ID this file claims to be to get a direct comparison and record a tamper alert.</p></div></div>
          )}
        </div>
      </div>
    </>
  );
}
