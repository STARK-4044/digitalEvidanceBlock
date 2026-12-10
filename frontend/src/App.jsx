import { useEffect, useState } from "react";
import { Routes, Route, Navigate, NavLink, useNavigate } from "react-router-dom";
import { ShieldCheck, LayoutDashboard, Upload, ScanSearch, ScrollText, LogOut } from "lucide-react";
import { api, session } from "./api.js";
import Login from "./pages/Login.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import UploadPage from "./pages/Upload.jsx";
import Verify from "./pages/Verify.jsx";
import EvidenceDetail from "./pages/EvidenceDetail.jsx";
import AuditLog from "./pages/AuditLog.jsx";

function Shell({ children }) {
  const user = session.user;
  const nav = useNavigate();
  const [chain, setChain] = useState(null);
  useEffect(() => {
    const load = () => api.status().then((s) => setChain(s.chain)).catch(() => setChain({ connected: false }));
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);
  const canUpload = user?.role === "investigator" || user?.role === "admin";
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><ShieldCheck size={22} /> <span>Evidence<b>Chain</b></span></div>
        <nav>
          <NavLink to="/" end><LayoutDashboard size={17} /> Dashboard</NavLink>
          {canUpload && <NavLink to="/upload"><Upload size={17} /> Register evidence</NavLink>}
          <NavLink to="/verify"><ScanSearch size={17} /> Verify evidence</NavLink>
          {user?.role === "admin" && <NavLink to="/audit"><ScrollText size={17} /> Audit log</NavLink>}
        </nav>
        <div className="chain-pill">
          <span className={`dot ${chain?.connected ? "ok" : "bad"}`} />
          <div>
            <div>{chain?.connected ? "Blockchain online" : "Blockchain offline"}</div>
            {chain?.connected && <small>chain {chain.chainId} · block #{chain.block}</small>}
          </div>
        </div>
        <div className="user-box">
          <div>
            <div className="user-name">{user?.name}</div>
            <div className={`role role-${user?.role}`}>{user?.role}</div>
          </div>
          <button className="icon-btn" title="Sign out" onClick={() => { session.clear(); nav("/login"); }}><LogOut size={17} /></button>
        </div>
      </aside>
      <main className="content">{children}</main>
    </div>
  );
}

const Protected = ({ children }) => (session.token ? <Shell>{children}</Shell> : <Navigate to="/login" replace />);

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<Protected><Dashboard /></Protected>} />
      <Route path="/upload" element={<Protected><UploadPage /></Protected>} />
      <Route path="/verify" element={<Protected><Verify /></Protected>} />
      <Route path="/evidence/:id" element={<Protected><EvidenceDetail /></Protected>} />
      <Route path="/audit" element={<Protected><AuditLog /></Protected>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
