import { useEffect, useState } from "react";

export default function IncomePanel({ api, market, holdings, formatMoney }) {
  const currency = market === "IDX" ? "IDR" : "USD";
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [target, setTarget] = useState(() => localStorage.getItem(`target_${market}`) || "");

  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    setTarget(localStorage.getItem(`target_${market}`) || "");
    api.get(`/income/overview?market=${market}`)
      .then((r) => active && setData(r.data))
      .catch((e) => active && setError(e.response?.data?.detail || "Gagal memuat data dividen"));
    return () => { active = false; };
  }, [market, holdings]);

  if (error) return <div style={{ color: "#f43f5e", fontSize: 12 }}>{error}</div>;
  if (!data) return <div style={{ color: "#64748b", fontSize: 12 }}>Memuat data dividen...</div>;

  const progress = Number(target) > 0 ? Math.min((data.projected_total / Number(target)) * 100, 100) : 0;
  const today = new Date().toLocaleDateString("en-CA");
  const cell = { padding: 5, textAlign: "left" };
  const table = { width: "100%", fontSize: 11, borderCollapse: "collapse", marginTop: 10 };

  return (
    <div style={{ fontSize: 12, color: "#e2e8f0", overflow: "auto", maxHeight: "100%" }}>
      <div>Proyeksi dividen setahun (kotor): <strong style={{ color: "#10b981" }}>{formatMoney(data.projected_total, currency)}</strong></div>
      <div style={{ marginTop: 6 }}>
        Target per tahun:{" "}
        <input
          type="number"
          value={target}
          onChange={(e) => { setTarget(e.target.value); localStorage.setItem(`target_${market}`, e.target.value); }}
          style={{ background: "#0f1215", color: "#e2e8f0", border: "1px solid #2a3038", borderRadius: 4, padding: 4, width: 120 }}
        />{" "}
        {progress.toFixed(1)}%
      </div>
      <div style={{ height: 6, background: "#2a3038", borderRadius: 3, marginTop: 6 }}>
        <div style={{ width: `${progress}%`, height: "100%", background: "#10b981", borderRadius: 3 }} />
      </div>

      <table style={table}>
        <thead><tr>{["Saham", "Dividen/lbr (12 bln)", "Yield on cost", "Yield sekarang", "Proyeksi"].map((h) => <th key={h} style={cell}>{h}</th>)}</tr></thead>
        <tbody>
          {data.rows.map((r) => (
            <tr key={r.ticker}>
              <td style={cell}>{r.ticker}</td>
              <td style={cell}>{r.ok ? r.annual_dps.toLocaleString("id-ID") : "gagal dimuat"}</td>
              <td style={cell}>{r.yield_on_cost}%</td>
              <td style={cell}>{r.current_yield}%</td>
              <td style={cell}>{formatMoney(r.projected, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div style={{ marginTop: 12, fontWeight: 700 }}>Kalender ex-date</div>
      <table style={table}>
        <tbody>
          {data.events.map((e) => (
            <tr key={e.ticker + e.date}>
              <td style={cell}>{e.date}</td>
              <td style={cell}>{e.ticker}</td>
              <td style={cell}>{e.value == null ? "nominal belum ada" : e.value}</td>
              <td style={{ ...cell, color: e.date >= today ? "#f59e0b" : "#64748b" }}>{e.date >= today ? "Akan datang" : "Lewat"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.rows.length === 0 && <div style={{ color: "#64748b" }}>Belum ada saham di portofolio {market}.</div>}
    </div>
  );
}
