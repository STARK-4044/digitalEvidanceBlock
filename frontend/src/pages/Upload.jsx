import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, CheckCircle2, Fingerprint } from "lucide-react";
import { api, sha256File, fmtBytes, fmtDate } from "../api.js";
import { Dropzone, Hash, RiskReport } from "../components.jsx";

const STEPS = ["Hashing in browser", "Uploading & encrypting", "Analysing", "Anchoring on blockchain"];

export default function UploadPage() {
  const [file, setFile] = useState(null);
  const [hash, setHash] = useState("");
  const [form, setForm] = useState({ caseId: "", title: "", description: "", location: "" });
  const [step, setStep] = useState(-1);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState("");

  async function pick(f) {
    setFile(f); setResult(null); setErr(""); setHash("");
    setHash(await sha256File(f));
  }

  async function submit(e) {
    e.preventDefault();
    if (!file) return setErr("Choose a file first");
    setErr(""); setResult(null);
    try {
      setStep(0);
      const clientHash = hash || (await sha256File(file));
      setStep(1);
      const fd = new FormData();
      fd.append("file", file);
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      fd.append("clientHash", clientHash);
      fd.append("clientLastModified", String(file.lastModified));
      const t = setTimeout(() => setStep(3), 600);
      setStep(2);
      const rec = await api.upload(fd);
      clearTimeout(t);
      setStep(4);
      setResult(rec);
    } catch (e) {
      setErr(e.message); setStep(-1);
    }
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      <header className="page-head">
        <div><h1>Register evidence</h1><p className="muted">The file is fingerprinted, encrypted, analysed and its hash written to the blockchain.</p></div>
      </header>
      <div className="grid-2">
        <form className="card form" onSubmit={submit}>
          <Dropzone file={file} onFile={pick} hint="Images, video, audio, documents, logs — up to 100 MB" />
          {file && (
            <div className="hash-preview">
              <Fingerprint size={16} />
              <div><div className="muted small">SHA-256 computed locally · {fmtBytes(file.size)}</div>{hash ? <Hash value={hash} /> : "computing…"}</div>
            </div>
          )}
          <div className="row">
            <label>Case ID *<input required value={form.caseId} onChange={set("caseId")} placeholder="CASE-2026-017" /></label>
            <label>Title *<input required value={form.title} onChange={set("title")} placeholder="CCTV frame, gate 3" /></label>
          </div>
          <label>Collection location<input value={form.location} onChange={set("location")} placeholder="Seized from suspect laptop, Pune" /></label>
          <label>Description<textarea rows={3} value={form.description} onChange={set("description")} /></label>
          {err && <div className="alert bad">{err}</div>}
          <button className="btn primary" disabled={step >= 0 && step < 4}>
            {step >= 0 && step < 4 ? <><Loader2 className="spin" size={16} /> {STEPS[step]}…</> : "Register on blockchain"}
          </button>
        </form>

        <div className="card">
          {!result ? (
            <div className="steps">
              <h3>What happens</h3>
              {STEPS.map((s, i) => (
                <div key={s} className={`step ${step > i ? "done" : step === i ? "active" : ""}`}>
                  <span className="step-n">{step > i ? <CheckCircle2 size={16} /> : i + 1}</span> {s}
                </div>
              ))}
              <p className="muted small">Only the hash, storage pointer and minimal metadata go on-chain. The file itself is stored encrypted off-chain.</p>
            </div>
          ) : (
            <div className="result-ok">
              <div className="banner ok"><CheckCircle2 size={22} /> Registered as <code>{result.evidenceId}</code></div>
              <dl className="kv">
                <div><dt>SHA-256</dt><dd><Hash value={result.sha256} /></dd></div>
                <div><dt>Transaction</dt><dd><Hash value={result.txHash} short /></dd></div>
                <div><dt>Block</dt><dd>#{result.blockNumber}</dd></div>
                <div><dt>Storage</dt><dd>{result.storage} · <code className="small">{result.cid.slice(0, 30)}…</code></dd></div>
                <div><dt>Registered</dt><dd>{fmtDate(result.uploadedAt)}</dd></div>
              </dl>
              <RiskReport analysis={result.analysis} compact />
              <Link className="btn" to={`/evidence/${result.evidenceId}`}>Open evidence record →</Link>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
