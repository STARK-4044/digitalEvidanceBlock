import { useRef, useState } from "react";
import { Copy, Check, FileUp, AlertTriangle, ShieldAlert, ShieldCheck, Info } from "lucide-react";

export function Hash({ value, short = false }) {
  const [copied, setCopied] = useState(false);
  if (!value) return <span className="muted">—</span>;
  const shown = short ? `${value.slice(0, 10)}…${value.slice(-8)}` : value;
  return (
    <span className="hash" title={value}>
      <code>{shown}</code>
      <button className="copy" onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1200); }}>
        {copied ? <Check size={13} /> : <Copy size={13} />}
      </button>
    </span>
  );
}

export function RiskBadge({ analysis }) {
  if (!analysis) return <span className="badge">n/a</span>;
  return <span className={`badge risk-${analysis.level}`}>{analysis.score} · {analysis.level}</span>;
}

const SEV_ICON = { high: ShieldAlert, medium: AlertTriangle, low: Info };

export function RiskReport({ analysis, compact = false }) {
  if (!analysis) return null;
  const pct = analysis.score;
  return (
    <div className="risk-report">
      <div className="risk-head">
        <div className={`gauge risk-${analysis.level}`} style={{ "--pct": pct }}>
          <span>{pct}</span>
        </div>
        <div>
          <div className="risk-title">Integrity risk: <b className={`txt-${analysis.level}`}>{analysis.level.toUpperCase()}</b></div>
          <div className="muted small">
            Detected type: {analysis.detectedMime || "unknown"} · entropy {analysis.entropy} bits/byte · engine {analysis.engine}
          </div>
        </div>
      </div>
      {analysis.findings.length === 0 ? (
        <div className="finding ok"><ShieldCheck size={16} /> No structural or metadata anomalies found.</div>
      ) : (
        analysis.findings.map((f) => {
          const Icon = SEV_ICON[f.severity] || Info;
          return (
            <div key={f.id} className={`finding sev-${f.severity}`}>
              <Icon size={16} /> <span>{f.message}</span> <em>+{f.weight}</em>
            </div>
          );
        })
      )}
      {!compact && analysis.typeMetadata && (
        <details className="meta-details">
          <summary>Extracted metadata</summary>
          <dl className="kv">
            {Object.entries(analysis.typeMetadata).filter(([, v]) => v != null).map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd>{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd></div>
            ))}
          </dl>
        </details>
      )}
    </div>
  );
}

export function Dropzone({ file, onFile, hint }) {
  const input = useRef();
  const [over, setOver] = useState(false);
  return (
    <div
      className={`dropzone ${over ? "over" : ""} ${file ? "has-file" : ""}`}
      onClick={() => input.current.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]); }}
    >
      <input ref={input} type="file" hidden onChange={(e) => e.target.files[0] && onFile(e.target.files[0])} />
      <FileUp size={28} />
      {file ? <div><b>{file.name}</b><div className="muted small">click or drop to replace</div></div>
            : <div><b>Drop a file here or click to browse</b><div className="muted small">{hint}</div></div>}
    </div>
  );
}

export function Stat({ label, value, tone }) {
  return <div className={`stat ${tone || ""}`}><div className="stat-value">{value}</div><div className="stat-label">{label}</div></div>;
}
