import { useEffect, useState } from "react";
import axios from "axios";
import { TrendingUp, Wallet, RefreshCw, PlusCircle, Coins, BarChart3 } from "lucide-react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";

const API_URL = "http://127.0.0.1:8000";
const COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4"];

function formatMoney(amount, currency = "IDR") {
  return new Intl.NumberFormat(currency === "IDR" ? "id-ID" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "IDR" ? 0 : 2,
  }).format(amount || 0);
}

export default function App() {
  // State tab aktif: "IDX" atau "US"
  const [activeMarket, setActiveMarket] = useState("IDX");

  const [holdings, setHoldings] = useState([]);
  const [divSummary, setDivSummary] = useState({
    total_net_idr: 0,
    total_net_usd: 0,
    breakdown_by_ticker: {},
  });
  const [brokers, setBrokers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [txForm, setTxForm] = useState({
    broker_id: "",
    ticker: "BBCA.JK",
    market: "IDX",
    tx_type: "BUY",
    shares: 100,
    price: 9000,
    tx_date: new Date().toISOString().split("T")[0],
  });

  const [divForm, setDivForm] = useState({
    broker_id: "",
    ticker: "BBCA.JK",
    market: "IDX",
    gross_amount: 25000,
    tax_amount: 0,
    pay_date: new Date().toISOString().split("T")[0],
  });

  // Saat tab market diganti, otomatis sesuaikan form transaksi & dividen
  const switchMarket = (market) => {
    setActiveMarket(market);
    const defaultTicker = market === "IDX" ? "BBCA.JK" : "JEPI";
    setTxForm((prev) => ({
      ...prev,
      market,
      ticker: defaultTicker,
      shares: market === "IDX" ? 100 : 1,
      price: market === "IDX" ? 9000 : 55,
    }));
    setDivForm((prev) => ({
      ...prev,
      market,
      ticker: defaultTicker,
    }));
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [portRes, divRes, brokerRes] = await Promise.all([
        axios.get(`${API_URL}/portfolio/summary`),
        axios.get(`${API_URL}/dividends/summary`),
        axios.get(`${API_URL}/brokers`),
      ]);
      setHoldings(portRes.data.holdings || []);
      setDivSummary(
        divRes.data || { total_net_idr: 0, total_net_usd: 0, breakdown_by_ticker: {} }
      );
      setBrokers(brokerRes.data || []);

      if (brokerRes.data.length > 0) {
        const firstId = brokerRes.data[0].id;
        setTxForm((prev) => (prev.broker_id ? prev : { ...prev, broker_id: firstId }));
        setDivForm((prev) => (prev.broker_id ? prev : { ...prev, broker_id: firstId }));
      }
    } catch (err) {
      console.error("Gagal memuat data dari API:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSubmitTx = async (e) => {
    e.preventDefault();
    try {
      await axios.post(`${API_URL}/transactions`, {
        ...txForm,
        broker_id: Number(txForm.broker_id),
        shares: Number(txForm.shares),
        price: Number(txForm.price),
      });
      await loadData();
      alert(`Transaksi ${txForm.market} berhasil ditambahkan!`);
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal menambah transaksi");
    }
  };

  const handleSubmitDiv = async (e) => {
    e.preventDefault();
    try {
      await axios.post(`${API_URL}/dividends`, {
        ...divForm,
        broker_id: Number(divForm.broker_id),
        gross_amount: Number(divForm.gross_amount),
        tax_amount: Number(divForm.tax_amount),
      });
      await loadData();
      alert(`Dividen ${divForm.market} berhasil dicatat!`);
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal mencatat dividen");
    }
  };

  // --- FILTER DATA SESUAI TAB MARKET YANG AKTIF ---
  const activeCurrency = activeMarket === "IDX" ? "IDR" : "USD";
  const filteredHoldings = holdings.filter((h) => h.market === activeMarket);

  const totalMarketValue = filteredHoldings.reduce((sum, h) => sum + h.market_value, 0);
  const totalCostBasis = filteredHoldings.reduce((sum, h) => sum + h.total_cost, 0);
  const totalUnrealizedPL = totalMarketValue - totalCostBasis;
  const totalPLPct = totalCostBasis > 0 ? (totalUnrealizedPL / totalCostBasis) * 100 : 0;
  const isTotalProfit = totalUnrealizedPL >= 0;

  const totalNetDividend =
    activeMarket === "IDX" ? divSummary.total_net_idr : divSummary.total_net_usd;

  const allocationData = filteredHoldings.map((h) => ({
    name: h.ticker,
    value: Number(h.market_value.toFixed(2)),
  }));

  // Filter grafik dividen berdasarkan akhiran ".JK" untuk IDX, selain itu US
  const dividendChartData = Object.entries(divSummary.breakdown_by_ticker || {})
    .filter(([ticker]) =>
      activeMarket === "IDX" ? ticker.endsWith(".JK") : !ticker.endsWith(".JK")
    )
    .map(([ticker, amount]) => ({
      ticker,
      amount: Number(amount),
    }));

  const inputStyle = {
    padding: 10,
    borderRadius: 8,
    background: "#0f172a",
    color: "#fff",
    border: "1px solid #334155",
  };

  const tabButtonStyle = (isActive) => ({
    padding: "10px 20px",
    borderRadius: 10,
    border: isActive ? "1px solid #3b82f6" : "1px solid #334155",
    background: isActive ? "#2563eb" : "#1e293b",
    color: isActive ? "#ffffff" : "#94a3b8",
    fontWeight: 600,
    fontSize: 14,
    cursor: "pointer",
    transition: "all 0.2s ease",
  });

  return (
    <div style={{ maxWidth: 1120, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif", color: "#e2e8f0", background: "#0f172a", minHeight: "100vh" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16, marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24 }}>Personal Finance & Dividend Aggregator</h1>
          <p style={{ margin: "4px 0 0", color: "#94a3b8", fontSize: 14 }}>FastAPI + PostgreSQL + React Dashboard</p>
        </div>
        <button
          onClick={loadData}
          style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 16px", background: "#1e293b", color: "#fff", border: "1px solid #334155", borderRadius: 8, cursor: "pointer" }}
        >
          <RefreshCw size={16} /> Refresh Data
        </button>
      </header>

      {/* PEMILIH PORTOFOLIO: INDONESIA vs AMERIKA SERIKAT */}
      <div style={{ display: "flex", gap: 12, marginBottom: 24 }}>
        <button onClick={() => switchMarket("IDX")} style={tabButtonStyle(activeMarket === "IDX")}>
          Indonesia (IDX)
        </button>
        <button onClick={() => switchMarket("US")} style={tabButtonStyle(activeMarket === "US")}>
          Amerika Serikat (US)
        </button>
      </div>

      {/* KARTU RINGKASAN KHUSUS MARKET AKTIF */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginBottom: 24 }}>
        <div style={{ background: "#1e293b", padding: 18, borderRadius: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#94a3b8", fontSize: 13 }}>
            <Wallet size={16} /> Nilai Portofolio ({activeMarket})
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 8 }}>
            {formatMoney(totalMarketValue, activeCurrency)}
          </div>
        </div>

        <div style={{ background: "#1e293b", padding: 18, borderRadius: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#94a3b8", fontSize: 13 }}>
            <BarChart3 size={16} /> Total Modal ({activeMarket})
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 8 }}>
            {formatMoney(totalCostBasis, activeCurrency)}
          </div>
        </div>

        <div style={{ background: "#1e293b", padding: 18, borderRadius: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#94a3b8", fontSize: 13 }}>
            <TrendingUp size={16} /> Floating P/L ({activeMarket})
          </div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 8, color: isTotalProfit ? "#4ade80" : "#f87171" }}>
            {formatMoney(totalUnrealizedPL, activeCurrency)} ({totalPLPct.toFixed(2)}%)
          </div>
        </div>

        <div style={{ background: "#1e293b", padding: 18, borderRadius: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#94a3b8", fontSize: 13 }}>
            <Coins size={16} /> Dividen Bersih ({activeMarket})
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 8, color: "#4ade80" }}>
            {formatMoney(totalNetDividend, activeCurrency)}
          </div>
        </div>
      </div>

      {/* GRAFIK VISUALISASI */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16, marginBottom: 24 }}>
        <section style={{ background: "#1e293b", padding: 20, borderRadius: 12 }}>
          <h2 style={{ marginTop: 0, fontSize: 16 }}>Alokasi Portofolio {activeMarket}</h2>
          {allocationData.length === 0 ? (
            <p style={{ color: "#94a3b8", fontSize: 14 }}>Belum ada saham {activeMarket} untuk ditampilkan.</p>
          ) : (
            <div style={{ width: "100%", height: 240 }}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={allocationData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={50} outerRadius={85} label>
                    {allocationData.map((entry, idx) => (
                      <Cell key={entry.name} fill={COLORS[idx % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section style={{ background: "#1e293b", padding: 20, borderRadius: 12 }}>
          <h2 style={{ marginTop: 0, fontSize: 16 }}>Dividen Bersih {activeMarket} per Ticker</h2>
          {dividendChartData.length === 0 ? (
            <p style={{ color: "#94a3b8", fontSize: 14 }}>Belum ada riwayat dividen {activeMarket} tercatat.</p>
          ) : (
            <div style={{ width: "100%", height: 240 }}>
              <ResponsiveContainer>
                <BarChart data={dividendChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="ticker" stroke="#94a3b8" />
                  <YAxis stroke="#94a3b8" />
                  <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8 }} />
                  <Bar dataKey="amount" fill="#10b981" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* TABEL KEPEMILIKAN SAHAM */}
      <section style={{ background: "#1e293b", padding: 20, borderRadius: 12, marginBottom: 24, overflowX: "auto" }}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>
          Holdings {activeMarket === "IDX" ? "Indonesia (IDX)" : "Amerika Serikat (US)"}
        </h2>
        {loading ? (
          <p style={{ color: "#94a3b8" }}>Memuat data dari server...</p>
        ) : filteredHoldings.length === 0 ? (
          <p style={{ color: "#94a3b8" }}>Belum ada kepemilikan saham di market {activeMarket}.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #334155", textAlign: "left", color: "#94a3b8" }}>
                <th style={{ padding: "10px 8px" }}>Ticker</th>
                <th style={{ padding: "10px 8px" }}>Lembar</th>
                <th style={{ padding: "10px 8px" }}>Avg Price</th>
                <th style={{ padding: "10px 8px" }}>Harga Live</th>
                <th style={{ padding: "10px 8px" }}>Total Modal</th>
                <th style={{ padding: "10px 8px" }}>Nilai Pasar</th>
                <th style={{ padding: "10px 8px" }}>Floating P/L</th>
              </tr>
            </thead>
            <tbody>
              {filteredHoldings.map((h) => {
                const isProfit = h.unrealized_pl >= 0;
                return (
                  <tr key={h.ticker} style={{ borderBottom: "1px solid #334155" }}>
                    <td style={{ padding: "12px 8px", fontWeight: 600 }}>{h.ticker}</td>
                    <td style={{ padding: "12px 8px" }}>{h.shares}</td>
                    <td style={{ padding: "12px 8px" }}>{formatMoney(h.avg_price, h.currency)}</td>
                    <td style={{ padding: "12px 8px" }}>{formatMoney(h.current_price, h.currency)}</td>
                    <td style={{ padding: "12px 8px" }}>{formatMoney(h.total_cost, h.currency)}</td>
                    <td style={{ padding: "12px 8px" }}>{formatMoney(h.market_value, h.currency)}</td>
                    <td style={{ padding: "12px 8px", color: isProfit ? "#4ade80" : "#f87171", fontWeight: 600 }}>
                      {formatMoney(h.unrealized_pl, h.currency)} ({h.unrealized_pl_pct}%)
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {/* FORM TAMBAH TRANSAKSI */}
      <section style={{ background: "#1e293b", padding: 20, borderRadius: 12, marginBottom: 24 }}>
        <h2 style={{ marginTop: 0, fontSize: 18, display: "flex", alignItems: "center", gap: 8 }}>
          <PlusCircle size={18} /> Tambah Transaksi Baru ({activeMarket})
        </h2>
        <form onSubmit={handleSubmitTx} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
          <select value={txForm.broker_id} onChange={(e) => setTxForm({ ...txForm, broker_id: e.target.value })} required style={inputStyle}>
            {brokers.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          <input placeholder={activeMarket === "IDX" ? "Ticker (BBCA.JK)" : "Ticker (JEPI)"} value={txForm.ticker} onChange={(e) => setTxForm({ ...txForm, ticker: e.target.value })} required style={inputStyle} />
          <select value={txForm.market} onChange={(e) => setTxForm({ ...txForm, market: e.target.value })} style={inputStyle}>
            <option value="IDX">IDX</option>
            <option value="US">US</option>
          </select>
          <select value={txForm.tx_type} onChange={(e) => setTxForm({ ...txForm, tx_type: e.target.value })} style={inputStyle}>
            <option value="BUY">BUY</option>
            <option value="SELL">SELL</option>
          </select>
          <input type="number" step="any" placeholder="Lembar" value={txForm.shares} onChange={(e) => setTxForm({ ...txForm, shares: e.target.value })} required style={inputStyle} />
          <input type="number" step="any" placeholder="Harga/lembar" value={txForm.price} onChange={(e) => setTxForm({ ...txForm, price: e.target.value })} required style={inputStyle} />
          <input type="date" value={txForm.tx_date} onChange={(e) => setTxForm({ ...txForm, tx_date: e.target.value })} required style={inputStyle} />
          <button type="submit" style={{ padding: 10, borderRadius: 8, background: "#16a34a", color: "#fff", border: "none", fontWeight: 600, cursor: "pointer" }}>
            Simpan
          </button>
        </form>
      </section>

      {/* FORM CATAT DIVIDEN */}
      <section style={{ background: "#1e293b", padding: 20, borderRadius: 12 }}>
        <h2 style={{ marginTop: 0, fontSize: 18, display: "flex", alignItems: "center", gap: 8 }}>
          <Coins size={18} /> Catat Dividen Masuk ({activeMarket})
        </h2>
        <form onSubmit={handleSubmitDiv} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
          <select value={divForm.broker_id} onChange={(e) => setDivForm({ ...divForm, broker_id: e.target.value })} required style={inputStyle}>
            {brokers.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          <input placeholder={activeMarket === "IDX" ? "Ticker (BBRI.JK)" : "Ticker (JEPI)"} value={divForm.ticker} onChange={(e) => setDivForm({ ...divForm, ticker: e.target.value })} required style={inputStyle} />
          <select value={divForm.market} onChange={(e) => setDivForm({ ...divForm, market: e.target.value })} style={inputStyle}>
            <option value="IDX">IDX</option>
            <option value="US">US</option>
          </select>
          <input type="number" step="any" placeholder="Nominal Kotor" value={divForm.gross_amount} onChange={(e) => setDivForm({ ...divForm, gross_amount: e.target.value })} required style={inputStyle} />
          <input type="number" step="any" placeholder="Pajak" value={divForm.tax_amount} onChange={(e) => setDivForm({ ...divForm, tax_amount: e.target.value })} style={inputStyle} />
          <input type="date" value={divForm.pay_date} onChange={(e) => setDivForm({ ...divForm, pay_date: e.target.value })} required style={inputStyle} />
          <button type="submit" style={{ padding: 10, borderRadius: 8, background: "#0ea5e9", color: "#fff", border: "none", fontWeight: 600, cursor: "pointer" }}>
            Catat Dividen
          </button>
        </form>
      </section>
    </div>
  );
}