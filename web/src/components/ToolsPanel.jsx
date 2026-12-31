import { useEffect, useState } from "react";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import VirtualPanel from "./VirtualPanel";
import CommunityPanel from "./CommunityPanel";

const input = { background: "#0f1215", color: "#e2e8f0", border: "1px solid #2a3038", borderRadius: 4, padding: 4, width: 110, margin: 2 };
const cell = { padding: 4, textAlign: "left" };
const readAlerts = () => { try { return JSON.parse(localStorage.getItem("price_alerts")) || []; } catch { return []; } };

function useLoad(api, url) {
  const [state, setState] = useState({});
  useEffect(() => {
    let active = true;
    setState({});
    if (url) api.get(url, { timeout: 60000 })
      .then((r) => active && setState({ data: r.data }))
      .catch((e) => active && setState({ error: e.response?.data?.detail || "Gagal memuat" }));
    return () => { active = false; };
  }, [url]);
  return state;
}

const Status = ({ s }) => <div style={{ color: s.error ? "#f43f5e" : "#64748b" }}>{s.error || "Memuat..."}</div>;

function Candles({ rows }) {
  const max = Math.max(...rows.map((r) => r.h));
  const min = Math.min(...rows.map((r) => r.l));
  const y = (v) => 5 + ((max - v) / (max - min || 1)) * 150;
  const w = 600 / rows.length;
  return (
    <svg viewBox="0 0 600 160" width="100%">
      {rows.map((r, i) => {
        const color = r.c >= r.o ? "#10b981" : "#f43f5e";
        return (
          <g key={r.date}>
            <title>{`${r.date}  O ${r.o}  H ${r.h}  L ${r.l}  C ${r.c}`}</title>
            <line x1={i * w + w / 2} x2={i * w + w / 2} y1={y(r.h)} y2={y(r.l)} stroke={color} />
            <rect x={i * w + w * 0.15} width={w * 0.7} y={y(Math.max(r.o, r.c))} height={Math.max(Math.abs(y(r.o) - y(r.c)), 1)} fill={color} />
          </g>
        );
      })}
    </svg>
  );
}

function Chart({ api, ticker, market }) {
  const s = useLoad(api, `/tools/chart?ticker=${ticker}&market=${market}`);
  if (!s.data) return <Status s={s} />;
  return (
    <>
      <div>{ticker} (candlestick 6 bulan)</div>
      <Candles rows={s.data.candles} />
      <div>Perbandingan (%) dengan {s.data.benchmark}</div>
      <ResponsiveContainer width="100%" height={160}>
        <LineChart data={s.data.compare}>
          <XAxis dataKey="date" tick={{ fontSize: 10 }} />
          <YAxis tick={{ fontSize: 10 }} />
          <Tooltip contentStyle={{ background: "#0f1215" }} />
          <Line dataKey="stock" name={ticker} stroke="#10b981" dot={false} />
          <Line dataKey="bench" name={s.data.benchmark} stroke="#f59e0b" dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </>
  );
}

function Screener({ api, market }) {
  const s = useLoad(api, `/tools/screener?market=${market}`);
  const [minYield, setMinYield] = useState("");
  const [maxPer, setMaxPer] = useState("");
  if (!s.data) return <Status s={s} />;
  const rows = s.data
    .filter((r) => r.yield >= Number(minYield || 0) && (!maxPer || (r.per > 0 && r.per <= Number(maxPer))))
    .sort((a, b) => b.yield - a.yield);
  return (
    <>
      <input style={input} type="number" placeholder="Min yield %" value={minYield} onChange={(e) => setMinYield(e.target.value)} />
      <input style={input} type="number" placeholder="Maks PER" value={maxPer} onChange={(e) => setMaxPer(e.target.value)} />
      <table style={{ width: "100%" }}>
        <thead><tr>{["Saham", "Harga", "Yield", "PER", "PBV", "Sektor"].map((h) => <th key={h} style={cell}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.ticker}>{[r.ticker, r.price, `${r.yield}%`, r.per ?? "-", r.pbv ?? "-", r.sector].map((v, i) => <td key={i} style={cell}>{v}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Alerts({ api, ticker }) {
  const [alerts, setAlerts] = useState(readAlerts);
  const [price, setPrice] = useState("");
  const [direction, setDirection] = useState("above");
  const [quotes, setQuotes] = useState({});
  const save = (next) => { setAlerts(next); localStorage.setItem("price_alerts", JSON.stringify(next)); };
  useEffect(() => {
    const check = () => [...new Set(alerts.map((a) => a.ticker))].forEach((t) =>
      api.get(`/tools/quote?ticker=${t}`).then((r) => setQuotes((q) => ({ ...q, [t]: r.data.price }))).catch(() => {}));
    check();
    const timer = setInterval(check, 60000);
    return () => clearInterval(timer);
  }, [alerts]);
  return (
    <>
      <div>Alert untuk {ticker} (dicek tiap 1 menit selama tab ini terbuka)</div>
      <select style={input} value={direction} onChange={(e) => setDirection(e.target.value)}>
        <option value="above">Naik ke</option>
        <option value="below">Turun ke</option>
      </select>
      <input style={input} type="number" placeholder="Harga" value={price} onChange={(e) => setPrice(e.target.value)} />
      <button onClick={() => { if (Number(price) > 0) { save([...alerts, { id: Date.now(), ticker, direction, price: Number(price) }]); setPrice(""); } }}>Tambah</button>
      {alerts.map((a) => {
        const now = quotes[a.ticker];
        const hit = now && (a.direction === "above" ? now >= a.price : now <= a.price);
        return (
          <div key={a.id} style={{ marginTop: 6, color: hit ? "#f59e0b" : "#e2e8f0" }}>
            {a.ticker} {a.direction === "above" ? "≥" : "≤"} {a.price} (sekarang {now ?? "..."}) {hit ? "TERCAPAI " : ""}
            <button onClick={() => save(alerts.filter((x) => x.id !== a.id))}>Hapus</button>
          </div>
        );
      })}
    </>
  );
}

function News({ api, ticker }) {
  const s = useLoad(api, `/tools/news?ticker=${ticker}`);
  if (!s.data) return <Status s={s} />;
  if (!s.data.length) return <div>Belum ada berita untuk {ticker}.</div>;
  return s.data.map((n) => (
    <div key={n.url} style={{ marginBottom: 8 }}>
      <a href={n.url} target="_blank" rel="noreferrer" style={{ color: "#38bdf8" }}>{n.title}</a>
      <div style={{ color: "#64748b" }}>{n.source} {n.date}</div>
    </div>
  ));
}

function Simulation() {
  const [v, setV] = useState({});
  const field = (key, label) => <input style={input} type="number" placeholder={label} title={label} onChange={(e) => setV({ ...v, [key]: Number(e.target.value) })} />;
  const total = (v.shares || 0) + (v.addShares || 0);
  const avg = total ? ((v.shares || 0) * (v.avg || 0) + (v.addShares || 0) * (v.addPrice || 0)) / total : 0;
  let shares = v.shares || 0;
  let cash = 0;
  for (let year = 0; year < Math.min(v.years || 0, 50); year++) {
    cash += shares * (v.dps || 0);
    if (v.addPrice > 0) { const bought = Math.floor(cash / v.addPrice); shares += bought; cash -= bought * v.addPrice; }
  }
  return (
    <>
      <div>Average down (tanpa fee)</div>
      {field("shares", "Lembar dimiliki")}{field("avg", "Harga rata-rata")}{field("addShares", "Lembar tambahan")}{field("addPrice", "Harga beli baru")}
      <div>Rata-rata baru: {avg.toFixed(2)} ({total} lembar)</div>
      <div style={{ marginTop: 10 }}>Reinvest dividen (harga dan dividen dianggap tetap)</div>
      {field("dps", "Dividen/lembar/tahun")}{field("years", "Jumlah tahun")}
      <div>Lembar akhir: {shares}, sisa kas: {cash.toFixed(0)}</div>
    </>
  );
}

export default function ToolsPanel({ api, ticker, market }) {
  const [tab, setTab] = useState("Chart");
  const tabs = { Chart, Screener, Alert: Alerts, Berita: News, Simulasi: Simulation, Virtual: VirtualPanel, Komunitas: CommunityPanel };
  const Active = tabs[tab];
  return (
    <div style={{ fontSize: 12, color: "#e2e8f0", overflow: "auto", maxHeight: "100%" }}>
      {Object.keys(tabs).map((name) => (
        <button key={name} onClick={() => setTab(name)} style={{ ...input, width: "auto", cursor: "pointer", color: tab === name ? "#10b981" : "#94a3b8" }}>{name}</button>
      ))}
      <Active key={ticker + market} api={api} ticker={ticker} market={market} />
    </div>
  );
}
