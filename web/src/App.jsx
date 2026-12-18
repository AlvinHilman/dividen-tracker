import { useEffect, useState } from "react";
import axios from "axios";
import {
  TrendingUp,
  Wallet,
  RefreshCw,
  PlusCircle,
  Coins,
  BarChart3,
  ArrowLeftRight,
  Trash2,
  Globe,
  Briefcase,
  FolderPlus,
} from "lucide-react";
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
  // Navigasi utama: "IDX" | "US" | "PORTFOLIO"
  const [activeTab, setActiveTab] = useState("IDX");
  // Sub-filter di dalam menu Portofolio: "ALL" | "IDX" | "US" | nama grup custom
  const [portfolioFilter, setPortfolioFilter] = useState("ALL");
  const [isPluangPlus, setIsPluangPlus] = useState(false);

  // Custom grouping saham (disimpan di localStorage agar awet saat refresh)
  const [customGroups, setCustomGroups] = useState(() => {
    try {
      const saved = localStorage.getItem("portfolio_custom_groups");
      return saved ? JSON.parse(saved) : ["Dividen Utama", "ETF / Passive", "Growth"];
    } catch {
      return ["Dividen Utama", "ETF / Passive", "Growth"];
    }
  });
  const [tickerGroupMap, setTickerGroupMap] = useState(() => {
    try {
      const saved = localStorage.getItem("portfolio_ticker_groups");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [newGroupName, setNewGroupName] = useState("");

  useEffect(() => {
    localStorage.setItem("portfolio_custom_groups", JSON.stringify(customGroups));
  }, [customGroups]);

  useEffect(() => {
    localStorage.setItem("portfolio_ticker_groups", JSON.stringify(tickerGroupMap));
  }, [tickerGroupMap]);

  const [holdings, setHoldings] = useState([]);
  const [divSummary, setDivSummary] = useState({
    total_net_idr: 0,
    total_net_usd: 0,
    breakdown_by_ticker: {},
  });
  const [balances, setBalances] = useState({
    stockbit_idr_balance: 0,
    pluang_idr_balance: 0,
    pluang_usd_balance: 0,
    avg_fx_rate: 0,
    idx_stamp_duty_total: 0,
  });
  const [liveFx, setLiveFx] = useState(18419);
  const [brokers, setBrokers] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [dividends, setDividends] = useState([]);
  const [walletTxs, setWalletTxs] = useState([]);
  const [loading, setLoading] = useState(true);

  const today = new Date().toISOString().split("T")[0];

  const [txForm, setTxForm] = useState({
    broker_id: "",
    ticker: "BBCA.JK",
    tx_type: "BUY",
    shares: 100,
    price: 9000,
    tx_date: today,
  });

  const [divForm, setDivForm] = useState({
    broker_id: "",
    ticker: "BBCA.JK",
    gross_amount: 25000,
    tax_amount: 0,
    pay_date: today,
  });

  const [walletForm, setWalletForm] = useState({
    broker_id: "",
    platform: "STOCKBIT",
    payment_method: "RDN",
    currency: "IDR",
    tx_type: "DEPOSIT",
    gross_amount: 1000000,
    fee_amount: 0,
    note: "",
    tx_date: today,
  });

  const [fxForm, setFxForm] = useState({
    broker_id: "",
    direction: "IDR_TO_USD",
    amount: 1000000,
    mid_market_rate: 18419,
    conv_date: today,
  });

  const switchTab = (tab) => {
    setActiveTab(tab);
    if (tab === "IDX" || tab === "US") {
      const defaultTicker = tab === "IDX" ? "BBCA.JK" : "JEPI";
      setTxForm((prev) => ({
        ...prev,
        ticker: defaultTicker,
        shares: tab === "IDX" ? 100 : 1,
        price: tab === "IDX" ? 9000 : 55,
      }));
      setDivForm((prev) => ({ ...prev, ticker: defaultTicker }));
    }
  };

  const loadData = async (plusFlag = isPluangPlus) => {
    setLoading(true);
    try {
      const [portRes, divRes, brokerRes, balRes, fxRes, txRes, divListRes, wtxRes] =
        await Promise.all([
          axios.get(`${API_URL}/portfolio/summary?is_pluang_plus=${plusFlag}`),
          axios.get(`${API_URL}/dividends/summary`),
          axios.get(`${API_URL}/brokers`),
          axios.get(`${API_URL}/wallet/balances?is_pluang_plus=${plusFlag}`),
          axios.get(`${API_URL}/fx/live`),
          axios.get(`${API_URL}/transactions`),
          axios.get(`${API_URL}/dividends`),
          axios.get(`${API_URL}/wallet/transactions`),
        ]);

      setHoldings(portRes.data.holdings || []);
      setDivSummary(
        divRes.data || { total_net_idr: 0, total_net_usd: 0, breakdown_by_ticker: {} }
      );
      setBrokers(brokerRes.data || []);
      setBalances(balRes.data || balances);
      const rate = fxRes.data?.rate || 18419;
      setLiveFx(rate);
      setFxForm((prev) => ({ ...prev, mid_market_rate: rate }));
      setTransactions(txRes.data || []);
      setDividends(divListRes.data || []);
      setWalletTxs(wtxRes.data || []);

      if (brokerRes.data.length > 0) {
        const firstId = brokerRes.data[0].id;
        const pluang = brokerRes.data.find((b) =>
          b.name.toUpperCase().includes("PLUANG")
        );
        const pluangId = pluang ? pluang.id : firstId;

        setTxForm((p) => (p.broker_id ? p : { ...p, broker_id: firstId }));
        setDivForm((p) => (p.broker_id ? p : { ...p, broker_id: firstId }));
        setWalletForm((p) => (p.broker_id ? p : { ...p, broker_id: firstId }));
        setFxForm((p) => (p.broker_id ? p : { ...p, broker_id: pluangId }));
      }
    } catch (err) {
      console.error("Gagal memuat data:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(isPluangPlus);
  }, [isPluangPlus]);

  const handleSubmitTx = async (e) => {
    e.preventDefault();
    const targetMarket = activeTab === "US" ? "US" : "IDX";
    try {
      await axios.post(`${API_URL}/transactions`, {
        ...txForm,
        market: targetMarket,
        broker_id: Number(txForm.broker_id),
        shares: Number(txForm.shares),
        price: Number(txForm.price),
      });
      await loadData();
      alert(`Transaksi ${targetMarket} berhasil disimpan!`);
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal menambah transaksi");
    }
  };

  const handleSubmitDiv = async (e) => {
    e.preventDefault();
    const targetMarket = activeTab === "US" ? "US" : "IDX";
    try {
      await axios.post(`${API_URL}/dividends`, {
        ...divForm,
        market: targetMarket,
        broker_id: Number(divForm.broker_id),
        gross_amount: Number(divForm.gross_amount),
        tax_amount: Number(divForm.tax_amount),
      });
      await loadData();
      alert(`Dividen ${targetMarket} berhasil dicatat!`);
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal mencatat dividen");
    }
  };

  const handleSubmitWallet = async (e) => {
    e.preventDefault();
    try {
      await axios.post(`${API_URL}/wallet/transactions`, {
        ...walletForm,
        broker_id: Number(walletForm.broker_id),
        gross_amount: Number(walletForm.gross_amount),
        fee_amount: Number(walletForm.fee_amount),
      });
      await loadData();
      alert("Transaksi wallet berhasil dicatat!");
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal mencatat wallet");
    }
  };

  const handleSubmitFx = async (e) => {
    e.preventDefault();
    try {
      await axios.post(`${API_URL}/wallet/convert`, {
        ...fxForm,
        broker_id: Number(fxForm.broker_id),
        amount: Number(fxForm.amount),
        mid_market_rate: Number(fxForm.mid_market_rate),
      });
      await loadData();
      alert("Konversi kurs berhasil!");
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal konversi kurs");
    }
  };

  const handleDelete = async (endpoint, id, label) => {
    if (!confirm(`Yakin ingin menghapus ${label} #${id}?`)) return;
    try {
      await axios.delete(`${API_URL}/${endpoint}/${id}`);
      await loadData();
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal menghapus data");
    }
  };

  // --- HELPER GRUP PORTOFOLIO ---
  const handleAddGroup = (e) => {
    if (e) e.preventDefault();
    const trimmed = newGroupName.trim();
    if (!trimmed) {
      alert("Masukkan nama grup terlebih dahulu!");
      return;
    }
    if (customGroups.some((g) => g.toLowerCase() === trimmed.toLowerCase())) {
      alert(`Grup "${trimmed}" sudah ada.`);
      return;
    }
    setCustomGroups((prev) => [...prev, trimmed]);
    setPortfolioFilter(trimmed); // otomatis pindah ke grup yang baru dibuat
    setNewGroupName("");
  };

  const handleDeleteGroup = (groupName, e) => {
    e.stopPropagation(); // supaya tidak ikut memicu klik filter grup
    if (!confirm(`Yakin ingin menghapus grup "${groupName}"?`)) return;

    setCustomGroups((prev) => prev.filter((g) => g !== groupName));

    // Bersihkan mapping saham yang sebelumnya ada di grup ini
    setTickerGroupMap((prev) => {
      const updated = { ...prev };
      Object.keys(updated).forEach((ticker) => {
        if (updated[ticker] === groupName) {
          delete updated[ticker];
        }
      });
      return updated;
    });

    // Kalau sedang memfilter grup yang dihapus, kembalikan ke Semua Saham
    if (portfolioFilter === groupName) {
      setPortfolioFilter("ALL");
    }
  };

  const handleAssignGroup = (ticker, groupName) => {
    setTickerGroupMap((prev) => ({
      ...prev,
      [ticker]: groupName,
    }));
  };

  // --- NET WORTH GABUNGAN ---
  const idxPortfolioValue = holdings
    .filter((h) => h.market === "IDX")
    .reduce((s, h) => s + h.market_value, 0);
  const usPortfolioValue = holdings
    .filter((h) => h.market === "US")
    .reduce((s, h) => s + h.market_value, 0);
  const totalNetWorthIDR =
    idxPortfolioValue +
    balances.stockbit_idr_balance +
    balances.pluang_idr_balance +
    (usPortfolioValue + balances.pluang_usd_balance) * liveFx;

  // --- FILTER UNTUK TAB IDX / US ---
  const activeCurrency = activeTab === "US" ? "USD" : "IDR";
  const filteredHoldings = holdings.filter((h) => h.market === activeTab);
  const filteredTransactions = transactions.filter((t) => t.market === activeTab);
  const filteredDividends = dividends.filter((d) => d.market === activeTab);

  const totalMarketValue = filteredHoldings.reduce((s, h) => s + h.market_value, 0);
  const totalCostBasis = filteredHoldings.reduce((s, h) => s + h.total_cost, 0);
  const totalUnrealizedPL = totalMarketValue - totalCostBasis;
  const totalPLPct =
    totalCostBasis > 0 ? (totalUnrealizedPL / totalCostBasis) * 100 : 0;
  const totalNetDividend =
    activeTab === "IDX" ? divSummary.total_net_idr : divSummary.total_net_usd;

  const allocationData = filteredHoldings.map((h) => ({
    name: h.ticker,
    value: Number(h.market_value.toFixed(2)),
  }));
  const dividendChartData = Object.entries(divSummary.breakdown_by_ticker || {})
    .filter(([t]) => (activeTab === "IDX" ? t.endsWith(".JK") : !t.endsWith(".JK")))
    .map(([ticker, amount]) => ({ ticker, amount: Number(amount) }));

  // --- FILTER UNTUK MENU PORTOFOLIO ---
  const portfolioHoldings = holdings.filter((h) => {
    if (portfolioFilter === "ALL") return true;
    if (portfolioFilter === "IDX") return h.market === "IDX";
    if (portfolioFilter === "US") return h.market === "US";
    return tickerGroupMap[h.ticker] === portfolioFilter;
  });

  const portfolioPieData = portfolioHoldings.map((h) => ({
    name: h.ticker,
    value: Number(
      (h.market === "US" ? h.market_value * liveFx : h.market_value).toFixed(0)
    ),
  }));

  const inputStyle = {
    padding: 10,
    borderRadius: 8,
    background: "#0f172a",
    color: "#fff",
    border: "1px solid #334155",
    width: "100%",
  };
  const cardStyle = { background: "#1e293b", padding: 18, borderRadius: 12 };
  const tabButtonStyle = (isActive) => ({
    padding: "10px 20px",
    borderRadius: 10,
    border: isActive ? "1px solid #3b82f6" : "1px solid #334155",
    background: isActive ? "#2563eb" : "#1e293b",
    color: isActive ? "#ffffff" : "#94a3b8",
    fontWeight: 600,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: 8,
  });

  return (
    <div
      style={{
        maxWidth: 1160,
        margin: "0 auto",
        padding: 24,
        fontFamily: "system-ui, sans-serif",
        color: "#e2e8f0",
        background: "#0f172a",
        minHeight: "100vh",
      }}
    >
      {/* HEADER */}
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 16,
          marginBottom: 20,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 24 }}>Dividend & Portfolio Aggregator</h1>
          <p style={{ margin: "4px 0 0", color: "#94a3b8", fontSize: 13 }}>
            Kurs Live:{" "}
            <strong style={{ color: "#38bdf8" }}>
              1 USD = {formatMoney(liveFx, "IDR")}
            </strong>{" "}
            • Avg FX Beli:{" "}
            <strong>
              {balances.avg_fx_rate > 0
                ? formatMoney(balances.avg_fx_rate, "IDR")
                : "-"}
            </strong>
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              background: "#1e293b",
              padding: "8px 14px",
              borderRadius: 8,
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            <input
              type="checkbox"
              checked={isPluangPlus}
              onChange={(e) => setIsPluangPlus(e.target.checked)}
            />
            Pluang Plus (Fee 0.20%)
          </label>
          <button
            onClick={() => loadData(isPluangPlus)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "10px 16px",
              background: "#2563eb",
              color: "#fff",
              border: "none",
              borderRadius: 8,
              cursor: "pointer",
            }}
          >
            <RefreshCw size={16} /> Refresh
          </button>
        </div>
      </header>

      {/* TOTAL NET WORTH + 3 WALLET */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 14,
          marginBottom: 24,
        }}
      >
        <div style={{ ...cardStyle, border: "1px solid #3b82f6" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#93c5fd", fontSize: 13 }}>
            <Globe size={16} /> Total Net Worth (Gabungan)
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 8 }}>
            {formatMoney(totalNetWorthIDR, "IDR")}
          </div>
        </div>
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#94a3b8", fontSize: 13 }}>
            <Wallet size={16} /> Wallet Stockbit (IDR)
          </div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 8 }}>
            {formatMoney(balances.stockbit_idr_balance, "IDR")}
          </div>
        </div>
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#94a3b8", fontSize: 13 }}>
            <Wallet size={16} /> Wallet Pluang (IDR Transit)
          </div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 8 }}>
            {formatMoney(balances.pluang_idr_balance, "IDR")}
          </div>
        </div>
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#94a3b8", fontSize: 13 }}>
            <Wallet size={16} /> Wallet Pluang (USD)
          </div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 8, color: "#38bdf8" }}>
            {formatMoney(balances.pluang_usd_balance, "USD")}
          </div>
        </div>
      </div>

      {/* MENU UTAMA: IDX | US | PORTOFOLIO */}
      <div style={{ display: "flex", gap: 12, marginBottom: 24, flexWrap: "wrap" }}>
        <button onClick={() => switchTab("IDX")} style={tabButtonStyle(activeTab === "IDX")}>
          Indonesia (IDX)
        </button>
        <button onClick={() => switchTab("US")} style={tabButtonStyle(activeTab === "US")}>
          Amerika Serikat (US)
        </button>
        <button
          onClick={() => switchTab("PORTFOLIO")}
          style={tabButtonStyle(activeTab === "PORTFOLIO")}
        >
          <Briefcase size={16} /> Portofolio
        </button>
      </div>

      {/* ================= TAMPILAN MENU PORTOFOLIO ================= */}
      {activeTab === "PORTFOLIO" ? (
        <div>
          {/* Filter Sub-Portofolio & Tambah Grup */}
          <section style={{ ...cardStyle, marginBottom: 24 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 12,
                marginBottom: 16,
              }}
            >
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {["ALL", "IDX", "US", ...customGroups].map((item) => {
                  const isCustomGroup = !["ALL", "IDX", "US"].includes(item);
                  const isActive = portfolioFilter === item;
                  return (
                    <div
                      key={item}
                      onClick={() => setPortfolioFilter(item)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "6px 14px",
                        borderRadius: 20,
                        border: isActive
                          ? "1px solid #38bdf8"
                          : "1px solid #334155",
                        background: isActive ? "#0284c7" : "#0f172a",
                        color: "#fff",
                        fontSize: 13,
                        cursor: "pointer",
                      }}
                    >
                      <span>
                        {item === "ALL"
                          ? "Semua Saham"
                          : item === "IDX"
                          ? "Portofolio IDR"
                          : item === "US"
                          ? "Portofolio USD"
                          : item}
                      </span>

                      {isCustomGroup && (
                        <button
                          type="button"
                          onClick={(e) => handleDeleteGroup(item, e)}
                          title={`Hapus grup ${item}`}
                          style={{
                            background: "transparent",
                            border: "none",
                            color: "#f87171",
                            cursor: "pointer",
                            fontSize: 15,
                            fontWeight: 700,
                            padding: 0,
                            lineHeight: 1,
                          }}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <form onSubmit={handleAddGroup} style={{ display: "flex", gap: 8 }}>
                <input
                  type="text"
                  placeholder="Nama grup baru..."
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  style={{ ...inputStyle, width: 180, padding: "6px 10px" }}
                />
                <button
                  type="submit"
                  onClick={handleAddGroup}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "6px 12px",
                    borderRadius: 8,
                    background: "#16a34a",
                    color: "#fff",
                    border: "none",
                    cursor: "pointer",
                    fontSize: 13,
                  }}
                >
                  <FolderPlus size={15} /> Buat Grup
                </button>
              </form>
            </div>

            <div style={{ width: "100%", height: 240 }}>
              {portfolioPieData.length === 0 ? (
                <p style={{ color: "#94a3b8", fontSize: 14 }}>
                  Tidak ada saham di filter / grup ini.
                </p>
              ) : (
                <ResponsiveContainer>
                  <PieChart>
                    <Pie
                      data={portfolioPieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={55}
                      outerRadius={90}
                      label
                    >
                      {portfolioPieData.map((entry, idx) => (
                        <Cell
                          key={entry.name}
                          fill={COLORS[idx % COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val) => formatMoney(val, "IDR")}
                      contentStyle={{
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 8,
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>

          {/* Tabel Semua Saham + Pengelompokan */}
          <section style={{ ...cardStyle, overflowX: "auto" }}>
            <h2 style={{ marginTop: 0, fontSize: 18 }}>
              Daftar Saham —{" "}
              {portfolioFilter === "ALL"
                ? "Semua Market"
                : portfolioFilter === "IDX"
                ? "Khusus IDR (IDX)"
                : portfolioFilter === "US"
                ? "Khusus USD (US)"
                : `Grup: ${portfolioFilter}`}
            </h2>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #334155", textAlign: "left", color: "#94a3b8" }}>
                  <th style={{ padding: 8 }}>Ticker</th>
                  <th style={{ padding: 8 }}>Market</th>
                  <th style={{ padding: 8 }}>Lembar</th>
                  <th style={{ padding: 8 }}>Nilai Pasar</th>
                  <th style={{ padding: 8 }}>Estimasi (IDR)</th>
                  <th style={{ padding: 8 }}>Floating P/L</th>
                  <th style={{ padding: 8 }}>Grup Portofolio</th>
                </tr>
              </thead>
              <tbody>
                {portfolioHoldings.map((h) => {
                  const estIdr =
                    h.market === "US" ? h.market_value * liveFx : h.market_value;
                  return (
                    <tr key={h.ticker} style={{ borderBottom: "1px solid #334155" }}>
                      <td style={{ padding: 10, fontWeight: 600 }}>{h.ticker}</td>
                      <td style={{ padding: 10 }}>{h.market}</td>
                      <td style={{ padding: 10 }}>{h.shares}</td>
                      <td style={{ padding: 10 }}>
                        {formatMoney(h.market_value, h.currency)}
                      </td>
                      <td style={{ padding: 10, color: "#93c5fd" }}>
                        {formatMoney(estIdr, "IDR")}
                      </td>
                      <td
                        style={{
                          padding: 10,
                          color: h.unrealized_pl >= 0 ? "#4ade80" : "#f87171",
                          fontWeight: 600,
                        }}
                      >
                        {formatMoney(h.unrealized_pl, h.currency)} ({h.unrealized_pl_pct}%)
                      </td>
                      <td style={{ padding: 10 }}>
                        <select
                          value={tickerGroupMap[h.ticker] || ""}
                          onChange={(e) =>
                            handleAssignGroup(h.ticker, e.target.value)
                          }
                          style={{ ...inputStyle, padding: "6px 8px", width: 150 }}
                        >
                          <option value="">-- Tanpa Grup --</option>
                          {customGroups.map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </div>
      ) : (
        /* ================= TAMPILAN MARKET IDX ATAU US ================= */
        <div>
          {/* RINGKASAN MARKET AKTIF */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: 14,
              marginBottom: 24,
            }}
          >
            <div style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#94a3b8", fontSize: 13 }}>
                <Wallet size={16} /> Nilai Portofolio ({activeTab})
              </div>
              <div style={{ fontSize: 20, fontWeight: 700, marginTop: 8 }}>
                {formatMoney(totalMarketValue, activeCurrency)}
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#94a3b8", fontSize: 13 }}>
                <BarChart3 size={16} /> Total Modal ({activeTab})
              </div>
              <div style={{ fontSize: 20, fontWeight: 700, marginTop: 8 }}>
                {formatMoney(totalCostBasis, activeCurrency)}
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#94a3b8", fontSize: 13 }}>
                <TrendingUp size={16} /> Floating P/L ({activeTab})
              </div>
              <div
                style={{
                  fontSize: 19,
                  fontWeight: 700,
                  marginTop: 8,
                  color: totalUnrealizedPL >= 0 ? "#4ade80" : "#f87171",
                }}
              >
                {formatMoney(totalUnrealizedPL, activeCurrency)} ({totalPLPct.toFixed(2)}%)
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#94a3b8", fontSize: 13 }}>
                <Coins size={16} /> Dividen Bersih ({activeTab})
              </div>
              <div style={{ fontSize: 20, fontWeight: 700, marginTop: 8, color: "#4ade80" }}>
                {formatMoney(totalNetDividend, activeCurrency)}
              </div>
            </div>
          </div>

          {/* GRAFIK */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
              gap: 16,
              marginBottom: 24,
            }}
          >
            <section style={cardStyle}>
              <h2 style={{ marginTop: 0, fontSize: 16 }}>
                Alokasi Portofolio {activeTab}
              </h2>
              {allocationData.length === 0 ? (
                <p style={{ color: "#94a3b8", fontSize: 14 }}>
                  Belum ada saham {activeTab}.
                </p>
              ) : (
                <div style={{ width: "100%", height: 220 }}>
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie
                        data={allocationData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={80}
                        label
                      >
                        {allocationData.map((entry, idx) => (
                          <Cell
                            key={entry.name}
                            fill={COLORS[idx % COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          background: "#0f172a",
                          border: "1px solid #334155",
                          borderRadius: 8,
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section style={cardStyle}>
              <h2 style={{ marginTop: 0, fontSize: 16 }}>
                Dividen Bersih {activeTab} per Ticker
              </h2>
              {dividendChartData.length === 0 ? (
                <p style={{ color: "#94a3b8", fontSize: 14 }}>
                  Belum ada dividen {activeTab}.
                </p>
              ) : (
                <div style={{ width: "100%", height: 220 }}>
                  <ResponsiveContainer>
                    <BarChart data={dividendChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                      <XAxis dataKey="ticker" stroke="#94a3b8" />
                      <YAxis stroke="#94a3b8" />
                      <Tooltip
                        contentStyle={{
                          background: "#0f172a",
                          border: "1px solid #334155",
                          borderRadius: 8,
                        }}
                      />
                      <Bar dataKey="amount" fill="#10b981" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          {/* HOLDINGS KHUSUS MARKET AKTIF */}
          <section style={{ ...cardStyle, marginBottom: 24, overflowX: "auto" }}>
            <h2 style={{ marginTop: 0, fontSize: 18 }}>Holdings ({activeTab})</h2>
            {loading ? (
              <p style={{ color: "#94a3b8" }}>Memuat...</p>
            ) : filteredHoldings.length === 0 ? (
              <p style={{ color: "#94a3b8" }}>
                Belum ada kepemilikan saham di {activeTab}.
              </p>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155", textAlign: "left", color: "#94a3b8" }}>
                    <th style={{ padding: 8 }}>Ticker</th>
                    <th style={{ padding: 8 }}>Lembar</th>
                    <th style={{ padding: 8 }}>Avg Price</th>
                    <th style={{ padding: 8 }}>Harga Live</th>
                    <th style={{ padding: 8 }}>Total Modal</th>
                    <th style={{ padding: 8 }}>Nilai Pasar</th>
                    <th style={{ padding: 8 }}>Floating P/L</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHoldings.map((h) => (
                    <tr key={h.ticker} style={{ borderBottom: "1px solid #334155" }}>
                      <td style={{ padding: 10, fontWeight: 600 }}>{h.ticker}</td>
                      <td style={{ padding: 10 }}>{h.shares}</td>
                      <td style={{ padding: 10 }}>
                        {formatMoney(h.avg_price, h.currency)}
                      </td>
                      <td style={{ padding: 10 }}>
                        {formatMoney(h.current_price, h.currency)}
                      </td>
                      <td style={{ padding: 10 }}>
                        {formatMoney(h.total_cost, h.currency)}
                      </td>
                      <td style={{ padding: 10 }}>
                        {formatMoney(h.market_value, h.currency)}
                      </td>
                      <td
                        style={{
                          padding: 10,
                          color: h.unrealized_pl >= 0 ? "#4ade80" : "#f87171",
                          fontWeight: 600,
                        }}
                      >
                        {formatMoney(h.unrealized_pl, h.currency)} ({h.unrealized_pl_pct}%)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* FORM WALLET & FX */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))",
              gap: 16,
              marginBottom: 24,
            }}
          >
            <section style={cardStyle}>
              <h2 style={{ marginTop: 0, fontSize: 16, display: "flex", alignItems: "center", gap: 8 }}>
                <Wallet size={18} /> Top Up / Withdraw Wallet
              </h2>
              <form onSubmit={handleSubmitWallet} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <select value={walletForm.broker_id} onChange={(e) => setWalletForm({ ...walletForm, broker_id: e.target.value })} style={inputStyle}>
                  {brokers.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
                <select value={walletForm.platform} onChange={(e) => setWalletForm({ ...walletForm, platform: e.target.value })} style={inputStyle}>
                  <option value="STOCKBIT">Stockbit</option>
                  <option value="PLUANG">Pluang</option>
                </select>
                <select value={walletForm.payment_method} onChange={(e) => setWalletForm({ ...walletForm, payment_method: e.target.value })} style={inputStyle}>
                  <option value="RDN">RDN (Stockbit - Gratis)</option>
                  <option value="BCA_DIRECT">BCA Direct (Pluang - Gratis)</option>
                  <option value="VA_BCA_BRI_MDR">VA BCA/BRI/Mandiri (Pluang)</option>
                  <option value="GOPAY">GoPay (Pluang - 1.665%)</option>
                  <option value="USD_DIRECT">Direct Deposit USD</option>
                </select>
                <select value={walletForm.tx_type} onChange={(e) => setWalletForm({ ...walletForm, tx_type: e.target.value })} style={inputStyle}>
                  <option value="DEPOSIT">DEPOSIT</option>
                  <option value="WITHDRAW">WITHDRAW</option>
                </select>
                <input type="number" step="any" placeholder="Nominal Kotor" value={walletForm.gross_amount} onChange={(e) => setWalletForm({ ...walletForm, gross_amount: e.target.value })} required style={inputStyle} />
                <input type="date" value={walletForm.tx_date} onChange={(e) => setWalletForm({ ...walletForm, tx_date: e.target.value })} required style={inputStyle} />
                <button type="submit" style={{ gridColumn: "1 / -1", padding: 10, borderRadius: 8, background: "#2563eb", color: "#fff", border: "none", fontWeight: 600, cursor: "pointer" }}>
                  Simpan Transaksi Wallet
                </button>
              </form>
            </section>

            {activeTab === "US" && (
              <section style={cardStyle}>
                <h2 style={{ marginTop: 0, fontSize: 16, display: "flex", alignItems: "center", gap: 8 }}>
                  <ArrowLeftRight size={18} /> Konversi Kurs Pluang (IDR ↔ USD)
                </h2>
                <form onSubmit={handleSubmitFx} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <select value={fxForm.broker_id} onChange={(e) => setFxForm({ ...fxForm, broker_id: e.target.value })} style={inputStyle}>
                    {brokers.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                  <select value={fxForm.direction} onChange={(e) => setFxForm({ ...fxForm, direction: e.target.value })} style={inputStyle}>
                    <option value="IDR_TO_USD">IDR → USD</option>
                    <option value="USD_TO_IDR">USD → IDR</option>
                  </select>
                  <input type="number" step="any" placeholder="Nominal Sumber" value={fxForm.amount} onChange={(e) => setFxForm({ ...fxForm, amount: e.target.value })} required style={inputStyle} />
                  <input type="number" step="any" placeholder="Kurs Mid-Market" value={fxForm.mid_market_rate} onChange={(e) => setFxForm({ ...fxForm, mid_market_rate: e.target.value })} required style={inputStyle} />
                  <input type="date" value={fxForm.conv_date} onChange={(e) => setFxForm({ ...fxForm, conv_date: e.target.value })} required style={{ ...inputStyle, gridColumn: "1 / -1" }} />
                  <button type="submit" style={{ gridColumn: "1 / -1", padding: 10, borderRadius: 8, background: "#0ea5e9", color: "#fff", border: "none", fontWeight: 600, cursor: "pointer" }}>
                    Konversi (Spread 0.2775%)
                  </button>
                </form>
              </section>
            )}
          </div>

          {/* FORM TRANSAKSI & DIVIDEN (TERKUNCI SESUAI MARKET AKTIF) */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))",
              gap: 16,
              marginBottom: 24,
            }}
          >
            <section style={cardStyle}>
              <h2 style={{ marginTop: 0, fontSize: 16, display: "flex", alignItems: "center", gap: 8 }}>
                <PlusCircle size={18} /> Tambah Transaksi Saham {activeTab}
              </h2>
              <form onSubmit={handleSubmitTx} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <select value={txForm.broker_id} onChange={(e) => setTxForm({ ...txForm, broker_id: e.target.value })} style={inputStyle}>
                  {brokers.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
                <input placeholder={activeTab === "IDX" ? "BBCA.JK" : "JEPI"} value={txForm.ticker} onChange={(e) => setTxForm({ ...txForm, ticker: e.target.value })} required style={inputStyle} />
                <select value={txForm.tx_type} onChange={(e) => setTxForm({ ...txForm, tx_type: e.target.value })} style={inputStyle}>
                  <option value="BUY">BUY</option>
                  <option value="SELL">SELL</option>
                </select>
                <input type="number" step="any" placeholder="Lembar" value={txForm.shares} onChange={(e) => setTxForm({ ...txForm, shares: e.target.value })} required style={inputStyle} />
                <input type="number" step="any" placeholder={`Harga (${activeCurrency})`} value={txForm.price} onChange={(e) => setTxForm({ ...txForm, price: e.target.value })} required style={inputStyle} />
                <input type="date" value={txForm.tx_date} onChange={(e) => setTxForm({ ...txForm, tx_date: e.target.value })} required style={inputStyle} />
                <button type="submit" style={{ gridColumn: "1 / -1", padding: 10, borderRadius: 8, background: "#16a34a", color: "#fff", border: "none", fontWeight: 600, cursor: "pointer" }}>
                  Simpan Transaksi {activeTab}
                </button>
              </form>
            </section>

            <section style={cardStyle}>
              <h2 style={{ marginTop: 0, fontSize: 16, display: "flex", alignItems: "center", gap: 8 }}>
                <Coins size={18} /> Catat Dividen {activeTab}
              </h2>
              <form onSubmit={handleSubmitDiv} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <select value={divForm.broker_id} onChange={(e) => setDivForm({ ...divForm, broker_id: e.target.value })} style={inputStyle}>
                  {brokers.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
                <input placeholder={activeTab === "IDX" ? "BBRI.JK" : "JEPI"} value={divForm.ticker} onChange={(e) => setDivForm({ ...divForm, ticker: e.target.value })} required style={inputStyle} />
                <input type="number" step="any" placeholder={`Nominal Kotor (${activeCurrency})`} value={divForm.gross_amount} onChange={(e) => setDivForm({ ...divForm, gross_amount: e.target.value })} required style={inputStyle} />
                <input type="number" step="any" placeholder={`Pajak (${activeCurrency})`} value={divForm.tax_amount} onChange={(e) => setDivForm({ ...divForm, tax_amount: e.target.value })} style={inputStyle} />
                <input type="date" value={divForm.pay_date} onChange={(e) => setDivForm({ ...divForm, pay_date: e.target.value })} required style={{ ...inputStyle, gridColumn: "1 / -1" }} />
                <button type="submit" style={{ gridColumn: "1 / -1", padding: 10, borderRadius: 8, background: "#10b981", color: "#fff", border: "none", fontWeight: 600, cursor: "pointer" }}>
                  Catat Dividen {activeTab}
                </button>
              </form>
            </section>
          </div>

          {/* RIWAYAT TRANSAKSI (TERFILTER SESUAI TAB) */}
          <section style={{ ...cardStyle, overflowX: "auto", marginBottom: 24 }}>
            <h2 style={{ marginTop: 0, fontSize: 16 }}>
              Riwayat Transaksi Saham {activeTab}
            </h2>
            {filteredTransactions.length === 0 ? (
              <p style={{ color: "#94a3b8", fontSize: 14 }}>
                Belum ada riwayat transaksi {activeTab}.
              </p>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155", textAlign: "left", color: "#94a3b8" }}>
                    <th style={{ padding: 8 }}>Tanggal</th>
                    <th style={{ padding: 8 }}>Ticker</th>
                    <th style={{ padding: 8 }}>Tipe</th>
                    <th style={{ padding: 8 }}>Lembar</th>
                    <th style={{ padding: 8 }}>Harga</th>
                    <th style={{ padding: 8 }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTransactions.slice(0, 10).map((t) => (
                    <tr key={t.id} style={{ borderBottom: "1px solid #334155" }}>
                      <td style={{ padding: 8 }}>{t.tx_date}</td>
                      <td style={{ padding: 8, fontWeight: 600 }}>{t.ticker}</td>
                      <td style={{ padding: 8, color: t.tx_type === "BUY" ? "#4ade80" : "#f87171" }}>
                        {t.tx_type}
                      </td>
                      <td style={{ padding: 8 }}>{t.shares}</td>
                      <td style={{ padding: 8 }}>{formatMoney(t.price, activeCurrency)}</td>
                      <td style={{ padding: 8 }}>
                        <button onClick={() => handleDelete("transactions", t.id, "transaksi")} style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 6, padding: "4px 8px", cursor: "pointer" }}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* RIWAYAT DIVIDEN (TERFILTER) & WALLET */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16 }}>
            <section style={{ ...cardStyle, overflowX: "auto" }}>
              <h2 style={{ marginTop: 0, fontSize: 16 }}>Riwayat Dividen {activeTab}</h2>
              {filteredDividends.length === 0 ? (
                <p style={{ color: "#94a3b8", fontSize: 14 }}>
                  Belum ada riwayat dividen {activeTab}.
                </p>
              ) : (
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid #334155", textAlign: "left", color: "#94a3b8" }}>
                      <th style={{ padding: 8 }}>Tanggal</th>
                      <th style={{ padding: 8 }}>Ticker</th>
                      <th style={{ padding: 8 }}>Net</th>
                      <th style={{ padding: 8 }}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDividends.slice(0, 10).map((d) => (
                      <tr key={d.id} style={{ borderBottom: "1px solid #334155" }}>
                        <td style={{ padding: 8 }}>{d.pay_date}</td>
                        <td style={{ padding: 8, fontWeight: 600 }}>{d.ticker}</td>
                        <td style={{ padding: 8, color: "#4ade80" }}>
                          {formatMoney(d.net_amount, activeCurrency)}
                        </td>
                        <td style={{ padding: 8 }}>
                          <button onClick={() => handleDelete("dividends", d.id, "dividen")} style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 6, padding: "4px 8px", cursor: "pointer" }}>
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section style={{ ...cardStyle, overflowX: "auto" }}>
              <h2 style={{ marginTop: 0, fontSize: 16 }}>Riwayat Wallet</h2>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155", textAlign: "left", color: "#94a3b8" }}>
                    <th style={{ padding: 8 }}>Tanggal</th>
                    <th style={{ padding: 8 }}>Tipe</th>
                    <th style={{ padding: 8 }}>Net</th>
                    <th style={{ padding: 8 }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {walletTxs.slice(0, 10).map((w) => (
                    <tr key={w.id} style={{ borderBottom: "1px solid #334155" }}>
                      <td style={{ padding: 8 }}>{w.tx_date}</td>
                      <td style={{ padding: 8 }}>{w.tx_type}</td>
                      <td style={{ padding: 8 }}>{formatMoney(w.net_amount, w.currency)}</td>
                      <td style={{ padding: 8 }}>
                        <button onClick={() => handleDelete("wallet/transactions", w.id, "wallet")} style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 6, padding: "4px 8px", cursor: "pointer" }}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}