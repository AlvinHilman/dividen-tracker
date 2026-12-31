import { useEffect, useState } from "react";

const input = { background: "#0f1215", color: "#e2e8f0", border: "1px solid #2a3038", borderRadius: 4, padding: 4, width: 110, margin: 2 };

export default function VirtualPanel({ api, ticker, market }) {
  const [quote, setQuote] = useState(null);
  const [data, setData] = useState(null);
  const [shares, setShares] = useState(market === "IDX" ? 100 : 1);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const money = (v) => v.toLocaleString("id-ID", { maximumFractionDigits: 2 });
  const fail = (e) => setMessage(e.response?.data?.detail || "Gagal terhubung ke server");

  const refresh = () => {
    api.get(`/live/quote?ticker=${ticker}`).then((r) => setQuote(r.data)).catch(fail);
    api.get(`/live/virtual?market=${market}`).then((r) => setData(r.data)).catch(fail);
  };
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, []);

  const order = async (side) => {
    setBusy(true);
    try {
      const r = await api.post("/live/virtual/order", { market, ticker, side, shares: Number(shares) });
      setMessage(`${side === "BUY" ? "Beli" : "Jual"} ${r.data.ticker} di harga ${money(r.data.price)} berhasil`);
      refresh();
    } catch (e) { fail(e); }
    setBusy(false);
  };

  return (
    <div>
      <div>{ticker}: <strong>{quote ? money(quote.price) : "..."}</strong> <span style={{ color: "#64748b" }}>{quote?.source} {quote?.time?.slice(0, 16).replace("T", " ")}</span></div>
      <input style={input} type="number" value={shares} onChange={(e) => setShares(e.target.value)} />
      <button disabled={busy} onClick={() => order("BUY")}>Beli virtual</button>{" "}
      <button disabled={busy} onClick={() => order("SELL")}>Jual virtual</button>
      <div style={{ color: "#f59e0b" }}>{message}</div>
      {data && (
        <>
          <div style={{ marginTop: 8 }}>Kas: {money(data.cash)} • Total: {money(data.total)} • Return: {data.return_pct}%</div>
          {data.positions.map((p) => (
            <div key={p.ticker} style={{ color: p.pl >= 0 ? "#10b981" : "#f43f5e" }}>
              {p.ticker} {p.shares} lbr @ {money(p.avg)}, sekarang {money(p.price)}, P/L {money(p.pl)}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
