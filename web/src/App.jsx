import { useEffect, useState, useRef } from "react";
import axios from "axios";
import {
  Wallet,
  RefreshCw,
  PlusCircle,
  ArrowLeftRight,
  Trash2,
  Briefcase,
  FolderPlus,
  LogOut,
  Pencil,
  Search,
  Star,
  Plus,
  X,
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
  LineChart,
  Line,
} from "recharts";
import MiniSparkline from "./components/MiniSparkline";
import IncomePanel from "./components/IncomePanel";
import ToolsPanel from "./components/ToolsPanel";
import { calcIdxFee, calcUsFee, calcWalletFee, calcFxConversion } from "./utils/fees";

const API_URL = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
const COLORS = ["#10b981", "#3b82f6", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4"];

const api = axios.create({ baseURL: API_URL });
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("auth_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

function formatMoney(amount, currency = "IDR") {
  return new Intl.NumberFormat(currency === "IDR" ? "id-ID" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "IDR" ? 0 : 2,
  }).format(amount || 0);
}

export default function App() {
  // --- AUTH ---
  const [token, setToken] = useState(localStorage.getItem("auth_token") || "");
  const [user, setUser] = useState(null);
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ username: "", email: "", password: "" });

  // --- NAVIGASI TERMINAL ---
  const [market, setMarket] = useState("IDX");
  const [leftTab, setLeftTab] = useState("portfolio");
  const [topTab, setTopTab] = useState("chart");
  const [bottomTab, setBottomTab] = useState("stocks");
  const [portfolioFilter, setPortfolioFilter] = useState("ALL");
  const [isPluangPlus, setIsPluangPlus] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // --- WATCHLIST (PostgreSQL) ---
  const [watchlist, setWatchlist] = useState({ IDX: [], US: [] });
  const [newWatchTicker, setNewWatchTicker] = useState("");

  // --- DATA API ---
  const [holdings, setHoldings] = useState([]);
  const [divSummary, setDivSummary] = useState({ total_net_idr: 0, total_net_usd: 0, breakdown_by_ticker: {} });
  const [divAnalytics, setDivAnalytics] = useState({ monthly: [] });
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
  const [groups, setGroups] = useState([]);
  const [assignments, setAssignments] = useState({});
  const [loading, setLoading] = useState(false);

  // --- SELECTED STOCK & CHART ---
  const [selectedTicker, setSelectedTicker] = useState("BBCA.JK");
  const [stockPeriod, setStockPeriod] = useState("6mo");
  const [stockDetail, setStockDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [sparks, setSparks] = useState({});
  const detailRequest = useRef(0);

  // --- FORMS ---
  const today = new Date().toLocaleDateString("en-CA");
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupTarget, setNewGroupTarget] = useState(0);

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

  // --- AUTH ---
  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    try {
      const endpoint = authMode === "login" ? "/auth/login" : "/auth/register";
      const payload =
        authMode === "login"
          ? { username: authForm.username, password: authForm.password }
          : authForm;
      const res = await axios.post(`${API_URL}${endpoint}`, payload);
      localStorage.setItem("auth_token", res.data.access_token);
      setToken(res.data.access_token);
      setUser(res.data.user);
      setAuthForm({ username: "", email: "", password: "" });
    } catch (err) {
      alert(err.response?.data?.detail || "Autentikasi gagal");
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("auth_token");
    setToken("");
    setUser(null);
    setHoldings([]);
    setTransactions([]);
    setDividends([]);
    setWalletTxs([]);
    setGroups([]);
    setWatchlist({ IDX: [], US: [] });
  };

  // --- LOAD DATA ---
  const loadData = async (plusFlag = isPluangPlus) => {
    if (!token) return;
    setLoading(true);
    try {
      const [
        meRes,
        portRes,
        divRes,
        analyticsRes,
        brokerRes,
        balRes,
        fxRes,
        txRes,
        divListRes,
        wtxRes,
        grpRes,
        assignRes,
        watchRes,
      ] = await Promise.all([
        api.get("/auth/me"),
        api.get(`/portfolio/summary?is_pluang_plus=${plusFlag}`),
        api.get("/dividends/summary"),
        api.get("/dividends/analytics"),
        api.get("/brokers"),
        api.get(`/wallet/balances?is_pluang_plus=${plusFlag}`),
        api.get("/fx/live"),
        api.get("/transactions"),
        api.get("/dividends"),
        api.get("/wallet/transactions"),
        api.get("/groups"),
        api.get("/groups/assignments"),
        api.get("/watchlist"),
      ]);

      setUser(meRes.data);
      setHoldings(portRes.data.holdings || []);
      setDivSummary(divRes.data || { total_net_idr: 0, total_net_usd: 0, breakdown_by_ticker: {} });
      setDivAnalytics(analyticsRes.data || { monthly: [] });
      setBrokers(brokerRes.data || []);
      setBalances(balRes.data || balances);
      const rate = fxRes.data?.rate || 18419;
      setLiveFx(rate);
      setFxForm((p) => ({ ...p, mid_market_rate: rate }));
      setTransactions(txRes.data || []);
      setDividends(divListRes.data || []);
      setWalletTxs(wtxRes.data || []);
      setGroups(grpRes.data || []);
      setAssignments(assignRes.data || {});
      setWatchlist(watchRes.data || { IDX: [], US: [] });

      if (brokerRes.data.length > 0) {
        const firstId = brokerRes.data[0].id;
        const pluang = brokerRes.data.find((b) => b.name.toUpperCase().includes("PLUANG"));
        const pluangId = pluang ? pluang.id : firstId;
        setTxForm((p) => (p.broker_id ? p : { ...p, broker_id: firstId }));
        setDivForm((p) => (p.broker_id ? p : { ...p, broker_id: firstId }));
        setWalletForm((p) => (p.broker_id ? p : { ...p, broker_id: firstId }));
        setFxForm((p) => (p.broker_id ? p : { ...p, broker_id: pluangId }));
      }
    } catch (err) {
      if (err.response?.status === 401) handleLogout();
      else console.error("Gagal memuat data:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) loadData(isPluangPlus);
  }, [token, isPluangPlus]);

  // --- LOAD STOCK DETAIL ---
  const loadStockDetail = async (ticker, period = stockPeriod) => {
    if (!token || !ticker) return;
    setSelectedTicker(ticker);
    setStockPeriod(period);
    setDetailLoading(true);
    setDetailError("");
    setStockDetail(null);
    const request = ++detailRequest.current;
    try {
      const res = await api.get(`/stocks/${ticker}/detail?period=${period}`, { timeout: 30000 });
      if (request === detailRequest.current) setStockDetail(res.data);
    } catch (err) {
      console.error("Gagal memuat chart:", err);
      if (request === detailRequest.current) setDetailError(err.response?.data?.detail || "Chart gagal dimuat. Cek terminal backend.");
    } finally {
      if (request === detailRequest.current) setDetailLoading(false);
    }
  };

  const sparkKey = [...new Set([...holdings.map((h) => h.ticker), ...watchlist.IDX, ...watchlist.US])].join(",");
  useEffect(() => {
    if (!token || !sparkKey) return;
    api.get(`/market/sparklines?tickers=${sparkKey}`).then((r) => setSparks(r.data)).catch(() => {});
  }, [token, sparkKey]);

  useEffect(() => {
    if (token && selectedTicker) loadStockDetail(selectedTicker, stockPeriod);
  }, [token]);

  // --- SWITCH MARKET ---
  const handleSwitchMarket = (m) => {
    setMarket(m);
    const firstHolding = holdings.find((h) => h.market === m);
    const nextTicker = firstHolding?.ticker || watchlist[m]?.[0] || (m === "IDX" ? "BBCA.JK" : "QQQ");
    setTxForm((p) => ({ ...p, ticker: nextTicker, shares: m === "IDX" ? 100 : 1 }));
    setDivForm((p) => ({ ...p, ticker: nextTicker }));
    loadStockDetail(nextTicker, stockPeriod);
  };

  const selectStock = (ticker) => {
    setTxForm((p) => ({ ...p, ticker }));
    setDivForm((p) => ({ ...p, ticker }));
    loadStockDetail(ticker, stockPeriod);
    if (topTab !== "chart" && topTab !== "corp" && topTab !== "dividend") {
      setTopTab("chart");
    }
  };

  // --- WATCHLIST (POSTGRESQL) ---
  const handleAddWatchlist = async (e) => {
    e.preventDefault();
    const cleaned = newWatchTicker.trim().toUpperCase();
    if (!cleaned) return;
    try {
      const res = await api.post("/watchlist", { market, ticker: cleaned });
      const saved = res.data.ticker;
      setWatchlist((prev) => ({
        ...prev,
        [market]: prev[market].includes(saved) ? prev[market] : [...prev[market], saved],
      }));
      setNewWatchTicker("");
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal menambahkan ke watchlist");
    }
  };

  const handleRemoveWatchlist = async (ticker, e) => {
    e.stopPropagation();
    try {
      await api.delete(`/watchlist/${market}/${ticker}`);
      setWatchlist((prev) => ({
        ...prev,
        [market]: prev[market].filter((t) => t !== ticker),
      }));
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal menghapus dari watchlist");
    }
  };

  // --- CRUD HANDLERS ---
  const handleSubmitTx = async (e) => {
    e.preventDefault();
    try {
      await api.post("/transactions", {
        ...txForm,
        market,
        broker_id: Number(txForm.broker_id),
        shares: Number(txForm.shares),
        price: Number(txForm.price),
      });
      await loadData();
      alert(`Transaksi ${market} berhasil disimpan!`);
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal menyimpan transaksi");
    }
  };

  const handleEditTx = async (t) => {
    const newShares = prompt(`Ubah jumlah lembar untuk ${t.ticker}:`, t.shares);
    if (newShares === null) return;
    const newPrice = prompt(`Ubah harga per lembar untuk ${t.ticker}:`, t.price);
    if (newPrice === null) return;
    try {
      await api.put(`/transactions/${t.id}`, { shares: Number(newShares), price: Number(newPrice) });
      await loadData();
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal mengedit transaksi");
    }
  };

  const handleSubmitDiv = async (e) => {
    e.preventDefault();
    try {
      await api.post("/dividends", {
        ...divForm,
        market,
        broker_id: Number(divForm.broker_id),
        gross_amount: Number(divForm.gross_amount),
        tax_amount: Number(divForm.tax_amount),
      });
      await loadData();
      alert(`Dividen ${market} berhasil dicatat!`);
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal mencatat dividen");
    }
  };

  const handleEditDiv = async (d) => {
    const newGross = prompt(`Ubah nominal kotor dividen ${d.ticker}:`, d.gross_amount);
    if (newGross === null) return;
    const newTax = prompt(`Ubah pajak dividen ${d.ticker}:`, d.tax_amount);
    if (newTax === null) return;
    try {
      await api.put(`/dividends/${d.id}`, { gross_amount: Number(newGross), tax_amount: Number(newTax) });
      await loadData();
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal mengedit dividen");
    }
  };

  const handleSubmitWallet = async (e) => {
    e.preventDefault();
    try {
      await api.post("/wallet/transactions", {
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
      await api.post("/wallet/convert", {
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
      await api.delete(`/${endpoint}/${id}`);
      await loadData();
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal menghapus data");
    }
  };

  const handleAddGroup = async (e) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    try {
      const res = await api.post("/groups", { name: newGroupName.trim(), target_pct: Number(newGroupTarget) || 0 });
      setGroups((prev) => [...prev, res.data]);
      setPortfolioFilter(res.data.id);
      setNewGroupName("");
      setNewGroupTarget(0);
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal membuat grup");
    }
  };

  const handleDeleteGroup = async (grp, e) => {
    e.stopPropagation();
    if (!confirm(`Yakin ingin menghapus grup "${grp.name}"?`)) return;
    try {
      await api.delete(`/groups/${grp.id}`);
      if (portfolioFilter === grp.id) setPortfolioFilter("ALL");
      await loadData();
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal menghapus grup");
    }
  };

  const handleAssignGroup = async (ticker, groupIdVal) => {
    const groupId = groupIdVal ? Number(groupIdVal) : null;
    try {
      await api.post("/groups/assign", { ticker, group_id: groupId });
      setAssignments((prev) => ({ ...prev, [ticker]: groupId }));
    } catch (err) {
      alert(err.response?.data?.detail || "Gagal memindahkan grup");
    }
  };

  // --- LOGIN VIEW ---
  const inputStyle = {
    padding: "8px 10px",
    borderRadius: 6,
    background: "#0f1215",
    color: "#e2e8f0",
    border: "1px solid #2a3038",
    width: "100%",
    fontSize: 12,
    boxSizing: "border-box",
  };

  if (!token) {
    return (
      <div style={{ minHeight: "100vh", background: "#121417", color: "#e2e8f0", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ background: "#181b20", border: "1px solid #2a3038", borderRadius: 12, padding: 28, width: "100%", maxWidth: 380 }}>
          <h1 style={{ margin: "0 0 6px", fontSize: 20, color: "#10b981" }}>StockTerminal</h1>
          <p style={{ margin: "0 0 20px", fontSize: 12, color: "#94a3b8" }}>
            {authMode === "login" ? "Masuk ke akun portofolio kamu" : "Daftar akun baru"}
          </p>
          <form onSubmit={handleAuthSubmit} style={{ display: "grid", gap: 12 }}>
            <input placeholder="Username" value={authForm.username} onChange={(e) => setAuthForm({ ...authForm, username: e.target.value })} required style={inputStyle} />
            {authMode === "register" && (
              <input type="email" placeholder="Email" value={authForm.email} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} required style={inputStyle} />
            )}
            <input type="password" placeholder="Password" value={authForm.password} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} required style={inputStyle} />
            <button type="submit" style={{ padding: 10, borderRadius: 6, background: "#10b981", color: "#052e16", border: "none", fontWeight: 700, cursor: "pointer" }}>
              {authMode === "login" ? "Masuk" : "Daftar"}
            </button>
          </form>
          <button
            onClick={() => setAuthMode(authMode === "login" ? "register" : "login")}
            style={{ marginTop: 14, width: "100%", background: "transparent", border: "none", color: "#38bdf8", cursor: "pointer", fontSize: 12 }}
          >
            {authMode === "login" ? "Belum punya akun? Daftar di sini" : "Sudah punya akun? Masuk di sini"}
          </button>
        </div>
      </div>
    );
  }

  // --- COMPUTED ---
  const activeCurrency = market === "US" ? "USD" : "IDR";
  const marketHoldings = holdings.filter((h) => h.market === market);
  const marketTransactions = transactions
    .filter((t) => t.market === market)
    .filter((t) => !searchQuery || t.ticker.toLowerCase().includes(searchQuery.toLowerCase()));
  const marketDividends = dividends
    .filter((d) => d.market === market)
    .filter((d) => !searchQuery || d.ticker.toLowerCase().includes(searchQuery.toLowerCase()));

  const totalMarketValue = marketHoldings.reduce((s, h) => s + h.market_value, 0);
  const totalCostBasis = marketHoldings.reduce((s, h) => s + h.total_cost, 0);
  const totalUnrealizedPL = totalMarketValue - totalCostBasis;
  const totalPLPct = totalCostBasis > 0 ? (totalUnrealizedPL / totalCostBasis) * 100 : 0;
  const totalNetDividend = market === "IDX" ? divSummary.total_net_idr : divSummary.total_net_usd;

  const tradingBalance = market === "IDX" ? balances.stockbit_idr_balance : balances.pluang_usd_balance;
  const totalEquity = tradingBalance + totalMarketValue;

  const dividendMonthlyData = (divAnalytics.monthly || []).map((m) => ({
    month: m.month,
    amount: market === "IDX" ? m.idx : m.usd,
  }));

  const currentHolding = holdings.find((h) => h.ticker === selectedTicker);
  const latestChartPrice = stockDetail?.chart?.length > 0 ? stockDetail.chart[stockDetail.chart.length - 1].close : currentHolding?.current_price || 0;

  const portfolioFiltered = holdings.filter((h) => {
    if (portfolioFilter === "ALL") return true;
    if (portfolioFilter === "IDX") return h.market === "IDX";
    if (portfolioFilter === "US") return h.market === "US";
    return assignments[h.ticker] === portfolioFilter;
  });

  const pieData = portfolioFiltered.map((h) => ({
    name: h.ticker,
    value: Number((h.market === "US" ? h.market_value * liveFx : h.market_value).toFixed(0)),
  }));

  const estTx =
    market === "IDX"
      ? calcIdxFee(txForm.tx_type, txForm.shares, txForm.price)
      : calcUsFee(txForm.tx_type, txForm.shares, txForm.price, isPluangPlus);
  const estWallet = calcWalletFee(walletForm.payment_method, walletForm.gross_amount);
  const estFx = calcFxConversion(fxForm.direction, fxForm.amount, fxForm.mid_market_rate);

  const railBtn = (active) => ({
    background: "transparent",
    border: "none",
    color: active ? "#10b981" : "#64748b",
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 4,
    fontSize: 10,
    padding: "6px 2px",
  });

  return (
    <div style={{ display: "flex", height: "100vh", width: "100vw", overflow: "hidden", background: "#121417", color: "#e2e8f0", fontFamily: "system-ui, sans-serif" }}>
      {/* 1. FAR-LEFT ICON RAIL */}
      <aside style={{ width: 62, background: "#181b20", borderRight: "1px solid #262b33", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-between", padding: "12px 0", flexShrink: 0 }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
          <div style={{ width: 34, height: 34, borderRadius: 8, background: "rgba(16,185,129,0.18)", color: "#10b981", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 14 }}>
            ST
          </div>
          <button onClick={() => setLeftTab("watchlist")} style={railBtn(leftTab === "watchlist")}>
            <Star size={18} /> Watchlist
          </button>
          <button onClick={() => setLeftTab("portfolio")} style={railBtn(leftTab === "portfolio")}>
            <Briefcase size={18} /> Portfolio
          </button>
          <button onClick={() => setTopTab("trade")} style={railBtn(topTab === "trade")}>
            <PlusCircle size={18} /> Order
          </button>
          <button onClick={() => setTopTab("wallet")} style={railBtn(topTab === "wallet")}>
            <Wallet size={18} /> Wallet
          </button>
          <button onClick={() => setBottomTab("groups")} style={railBtn(bottomTab === "groups")}>
            <FolderPlus size={18} /> Groups
          </button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
          <button onClick={() => loadData(isPluangPlus)} title="Refresh" style={railBtn(false)}>
            <RefreshCw size={16} /> Sync
          </button>
          <button onClick={handleLogout} title="Logout" style={{ ...railBtn(false), color: "#f87171" }}>
            <LogOut size={16} /> Exit
          </button>
        </div>
      </aside>

      {/* MAIN CONTAINER */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* 2. TOP HEADER BAR */}
        <header style={{ height: 46, background: "#181b20", borderBottom: "1px solid #262b33", padding: "0 16px", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontWeight: 800, fontSize: 15, color: "#fff" }}>{selectedTicker}</span>
            <span style={{ fontSize: 12, color: "#94a3b8" }}>{stockDetail?.name || (detailLoading || loading ? "Memuat..." : selectedTicker)}</span>
            <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 4, background: "rgba(16,185,129,0.15)", color: "#10b981", border: "1px solid rgba(16,185,129,0.3)", fontWeight: 600 }}>
              {market === "IDX" ? "IDX • Stockbit" : "US • Pluang"}
            </span>
            {stockDetail?.sector && (
              <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 4, background: "#232830", color: "#94a3b8" }}>
                {stockDetail.sector}
              </span>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 11, color: "#94a3b8" }}>
            <span>Kurs: <strong style={{ color: "#38bdf8" }}>{formatMoney(liveFx, "IDR")}</strong></span>
            <span>Pluang IDR: <strong style={{ color: "#e2e8f0" }}>{formatMoney(balances.pluang_idr_balance, "IDR")}</strong></span>
            <label style={{ display: "flex", alignItems: "center", gap: 5, cursor: "pointer", color: "#e2e8f0" }}>
              <input type="checkbox" checked={isPluangPlus} onChange={(e) => setIsPluangPlus(e.target.checked)} />
              Plus
            </label>
            <span style={{ color: "#cbd5e1" }}>{user?.username}</span>
          </div>
        </header>

        {/* WORKSPACE SPLIT */}
        <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
          {/* 3. LEFT PANEL: SAHAM ID / US + PORTFOLIO / WATCHLIST */}
          <aside style={{ width: 295, background: "#15181c", borderRight: "1px solid #262b33", display: "flex", flexDirection: "column", flexShrink: 0 }}>
            <div style={{ padding: 10, borderBottom: "1px solid #262b33" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", background: "#0f1215", padding: 3, borderRadius: 7, gap: 3 }}>
                <button
                  onClick={() => handleSwitchMarket("IDX")}
                  style={{
                    padding: "6px 0",
                    borderRadius: 5,
                    border: "none",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                    background: market === "IDX" ? "#10b981" : "transparent",
                    color: market === "IDX" ? "#052e16" : "#94a3b8",
                  }}
                >
                  Saham ID
                </button>
                <button
                  onClick={() => handleSwitchMarket("US")}
                  style={{
                    padding: "6px 0",
                    borderRadius: 5,
                    border: "none",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                    background: market === "US" ? "#3b82f6" : "transparent",
                    color: market === "US" ? "#fff" : "#94a3b8",
                  }}
                >
                  Saham US
                </button>
              </div>

              <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                <button
                  onClick={() => setLeftTab("watchlist")}
                  style={{
                    flex: 1,
                    padding: "5px 8px",
                    borderRadius: 16,
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                    border: leftTab === "watchlist" ? "1px solid #10b981" : "1px solid #2a3038",
                    background: leftTab === "watchlist" ? "rgba(16,185,129,0.12)" : "transparent",
                    color: leftTab === "watchlist" ? "#10b981" : "#94a3b8",
                  }}
                >
                  Watchlist ({watchlist[market].length})
                </button>
                <button
                  onClick={() => setLeftTab("portfolio")}
                  style={{
                    flex: 1,
                    padding: "5px 8px",
                    borderRadius: 16,
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                    border: leftTab === "portfolio" ? "1px solid #10b981" : "1px solid #2a3038",
                    background: leftTab === "portfolio" ? "rgba(16,185,129,0.12)" : "transparent",
                    color: leftTab === "portfolio" ? "#10b981" : "#94a3b8",
                  }}
                >
                  Portfolio ({marketHoldings.length})
                </button>
              </div>

              {leftTab === "watchlist" && (
                <form onSubmit={handleAddWatchlist} style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <input
                    placeholder={market === "IDX" ? "Tambah (cth: TLKM.JK)" : "Tambah (cth: AMDY)"}
                    value={newWatchTicker}
                    onChange={(e) => setNewWatchTicker(e.target.value)}
                    style={{ ...inputStyle, padding: "5px 8px" }}
                  />
                  <button type="submit" style={{ background: "#10b981", border: "none", borderRadius: 6, color: "#052e16", padding: "0 10px", cursor: "pointer", fontWeight: 700 }}>
                    <Plus size={14} />
                  </button>
                </form>
              )}
            </div>

            <div style={{ flex: 1, overflowY: "auto" }}>
              {leftTab === "portfolio" ? (
                marketHoldings.length === 0 ? (
                  <p style={{ padding: 16, fontSize: 12, color: "#64748b" }}>Belum ada kepemilikan saham {market}.</p>
                ) : (
                  marketHoldings.map((h) => {
                    const isUp = h.unrealized_pl >= 0;
                    const active = selectedTicker === h.ticker;
                    return (
                      <div
                        key={h.ticker}
                        onClick={() => selectStock(h.ticker)}
                        style={{
                          padding: "10px 12px",
                          borderBottom: "1px solid #1e232a",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                          cursor: "pointer",
                          background: active ? "#1f242c" : "transparent",
                        }}
                      >
                        <div style={{ minWidth: 85 }}>
                          <div style={{ fontWeight: 700, fontSize: 12, color: "#fff" }}>{h.ticker}</div>
                          <div style={{ fontSize: 10, color: "#64748b" }}>{h.shares} lbr</div>
                        </div>
                        <MiniSparkline data={sparks[h.ticker]} />
                        <div style={{ textAlign: "right", minWidth: 80 }}>
                          <div style={{ fontWeight: 600, fontSize: 12, color: "#fff" }}>{formatMoney(h.current_price, h.currency)}</div>
                          <div style={{ fontSize: 10, color: isUp ? "#10b981" : "#f43f5e" }}>
                            {isUp ? "+" : ""}{h.unrealized_pl_pct}%
                          </div>
                        </div>
                      </div>
                    );
                  })
                )
              ) : (
                watchlist[market].map((t) => {
                  const h = holdings.find((item) => item.ticker === t);
                  const active = selectedTicker === t;
                  return (
                    <div
                      key={t}
                      onClick={() => selectStock(t)}
                      style={{
                        padding: "10px 12px",
                        borderBottom: "1px solid #1e232a",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        cursor: "pointer",
                        background: active ? "#1f242c" : "transparent",
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 12, color: "#fff" }}>{t}</div>
                        <div style={{ fontSize: 10, color: "#64748b" }}>{h ? "Dimiliki" : "Pantauan"}</div>
                      </div>
                      <MiniSparkline data={sparks[t]} />
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        {h && (
                          <div style={{ textAlign: "right" }}>
                            <div style={{ fontWeight: 600, fontSize: 12, color: "#fff" }}>{formatMoney(h.current_price, h.currency)}</div>
                            <div style={{ fontSize: 10, color: h.unrealized_pl >= 0 ? "#10b981" : "#f43f5e" }}>
                              {h.unrealized_pl >= 0 ? "+" : ""}{h.unrealized_pl_pct}%
                            </div>
                          </div>
                        )}
                        <button
                          onClick={(e) => handleRemoveWatchlist(t, e)}
                          style={{ background: "transparent", border: "none", color: "#64748b", cursor: "pointer", padding: 2 }}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* 4. RIGHT WORKSPACE */}
          <main style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <section style={{ flex: 1.15, display: "flex", flexDirection: "column", borderBottom: "2px solid #262b33", overflow: "hidden", background: "#121417" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid #262b33", padding: "0 16px", background: "#16191e", flexShrink: 0 }}>
                <div style={{ display: "flex", gap: 18 }}>
                  {[
                    ["chart", "Overview & Chart"],
                    ["income", "Income"],
                    ["tools", "Tools"],
                    ["corp", "Corp. Action"],
                    ["dividend", "Analitik Dividen"],
                    ["trade", "Input Transaksi / Dividen"],
                    ["wallet", "Wallet & FX"],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => setTopTab(key)}
                      style={{
                        background: "transparent",
                        border: "none",
                        borderBottom: topTab === key ? "2px solid #10b981" : "2px solid transparent",
                        color: topTab === key ? "#10b981" : "#94a3b8",
                        fontSize: 12,
                        fontWeight: 600,
                        padding: "9px 0",
                        cursor: "pointer",
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {topTab === "chart" && (
                  <div style={{ display: "flex", gap: 4 }}>
                    {["1mo", "3mo", "6mo", "1y", "5y"].map((p) => (
                      <button
                        key={p}
                        onClick={() => loadStockDetail(selectedTicker, p)}
                        style={{
                          padding: "3px 8px",
                          borderRadius: 4,
                          fontSize: 11,
                          border: "none",
                          cursor: "pointer",
                          background: stockPeriod === p ? "#2a3038" : "transparent",
                          color: stockPeriod === p ? "#10b981" : "#94a3b8",
                          fontWeight: 600,
                        }}
                      >
                        {p.toUpperCase()}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ flex: 1, padding: 14, overflowY: "auto" }}>
                {topTab === "chart" && (
                  <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 14, marginBottom: 8 }}>
                      <span style={{ fontSize: 22, fontWeight: 800, color: "#fff" }}>
                        {formatMoney(latestChartPrice, stockDetail?.currency || activeCurrency)}
                      </span>
                      {stockDetail && (
                        <span style={{ fontSize: 11, color: "#94a3b8" }}>
                          Div Yield: <strong style={{ color: "#10b981" }}>{stockDetail.dividend_yield_pct}%</strong> • P/E:{" "}
                          <strong style={{ color: "#e2e8f0" }}>{stockDetail.trailing_pe ?? "-"}</strong> • PBV: {stockDetail.price_to_book ?? "-"} • ROE: {stockDetail.roe_pct ?? "-"}% • Vol: {stockDetail.chart?.at(-1)?.volume?.toLocaleString("id-ID") ?? "-"}
                        </span>
                      )}
                    </div>
                    <div style={{ flex: 1, minHeight: 160 }}>
                      {detailLoading ? (
                        <div style={{ color: "#64748b", fontSize: 13 }}>Memuat grafik {selectedTicker}...</div>
                      ) : detailError ? (
                        <div style={{ color: "#f43f5e", fontSize: 13 }}>{detailError} <button onClick={() => loadStockDetail(selectedTicker, stockPeriod)}>Coba lagi</button></div>
                      ) : stockDetail?.chart?.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={stockDetail.chart}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#1e232a" />
                            <XAxis dataKey="date" stroke="#64748b" tick={{ fontSize: 10 }} />
                            <YAxis stroke="#64748b" domain={["auto", "auto"]} tick={{ fontSize: 10 }} orientation="right" />
                            <Tooltip contentStyle={{ background: "#181b20", border: "1px solid #2a3038", borderRadius: 6, fontSize: 12 }} />
                            <Line type="monotone" dataKey="close" stroke="#10b981" strokeWidth={2} dot={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      ) : (
                        <div style={{ color: "#64748b", fontSize: 13 }}>Data grafik tidak tersedia untuk {selectedTicker}.</div>
                      )}
                    </div>
                  </div>
                )}

                {topTab === "income" && (
                  <IncomePanel api={api} market={market} holdings={holdings} formatMoney={formatMoney} />
                )}

                {topTab === "tools" && (
                  <ToolsPanel api={api} ticker={selectedTicker} market={market} />
                )}

                {topTab === "corp" && (
                  stockDetail?.corporate_actions?.length > 0 ? (
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid #262b33", textAlign: "left", color: "#64748b" }}>
                          <th style={{ padding: 6 }}>Tanggal</th>
                          <th style={{ padding: 6 }}>Jenis Aksi</th>
                          <th style={{ padding: 6 }}>Nilai</th>
                        </tr>
                      </thead>
                      <tbody>
                        {stockDetail.corporate_actions.map((ca, idx) => (
                          <tr key={idx} style={{ borderBottom: "1px solid #1e232a" }}>
                            <td style={{ padding: 6 }}>{ca.date}</td>
                            <td style={{ padding: 6, color: ca.type === "DIVIDEND" ? "#10b981" : "#facc15", fontWeight: 600 }}>
                              {ca.type === "DIVIDEND" ? "Dividen" : "Stock Split"}
                            </td>
                            <td style={{ padding: 6 }}>{ca.type === "DIVIDEND" ? formatMoney(ca.value, stockDetail.currency) : `${ca.value}x`}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p style={{ color: "#64748b", fontSize: 12 }}>Tidak ada corporate action terbaru untuk {selectedTicker}.</p>
                  )
                )}

                {topTab === "dividend" && (
                  <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
                    <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 8 }}>
                      Total Dividen Bersih {market}: <strong style={{ color: "#10b981" }}>{formatMoney(totalNetDividend, activeCurrency)}</strong>
                    </div>
                    <div style={{ flex: 1, minHeight: 160 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={dividendMonthlyData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#1e232a" />
                          <XAxis dataKey="month" stroke="#64748b" tick={{ fontSize: 10 }} />
                          <YAxis stroke="#64748b" tick={{ fontSize: 10 }} />
                          <Tooltip contentStyle={{ background: "#181b20", border: "1px solid #2a3038", borderRadius: 6, fontSize: 12 }} />
                          <Bar dataKey="amount" fill="#10b981" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {topTab === "trade" && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                    <form onSubmit={handleSubmitTx} style={{ background: "#181b20", padding: 12, borderRadius: 8, border: "1px solid #262b33", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <div style={{ gridColumn: "1 / -1", fontSize: 12, fontWeight: 700, color: "#10b981" }}>Transaksi Saham {market}</div>
                      <select value={txForm.broker_id} onChange={(e) => setTxForm({ ...txForm, broker_id: e.target.value })} style={inputStyle}>
                        {brokers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                      </select>
                      <input placeholder="Ticker" value={txForm.ticker} onChange={(e) => setTxForm({ ...txForm, ticker: e.target.value })} required style={inputStyle} />
                      <select value={txForm.tx_type} onChange={(e) => setTxForm({ ...txForm, tx_type: e.target.value })} style={inputStyle}>
                        <option value="BUY">BUY</option>
                        <option value="SELL">SELL</option>
                      </select>
                      <input type="number" step="any" placeholder="Lembar" value={txForm.shares} onChange={(e) => setTxForm({ ...txForm, shares: e.target.value })} required style={inputStyle} />
                      <input type="number" step="any" placeholder={`Harga (${activeCurrency})`} value={txForm.price} onChange={(e) => setTxForm({ ...txForm, price: e.target.value })} required style={inputStyle} />
                      <input type="date" value={txForm.tx_date} onChange={(e) => setTxForm({ ...txForm, tx_date: e.target.value })} required style={inputStyle} />
                      <div style={{ gridColumn: "1 / -1", background: "#0f1215", border: "1px solid #262b33", borderRadius: 6, padding: "7px 10px", fontSize: 11, color: "#94a3b8", display: "flex", justifyContent: "space-between" }}>
                        <span>Est. Fee{market === "IDX" && estTx.stampDuty > 0 ? " + Meterai" : ""}: <strong style={{ color: "#facc15" }}>{formatMoney(estTx.totalFee, activeCurrency)}</strong></span>
                        <span>Total {txForm.tx_type === "BUY" ? "Keluar" : "Masuk"}: <strong style={{ color: "#fff" }}>{formatMoney(estTx.net, activeCurrency)}</strong></span>
                      </div>
                      <button type="submit" style={{ gridColumn: "1 / -1", padding: 8, borderRadius: 6, background: "#10b981", color: "#052e16", border: "none", fontWeight: 700, cursor: "pointer", fontSize: 12 }}>
                        Simpan Transaksi
                      </button>
                    </form>

                    <form onSubmit={handleSubmitDiv} style={{ background: "#181b20", padding: 12, borderRadius: 8, border: "1px solid #262b33", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <div style={{ gridColumn: "1 / -1", fontSize: 12, fontWeight: 700, color: "#38bdf8" }}>Catat Dividen {market}</div>
                      <select value={divForm.broker_id} onChange={(e) => setDivForm({ ...divForm, broker_id: e.target.value })} style={inputStyle}>
                        {brokers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                      </select>
                      <input placeholder="Ticker" value={divForm.ticker} onChange={(e) => setDivForm({ ...divForm, ticker: e.target.value })} required style={inputStyle} />
                      <input type="number" step="any" placeholder="Nominal Kotor" value={divForm.gross_amount} onChange={(e) => setDivForm({ ...divForm, gross_amount: e.target.value })} required style={inputStyle} />
                      <input type="number" step="any" placeholder="Pajak" value={divForm.tax_amount} onChange={(e) => setDivForm({ ...divForm, tax_amount: e.target.value })} style={inputStyle} />
                      <input type="date" value={divForm.pay_date} onChange={(e) => setDivForm({ ...divForm, pay_date: e.target.value })} required style={{ ...inputStyle, gridColumn: "1 / -1" }} />
                      <button type="submit" style={{ gridColumn: "1 / -1", padding: 8, borderRadius: 6, background: "#0ea5e9", color: "#fff", border: "none", fontWeight: 700, cursor: "pointer", fontSize: 12 }}>
                        Catat Dividen
                      </button>
                    </form>
                  </div>
                )}

                {topTab === "wallet" && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                    <form onSubmit={handleSubmitWallet} style={{ background: "#181b20", padding: 12, borderRadius: 8, border: "1px solid #262b33", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <div style={{ gridColumn: "1 / -1", fontSize: 12, fontWeight: 700, color: "#10b981", display: "flex", alignItems: "center", gap: 6 }}>
                        <Wallet size={14} /> Top Up / Withdraw Wallet
                      </div>
                      <select value={walletForm.broker_id} onChange={(e) => setWalletForm({ ...walletForm, broker_id: e.target.value })} style={inputStyle}>
                        {brokers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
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
                      <div style={{ gridColumn: "1 / -1", background: "#0f1215", border: "1px solid #262b33", borderRadius: 6, padding: "7px 10px", fontSize: 11, color: "#94a3b8", display: "flex", justifyContent: "space-between" }}>
                        <span>Biaya Admin + PPN: <strong style={{ color: "#facc15" }}>{formatMoney(estWallet.fee, "IDR")}</strong></span>
                        <span>Saldo Masuk: <strong style={{ color: "#10b981" }}>{formatMoney(estWallet.net, "IDR")}</strong></span>
                      </div>
                      <button type="submit" style={{ gridColumn: "1 / -1", padding: 8, borderRadius: 6, background: "#2563eb", color: "#fff", border: "none", fontWeight: 700, cursor: "pointer", fontSize: 12 }}>
                        Simpan Wallet
                      </button>
                    </form>

                    <form onSubmit={handleSubmitFx} style={{ background: "#181b20", padding: 12, borderRadius: 8, border: "1px solid #262b33", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <div style={{ gridColumn: "1 / -1", fontSize: 12, fontWeight: 700, color: "#38bdf8", display: "flex", alignItems: "center", gap: 6 }}>
                        <ArrowLeftRight size={14} /> Konversi Kurs Pluang (Spread 0.2775%)
                      </div>
                      <select value={fxForm.broker_id} onChange={(e) => setFxForm({ ...fxForm, broker_id: e.target.value })} style={inputStyle}>
                        {brokers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                      </select>
                      <select value={fxForm.direction} onChange={(e) => setFxForm({ ...fxForm, direction: e.target.value })} style={inputStyle}>
                        <option value="IDR_TO_USD">IDR → USD</option>
                        <option value="USD_TO_IDR">USD → IDR</option>
                      </select>
                      <input type="number" step="any" placeholder="Nominal" value={fxForm.amount} onChange={(e) => setFxForm({ ...fxForm, amount: e.target.value })} required style={inputStyle} />
                      <input type="number" step="any" placeholder="Kurs Mid-Market" value={fxForm.mid_market_rate} onChange={(e) => setFxForm({ ...fxForm, mid_market_rate: e.target.value })} required style={inputStyle} />
                      <input type="date" value={fxForm.conv_date} onChange={(e) => setFxForm({ ...fxForm, conv_date: e.target.value })} required style={{ ...inputStyle, gridColumn: "1 / -1" }} />
                      <div style={{ gridColumn: "1 / -1", background: "#0f1215", border: "1px solid #262b33", borderRadius: 6, padding: "7px 10px", fontSize: 11, color: "#94a3b8", display: "flex", justifyContent: "space-between" }}>
                        <span>Kurs Efektif: <strong style={{ color: "#fff" }}>{formatMoney(estFx.effectiveRate, "IDR")}</strong></span>
                        <span>Estimasi Diterima: <strong style={{ color: "#38bdf8" }}>{formatMoney(estFx.received, estFx.currency)}</strong></span>
                      </div>
                      <button type="submit" style={{ gridColumn: "1 / -1", padding: 8, borderRadius: 6, background: "#0ea5e9", color: "#fff", border: "none", fontWeight: 700, cursor: "pointer", fontSize: 12 }}>
                        Konversi Sekarang
                      </button>
                    </form>
                  </div>
                )}
              </div>
            </section>

            {/* BAWAH: PORTOFOLIO */}
            <section style={{ flex: 1, display: "flex", flexDirection: "column", background: "#15181c", overflow: "hidden" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0 16px", borderBottom: "1px solid #262b33", background: "#181b20", flexShrink: 0 }}>
                <div style={{ display: "flex", gap: 18 }}>
                  {[
                    ["stocks", "Stocks"],
                    ["orders", "Order / History"],
                    ["dividends", "Dividends"],
                    ["wallet", "Wallet Log"],
                    ["groups", "Groups & Rebalance"],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => setBottomTab(key)}
                      style={{
                        background: "transparent",
                        border: "none",
                        borderBottom: bottomTab === key ? "2px solid #10b981" : "2px solid transparent",
                        color: bottomTab === key ? "#10b981" : "#94a3b8",
                        fontSize: 12,
                        fontWeight: 600,
                        padding: "8px 0",
                        cursor: "pointer",
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {(bottomTab === "orders" || bottomTab === "dividends") && (
                  <div style={{ display: "flex", alignItems: "center", gap: 5, background: "#0f1215", padding: "3px 8px", borderRadius: 5, border: "1px solid #2a3038" }}>
                    <Search size={12} color="#64748b" />
                    <input
                      placeholder="Filter ticker..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      style={{ background: "transparent", border: "none", color: "#fff", fontSize: 11, outline: "none", width: 100 }}
                    />
                  </div>
                )}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8, padding: "8px 16px", background: "#181b20", borderBottom: "1px solid #262b33", textAlign: "center", flexShrink: 0 }}>
                <div>
                  <div style={{ fontSize: 10, color: "#64748b" }}>Trading Balance ({activeCurrency})</div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#fff" }}>{formatMoney(tradingBalance, activeCurrency)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 10, color: "#64748b" }}>Invested ({market})</div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#fff" }}>{formatMoney(totalCostBasis, activeCurrency)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 10, color: "#64748b" }}>Market Value</div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#fff" }}>{formatMoney(totalMarketValue, activeCurrency)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 10, color: "#64748b" }}>P&L ({market})</div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: totalUnrealizedPL >= 0 ? "#10b981" : "#f43f5e" }}>
                    {formatMoney(totalUnrealizedPL, activeCurrency)} ({totalPLPct.toFixed(2)}%)
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 10, color: "#64748b" }}>Total Equity ({activeCurrency})</div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#38bdf8" }}>{formatMoney(totalEquity, activeCurrency)}</div>
                </div>
              </div>

              <div style={{ flex: 1, overflowY: "auto" }}>
                {bottomTab === "stocks" && (
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                    <thead style={{ position: "sticky", top: 0, background: "#181b20", color: "#64748b", textAlign: "left" }}>
                      <tr>
                        <th style={{ padding: "8px 14px" }}>Symbol</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>Current Price</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>Avg Price</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>Shares</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>Market Value</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>Invested</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>P&L</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {marketHoldings.map((h) => {
                        const pos = h.unrealized_pl >= 0;
                        return (
                          <tr
                            key={h.ticker}
                            onClick={() => selectStock(h.ticker)}
                            style={{ borderBottom: "1px solid #1e232a", cursor: "pointer", background: selectedTicker === h.ticker ? "#1f242c" : "transparent" }}
                          >
                            <td style={{ padding: "8px 14px", fontWeight: 700, color: "#fff" }}>{h.ticker}</td>
                            <td style={{ padding: "8px 14px", textAlign: "right" }}>{formatMoney(h.current_price, h.currency)}</td>
                            <td style={{ padding: "8px 14px", textAlign: "right", color: "#94a3b8" }}>{formatMoney(h.avg_price, h.currency)}</td>
                            <td style={{ padding: "8px 14px", textAlign: "right", color: "#94a3b8" }}>{h.shares}</td>
                            <td style={{ padding: "8px 14px", textAlign: "right" }}>{formatMoney(h.market_value, h.currency)}</td>
                            <td style={{ padding: "8px 14px", textAlign: "right", color: "#94a3b8" }}>{formatMoney(h.total_cost, h.currency)}</td>
                            <td style={{ padding: "8px 14px", textAlign: "right", fontWeight: 600, color: pos ? "#10b981" : "#f43f5e" }}>
                              {formatMoney(h.unrealized_pl, h.currency)}
                            </td>
                            <td style={{ padding: "8px 14px", textAlign: "right", fontWeight: 600, color: pos ? "#10b981" : "#f43f5e" }}>
                              {pos ? "+" : ""}{h.unrealized_pl_pct}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}

                {bottomTab === "orders" && (
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                    <thead style={{ position: "sticky", top: 0, background: "#181b20", color: "#64748b", textAlign: "left" }}>
                      <tr>
                        <th style={{ padding: "8px 14px" }}>Tanggal</th>
                        <th style={{ padding: "8px 14px" }}>Ticker</th>
                        <th style={{ padding: "8px 14px" }}>Tipe</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>Lembar</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>Harga</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {marketTransactions.map((t) => (
                        <tr key={t.id} style={{ borderBottom: "1px solid #1e232a" }}>
                          <td style={{ padding: "8px 14px" }}>{t.tx_date}</td>
                          <td style={{ padding: "8px 14px", fontWeight: 700, color: "#fff" }}>{t.ticker}</td>
                          <td style={{ padding: "8px 14px", color: t.tx_type === "BUY" ? "#10b981" : "#f43f5e" }}>{t.tx_type}</td>
                          <td style={{ padding: "8px 14px", textAlign: "right" }}>{t.shares}</td>
                          <td style={{ padding: "8px 14px", textAlign: "right" }}>{formatMoney(t.price, activeCurrency)}</td>
                          <td style={{ padding: "8px 14px", display: "flex", justifyContent: "flex-end", gap: 6 }}>
                            <button onClick={() => handleEditTx(t)} style={{ background: "#f59e0b", color: "#000", border: "none", borderRadius: 4, padding: "3px 6px", cursor: "pointer" }}><Pencil size={12} /></button>
                            <button onClick={() => handleDelete("transactions", t.id, "transaksi")} style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 4, padding: "3px 6px", cursor: "pointer" }}><Trash2 size={12} /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {bottomTab === "dividends" && (
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                    <thead style={{ position: "sticky", top: 0, background: "#181b20", color: "#64748b", textAlign: "left" }}>
                      <tr>
                        <th style={{ padding: "8px 14px" }}>Tanggal</th>
                        <th style={{ padding: "8px 14px" }}>Ticker</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>Net</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {marketDividends.map((d) => (
                        <tr key={d.id} style={{ borderBottom: "1px solid #1e232a" }}>
                          <td style={{ padding: "8px 14px" }}>{d.pay_date}</td>
                          <td style={{ padding: "8px 14px", fontWeight: 700, color: "#fff" }}>{d.ticker}</td>
                          <td style={{ padding: "8px 14px", textAlign: "right", color: "#10b981" }}>{formatMoney(d.net_amount, activeCurrency)}</td>
                          <td style={{ padding: "8px 14px", display: "flex", justifyContent: "flex-end", gap: 6 }}>
                            <button onClick={() => handleEditDiv(d)} style={{ background: "#f59e0b", color: "#000", border: "none", borderRadius: 4, padding: "3px 6px", cursor: "pointer" }}><Pencil size={12} /></button>
                            <button onClick={() => handleDelete("dividends", d.id, "dividen")} style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 4, padding: "3px 6px", cursor: "pointer" }}><Trash2 size={12} /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {bottomTab === "wallet" && (
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                    <thead style={{ position: "sticky", top: 0, background: "#181b20", color: "#64748b", textAlign: "left" }}>
                      <tr>
                        <th style={{ padding: "8px 14px" }}>Tanggal</th>
                        <th style={{ padding: "8px 14px" }}>Tipe</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>Net</th>
                        <th style={{ padding: "8px 14px", textAlign: "right" }}>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {walletTxs.map((w) => (
                        <tr key={w.id} style={{ borderBottom: "1px solid #1e232a" }}>
                          <td style={{ padding: "8px 14px" }}>{w.tx_date}</td>
                          <td style={{ padding: "8px 14px" }}>{w.tx_type}</td>
                          <td style={{ padding: "8px 14px", textAlign: "right" }}>{formatMoney(w.net_amount, w.currency)}</td>
                          <td style={{ padding: "8px 14px", textAlign: "right" }}>
                            <button onClick={() => handleDelete("wallet/transactions", w.id, "wallet")} style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 4, padding: "3px 6px", cursor: "pointer" }}><Trash2 size={12} /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {bottomTab === "groups" && (
                  <div style={{ padding: 14, display: "grid", gridTemplateColumns: "1fr 220px", gap: 16 }}>
                    <div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
                        {["ALL", "IDX", "US"].map((k) => (
                          <button
                            key={k}
                            onClick={() => setPortfolioFilter(k)}
                            style={{ padding: "4px 10px", borderRadius: 14, fontSize: 11, border: "1px solid #2a3038", background: portfolioFilter === k ? "#10b981" : "#181b20", color: portfolioFilter === k ? "#052e16" : "#94a3b8", cursor: "pointer" }}
                          >
                            {k}
                          </button>
                        ))}
                        {groups.map((g) => (
                          <span key={g.id} onClick={() => setPortfolioFilter(g.id)} style={{ padding: "4px 10px", borderRadius: 14, fontSize: 11, border: "1px solid #2a3038", background: portfolioFilter === g.id ? "#3b82f6" : "#181b20", color: "#fff", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}>
                            {g.name} ({g.target_pct}%)
                            <button onClick={(e) => handleDeleteGroup(g, e)} style={{ background: "transparent", border: "none", color: "#f87171", cursor: "pointer", padding: 0 }}>×</button>
                          </span>
                        ))}
                      </div>
                      <form onSubmit={handleAddGroup} style={{ display: "flex", gap: 6, marginBottom: 12 }}>
                        <input placeholder="Nama grup baru..." value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} style={{ ...inputStyle, width: 150 }} />
                        <input type="number" placeholder="Target %" value={newGroupTarget} onChange={(e) => setNewGroupTarget(e.target.value)} style={{ ...inputStyle, width: 80 }} />
                        <button type="submit" style={{ background: "#10b981", color: "#052e16", border: "none", borderRadius: 6, padding: "0 12px", fontWeight: 700, cursor: "pointer", fontSize: 11 }}>Buat</button>
                      </form>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                        <thead>
                          <tr style={{ borderBottom: "1px solid #262b33", color: "#64748b", textAlign: "left" }}>
                            <th style={{ padding: 6 }}>Ticker</th>
                            <th style={{ padding: 6 }}>Nilai (IDR)</th>
                            <th style={{ padding: 6 }}>Grup</th>
                          </tr>
                        </thead>
                        <tbody>
                          {portfolioFiltered.map((h) => (
                            <tr key={h.ticker} style={{ borderBottom: "1px solid #1e232a" }}>
                              <td style={{ padding: 6, fontWeight: 700 }}>{h.ticker}</td>
                              <td style={{ padding: 6 }}>{formatMoney(h.market === "US" ? h.market_value * liveFx : h.market_value, "IDR")}</td>
                              <td style={{ padding: 6 }}>
                                <select value={assignments[h.ticker] || ""} onChange={(e) => handleAssignGroup(h.ticker, e.target.value)} style={{ ...inputStyle, width: 140, padding: "4px 6px" }}>
                                  <option value="">-- Tanpa Grup --</option>
                                  {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                                </select>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div style={{ height: 180 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={40} outerRadius={70}>
                            {pieData.map((entry, idx) => <Cell key={entry.name} fill={COLORS[idx % COLORS.length]} />)}
                          </Pie>
                          <Tooltip formatter={(v) => formatMoney(v, "IDR")} contentStyle={{ background: "#181b20", border: "1px solid #2a3038", fontSize: 11 }} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}