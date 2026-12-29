import React, { useEffect, useState } from "react";
import {
  SafeAreaView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Alert,
  StatusBar,
  Modal,
} from "react-native";
import { NavigationContainer, DarkTheme } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Polyline, Line } from "react-native-svg";
import axios from "axios";
import ToolsButton from "./ToolsScreen";

const API_URL = process.env.EXPO_PUBLIC_API_URL || "http://192.168.1.9:8000";
const TOKEN_KEY = "stockterminal_token";
const Tab = createBottomTabNavigator();

function formatMoney(amount, currency = "IDR") {
  if (amount == null || isNaN(amount)) return currency === "IDR" ? "0" : "$0.00";
  if (currency === "IDR") return Math.round(amount).toLocaleString("id-ID");
  return `$${Number(amount).toFixed(2)}`;
}

// --- KOMPONEN MINI SPARKLINE SVG ---
function MiniSparkline({ isUp, seed = 1, width = 56, height = 24 }) {
  const color = isUp ? "#10b981" : "#f43f5e";
  const base = [14, 12, 15, 10, 11, 8, 9, 6];
  const pts = base.map((y, i) => {
    const wave = ((seed + i * 3) % 5) - 2;
    const val = isUp ? y + wave : height - y - wave;
    const x = (i / (base.length - 1)) * width;
    const clampedY = Math.max(2, Math.min(height - 2, val));
    return `${x.toFixed(1)},${clampedY.toFixed(1)}`;
  });

  return (
    <Svg width={width} height={height}>
      <Line x1="0" y1={height - 1} x2={width} y2={height - 1} stroke="#2a3038" strokeDasharray="3,3" strokeWidth="1" />
      <Polyline points={pts.join(" ")} fill="none" stroke={color} strokeWidth="1.6" />
    </Svg>
  );
}

// --- KOMPONEN GRAFIK GARIS SVG PENUH (LAYAR SEARCH) ---
function PriceLineChart({ chartData = [], height = 140 }) {
  if (!chartData || chartData.length < 2) {
    return <Text style={[styles.subText, { textAlign: "center", marginVertical: 20 }]}>Data grafik tidak tersedia.</Text>;
  }
  const width = 300;
  const closes = chartData.map((d) => Number(d.close));
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const range = max - min || 1;
  const isUp = closes[closes.length - 1] >= closes[0];
  const color = isUp ? "#10b981" : "#f43f5e";

  const pts = closes.map((val, i) => {
    const x = (i / (closes.length - 1)) * width;
    const y = height - 10 - ((val - min) / range) * (height - 20);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <View style={{ alignItems: "center", marginTop: 12 }}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Line x1="0" y1={height - 10} x2={width} y2={height - 10} stroke="#2a3038" strokeDasharray="4,4" strokeWidth="1" />
        <Polyline points={pts.join(" ")} fill="none" stroke={color} strokeWidth="2.2" />
      </Svg>
      <View style={{ flexDirection: "row", justifyContent: "space-between", width: "100%", marginTop: 4 }}>
        <Text style={styles.subText}>{chartData[0]?.date}</Text>
        <Text style={styles.subText}>{chartData[chartData.length - 1]?.date}</Text>
      </View>
    </View>
  );
}

// --- 1. LAYAR WATCHLIST ---
function WatchlistScreen({
  market,
  setMarket,
  watchlist,
  holdings,
  onAddWatchlist,
  onRemoveWatchlist,
  onRefresh,
  refreshing,
  onLogout,
}) {
  const [filterMode, setFilterMode] = useState("WATCHLIST");
  const [newTicker, setNewTicker] = useState("");
  const [showAdd, setShowAdd] = useState(false);

  const rawWatchlist = (watchlist[market] || []).map((entry) =>
    typeof entry === "string"
      ? { ticker: entry, price: 0, change_pct: 0, currency: market === "US" ? "USD" : "IDR" }
      : entry
  );

  const listData =
    filterMode === "WATCHLIST"
      ? rawWatchlist
      : holdings
          .filter((h) => h.market === market)
          .map((h) => ({
            ticker: h.ticker,
            price: h.current_price,
            change_pct: h.unrealized_pl_pct,
            currency: h.currency,
            subtitle: `${h.shares} lbr`,
          }));

  const handleAdd = () => {
    if (!newTicker.trim()) return;
    onAddWatchlist(market, newTicker.trim().toUpperCase());
    setNewTicker("");
    setShowAdd(false);
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.logoText}>StockTerminal</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={styles.marketToggle}>
            <TouchableOpacity onPress={() => setMarket("IDX")} style={[styles.marketBtn, market === "IDX" && styles.marketBtnActive]}>
              <Text style={[styles.marketBtnText, market === "IDX" && styles.marketBtnTextActive]}>ID</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setMarket("US")} style={[styles.marketBtn, market === "US" && styles.marketBtnActive]}>
              <Text style={[styles.marketBtnText, market === "US" && styles.marketBtnTextActive]}>US</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity onPress={onLogout} style={{ padding: 4 }}>
            <Ionicons name="log-out-outline" size={20} color="#f43f5e" />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.pillRow}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <TouchableOpacity onPress={() => setFilterMode("WATCHLIST")} style={[styles.pill, filterMode === "WATCHLIST" && styles.pillActive]}>
            <Text style={[styles.pillText, filterMode === "WATCHLIST" && styles.pillTextActive]}>All Watchlist</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setFilterMode("PORTFOLIO")} style={[styles.pill, filterMode === "PORTFOLIO" && styles.pillActive]}>
            <Text style={[styles.pillText, filterMode === "PORTFOLIO" && styles.pillTextActive]}>Portfolio</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity onPress={() => setShowAdd(!showAdd)} style={styles.addCircleBtn}>
          <Ionicons name={showAdd ? "close" : "add"} size={20} color="#e2e8f0" />
        </TouchableOpacity>
      </View>

      {showAdd && (
        <View style={styles.addRow}>
          <TextInput
            style={styles.input}
            placeholder={market === "IDX" ? "Contoh: TLKM.JK" : "Contoh: AAPL"}
            placeholderTextColor="#64748b"
            value={newTicker}
            onChangeText={setNewTicker}
            autoCapitalize="characters"
          />
          <TouchableOpacity onPress={handleAdd} style={styles.primaryBtn}>
            <Text style={styles.primaryBtnText}>Simpan</Text>
          </TouchableOpacity>
        </View>
      )}

      <FlatList
        data={listData}
        keyExtractor={(item, idx) => `${item.ticker || "item"}-${idx}`}
        refreshing={refreshing}
        onRefresh={onRefresh}
        ListEmptyComponent={<Text style={styles.emptyText}>Belum ada data di daftar ini.</Text>}
        renderItem={({ item }) => {
          const ticker = item.ticker || "?";
          const isUp = (item.change_pct || 0) >= 0;
          return (
            <View style={styles.stockRow}>
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarText}>{ticker.slice(0, 2)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.tickerText}>{ticker}</Text>
                <Text style={styles.subText}>{item.subtitle || (market === "IDX" ? "IDX Market" : "US Market")}</Text>
              </View>
              <MiniSparkline isUp={isUp} seed={ticker.charCodeAt(0) || 1} />
              <View style={{ alignItems: "flex-end", minWidth: 72 }}>
                <Text style={styles.priceText}>{item.price > 0 ? formatMoney(item.price, item.currency) : "-"}</Text>
                <Text style={[styles.pctText, { color: isUp ? "#10b981" : "#f43f5e" }]}>
                  {item.price > 0 ? `${isUp ? "+" : ""}${Number(item.change_pct || 0).toFixed(2)}%` : "-"}
                </Text>
              </View>
              {filterMode === "WATCHLIST" && (
                <TouchableOpacity onPress={() => onRemoveWatchlist(market, ticker)} style={{ paddingLeft: 4 }}>
                  <Ionicons name="trash-outline" size={16} color="#64748b" />
                </TouchableOpacity>
              )}
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

// --- 2. LAYAR SEARCH + GRAFIK SVG ---
function SearchScreen({ market, setMarket, api, onAddWatchlist }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState(null);
  const [searching, setSearching] = useState(false);

  const handleSearch = async (customTicker) => {
    const cleaned = (customTicker || query).trim().toUpperCase();
    if (!cleaned) return;
    setQuery(cleaned);
    setSearching(true);
    try {
      const res = await api.get(`/stocks/${cleaned}/detail?period=3mo`);
      setResult(res.data);
    } catch {
      Alert.alert("Tidak ditemukan", `Ticker ${cleaned} tidak ditemukan. Gunakan .JK untuk saham ID.`);
      setResult(null);
    } finally {
      setSearching(false);
    }
  };

  const latestClose = result?.chart?.length > 0 ? result.chart[result.chart.length - 1].close : 0;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.searchBarWrap}>
        <Ionicons name="search" size={18} color="#64748b" />
        <TextInput
          style={styles.searchInput}
          placeholder="Cari ticker (cth: BBCA.JK atau QQQ)"
          placeholderTextColor="#64748b"
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => handleSearch()}
          autoCapitalize="characters"
        />
        <TouchableOpacity onPress={() => handleSearch()}>
          <Text style={{ color: "#10b981", fontWeight: "700", fontSize: 13 }}>Cari</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.topTabRow}>
        <TouchableOpacity onPress={() => setMarket("IDX")} style={[styles.topTabItem, market === "IDX" && styles.topTabItemActive]}>
          <Text style={[styles.topTabText, market === "IDX" && styles.topTabTextActive]}>MARKET (IDX)</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setMarket("US")} style={[styles.topTabItem, market === "US" && styles.topTabItemActive]}>
          <Text style={[styles.topTabText, market === "US" && styles.topTabTextActive]}>GLOBAL (US)</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16 }}>
        {searching && <ActivityIndicator color="#10b981" style={{ marginVertical: 20 }} />}

        {result && (
          <View style={styles.card}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: "#fff", fontSize: 18, fontWeight: "800" }}>{result.ticker}</Text>
                <Text style={{ color: "#94a3b8", fontSize: 12 }}>{result.name}</Text>
              </View>
              <Text style={{ color: "#10b981", fontSize: 18, fontWeight: "700" }}>
                {formatMoney(latestClose, result.currency)}
              </Text>
            </View>

            <PriceLineChart chartData={result.chart} />

            <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 14 }}>
              <Text style={styles.subText}>Sektor: {result.sector}</Text>
              <Text style={styles.subText}>Div Yield: {result.dividend_yield_pct}%</Text>
              <Text style={styles.subText}>P/E: {result.trailing_pe ?? "-"}</Text>
            </View>
            <TouchableOpacity
              onPress={() => onAddWatchlist(result.ticker.endsWith(".JK") ? "IDX" : "US", result.ticker)}
              style={[styles.primaryBtn, { marginTop: 14, alignItems: "center" }]}
            >
              <Text style={styles.primaryBtnText}>+ Tambah ke Watchlist</Text>
            </TouchableOpacity>
          </View>
        )}

        <Text style={styles.sectionTitle}>Populer ({market})</Text>
        {(market === "IDX"
          ? ["BBCA.JK", "BBRI.JK", "BMRI.JK", "TLKM.JK", "SIDO.JK"]
          : ["NVDA", "QQQ", "JEPI", "JEPQ", "O"]
        ).map((sym) => (
          <TouchableOpacity key={sym} style={styles.stockRow} onPress={() => handleSearch(sym)}>
            <Text style={styles.tickerText}>{sym}</Text>
            <Ionicons name="chevron-forward" size={16} color="#64748b" />
          </TouchableOpacity>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

// --- 3. LAYAR PORTFOLIO + WALLET + TAX REPORT ---
function PortfolioScreen({
  market,
  setMarket,
  holdings,
  balances,
  taxReport,
  onRefresh,
  refreshing,
  onOpenOrderModal,
  onOpenWalletModal,
}) {
  const activeCurrency = market === "US" ? "USD" : "IDR";
  const filtered = holdings.filter((h) => h.market === market);
  const tradingBalance = market === "IDX" ? balances.stockbit_idr_balance : balances.pluang_usd_balance;
  const invested = filtered.reduce((s, h) => s + h.total_cost, 0);
  const marketValue = filtered.reduce((s, h) => s + h.market_value, 0);
  const pnl = marketValue - invested;
  const pnlPct = invested > 0 ? (pnl / invested) * 100 : 0;
  const totalEquity = tradingBalance + marketValue;
  const isUp = pnl >= 0;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.logoText}>Portfolio</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={styles.marketToggle}>
            <TouchableOpacity onPress={() => setMarket("IDX")} style={[styles.marketBtn, market === "IDX" && styles.marketBtnActive]}>
              <Text style={[styles.marketBtnText, market === "IDX" && styles.marketBtnTextActive]}>ID</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setMarket("US")} style={[styles.marketBtn, market === "US" && styles.marketBtnActive]}>
              <Text style={[styles.marketBtnText, market === "US" && styles.marketBtnTextActive]}>US</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity onPress={onOpenWalletModal} style={styles.addCircleBtn}>
            <Ionicons name="wallet-outline" size={18} color="#38bdf8" />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => onOpenOrderModal("TX")} style={styles.addCircleBtn}>
            <Ionicons name="add" size={20} color="#10b981" />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.summaryCard}>
        <View style={styles.summaryGridRow}>
          <View style={styles.summaryCol}>
            <Text style={styles.summaryVal}>{formatMoney(tradingBalance, activeCurrency)}</Text>
            <Text style={styles.summaryLabel}>Trading Balance</Text>
          </View>
          <View style={styles.summaryCol}>
            <Text style={styles.summaryVal}>{formatMoney(invested, activeCurrency)}</Text>
            <Text style={styles.summaryLabel}>Invested</Text>
          </View>
          <View style={[styles.summaryCol, { alignItems: "flex-end" }]}>
            <Text style={styles.summaryVal}>{filtered.length}</Text>
            <Text style={styles.summaryLabel}>Holdings</Text>
          </View>
        </View>

        <View style={[styles.summaryGridRow, { marginTop: 14 }]}>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryVal, { color: isUp ? "#10b981" : "#f43f5e" }]}>
              {isUp ? "+" : ""}{formatMoney(pnl, activeCurrency)}
            </Text>
            <Text style={styles.summaryLabel}>P&L</Text>
          </View>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryVal, { color: isUp ? "#10b981" : "#f43f5e" }]}>
              {isUp ? "+" : ""}{pnlPct.toFixed(2)}%
            </Text>
            <Text style={styles.summaryLabel}>{isUp ? "Gain" : "Loss"}</Text>
          </View>
          <View style={[styles.summaryCol, { alignItems: "flex-end" }]}>
            <Text style={styles.summaryVal}>{formatMoney(totalEquity, activeCurrency)}</Text>
            <Text style={styles.summaryLabel}>Total Equity</Text>
          </View>
        </View>
      </View>

      {taxReport && (
        <View style={[styles.summaryCard, { marginTop: 0, borderColor: "#1e3a5f" }]}>
          <Text style={{ color: "#38bdf8", fontSize: 12, fontWeight: "700", marginBottom: 6 }}>
            Tax & Realized P/L ({taxReport.year})
          </Text>
          {market === "IDX" ? (
            <View style={styles.summaryGridRow}>
              <View style={styles.summaryCol}>
                <Text style={styles.summaryVal}>{formatMoney(taxReport.idx.realized_pl_idr, "IDR")}</Text>
                <Text style={styles.summaryLabel}>Realized P/L</Text>
              </View>
              <View style={styles.summaryCol}>
                <Text style={styles.summaryVal}>{formatMoney(taxReport.idx.pph_final_0_1_pct_idr, "IDR")}</Text>
                <Text style={styles.summaryLabel}>PPh Final 0.1%</Text>
              </View>
              <View style={[styles.summaryCol, { alignItems: "flex-end" }]}>
                <Text style={styles.summaryVal}>{formatMoney(taxReport.idx.dividend_tax_idr, "IDR")}</Text>
                <Text style={styles.summaryLabel}>Pajak Dividen</Text>
              </View>
            </View>
          ) : (
            <View style={styles.summaryGridRow}>
              <View style={styles.summaryCol}>
                <Text style={styles.summaryVal}>{formatMoney(taxReport.us.realized_pl_usd, "USD")}</Text>
                <Text style={styles.summaryLabel}>Realized P/L</Text>
              </View>
              <View style={[styles.summaryCol, { alignItems: "flex-end" }]}>
                <Text style={styles.summaryVal}>{formatMoney(taxReport.us.dividend_tax_w8ben_usd, "USD")}</Text>
                <Text style={styles.summaryLabel}>W-8BEN Tax</Text>
              </View>
            </View>
          )}
        </View>
      )}

      <View style={styles.tableHeader}>
        <Text style={[styles.thText, { flex: 1.2 }]}>Code{"\n"}Shares</Text>
        <Text style={[styles.thText, { flex: 1, textAlign: "right" }]}>Invested{"\n"}Avg Price</Text>
        <Text style={[styles.thText, { flex: 1, textAlign: "right" }]}>Market{"\n"}Current</Text>
        <Text style={[styles.thText, { flex: 1, textAlign: "right" }]}>P&L{"\n"}Gain</Text>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.ticker}
        refreshing={refreshing}
        onRefresh={onRefresh}
        ListEmptyComponent={<Text style={styles.emptyText}>Belum ada posisi saham {market}.</Text>}
        renderItem={({ item }) => {
          const pos = item.unrealized_pl >= 0;
          return (
            <View style={styles.posRow}>
              <View style={{ flex: 1.2 }}>
                <Text style={styles.tickerText}>{item.ticker}</Text>
                <Text style={styles.subText}>{item.shares} lbr</Text>
              </View>
              <View style={{ flex: 1, alignItems: "flex-end" }}>
                <Text style={styles.priceText}>{formatMoney(item.total_cost, item.currency)}</Text>
                <Text style={styles.subText}>{formatMoney(item.avg_price, item.currency)}</Text>
              </View>
              <View style={{ flex: 1, alignItems: "flex-end" }}>
                <Text style={styles.priceText}>{formatMoney(item.market_value, item.currency)}</Text>
                <Text style={[styles.subText, { color: pos ? "#10b981" : "#f43f5e" }]}>
                  {formatMoney(item.current_price, item.currency)}
                </Text>
              </View>
              <View style={{ flex: 1, alignItems: "flex-end" }}>
                <Text style={[styles.priceText, { color: pos ? "#10b981" : "#f43f5e" }]}>
                  {pos ? "+" : ""}{formatMoney(item.unrealized_pl, item.currency)}
                </Text>
                <Text style={[styles.subText, { color: pos ? "#10b981" : "#f43f5e" }]}>
                  {pos ? "+" : ""}{item.unrealized_pl_pct}%
                </Text>
              </View>
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

// --- 4. LAYAR RIWAYAT TRANSAKSI + DIVIDEN ---
function HistoryScreen({ market, transactions, dividends, onRefresh, refreshing, onOpenOrderModal }) {
  const [subTab, setSubTab] = useState("TX");
  const activeCurrency = market === "US" ? "USD" : "IDR";
  const txList = transactions.filter((t) => t.market === market);
  const divList = dividends.filter((d) => d.market === market);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.logoText}>Riwayat ({market})</Text>
        <TouchableOpacity onPress={() => onOpenOrderModal(subTab)} style={styles.addCircleBtn}>
          <Ionicons name="add" size={20} color="#10b981" />
        </TouchableOpacity>
      </View>

      <View style={styles.topTabRow}>
        <TouchableOpacity onPress={() => setSubTab("TX")} style={[styles.topTabItem, subTab === "TX" && styles.topTabItemActive]}>
          <Text style={[styles.topTabText, subTab === "TX" && styles.topTabTextActive]}>TRANSAKSI ({txList.length})</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setSubTab("DIV")} style={[styles.topTabItem, subTab === "DIV" && styles.topTabItemActive]}>
          <Text style={[styles.topTabText, subTab === "DIV" && styles.topTabTextActive]}>DIVIDEN ({divList.length})</Text>
        </TouchableOpacity>
      </View>

      {subTab === "TX" ? (
        <FlatList
          data={txList}
          keyExtractor={(item) => String(item.id)}
          refreshing={refreshing}
          onRefresh={onRefresh}
          ListEmptyComponent={<Text style={styles.emptyText}>Belum ada riwayat transaksi {market}.</Text>}
          renderItem={({ item }) => (
            <View style={styles.stockRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.tickerText}>
                  {item.ticker}{" "}
                  <Text style={{ color: item.tx_type === "BUY" ? "#10b981" : "#f43f5e", fontSize: 12 }}>
                    {item.tx_type}
                  </Text>
                </Text>
                <Text style={styles.subText}>{item.tx_date}</Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={styles.priceText}>{formatMoney(item.price, activeCurrency)}</Text>
                <Text style={styles.subText}>{item.shares} lembar</Text>
              </View>
            </View>
          )}
        />
      ) : (
        <FlatList
          data={divList}
          keyExtractor={(item) => String(item.id)}
          refreshing={refreshing}
          onRefresh={onRefresh}
          ListEmptyComponent={<Text style={styles.emptyText}>Belum ada riwayat dividen {market}.</Text>}
          renderItem={({ item }) => (
            <View style={styles.stockRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.tickerText}>{item.ticker}</Text>
                <Text style={styles.subText}>{item.pay_date}</Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={[styles.priceText, { color: "#10b981" }]}>+{formatMoney(item.net_amount, activeCurrency)}</Text>
                <Text style={styles.subText}>Pajak: {formatMoney(item.tax_amount, activeCurrency)}</Text>
              </View>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

// --- ROOT APP ---
export default function App() {
  const [token, setToken] = useState("");
  const [booting, setBooting] = useState(true);
  const [authMode, setAuthMode] = useState("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [market, setMarket] = useState("IDX");
  const [refreshing, setRefreshing] = useState(false);

  const [holdings, setHoldings] = useState([]);
  const [watchlist, setWatchlist] = useState({ IDX: [], US: [] });
  const [balances, setBalances] = useState({ stockbit_idr_balance: 0, pluang_idr_balance: 0, pluang_usd_balance: 0 });
  const [transactions, setTransactions] = useState([]);
  const [dividends, setDividends] = useState([]);
  const [brokers, setBrokers] = useState([]);
  const [taxReport, setTaxReport] = useState(null);

  // Modal Form Transaksi / Dividen
  const [modalVisible, setModalVisible] = useState(false);
  const [modalMode, setModalMode] = useState("TX");
  const now = new Date();
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().split("T")[0];
  const [txTicker, setTxTicker] = useState("BBCA.JK");
  const [txType, setTxType] = useState("BUY");
  const [txShares, setTxShares] = useState("100");
  const [txPrice, setTxPrice] = useState("9000");
  const [divGross, setDivGross] = useState("25000");
  const [divTax, setDivTax] = useState("0");

  // Modal Form Wallet & Konversi FX
  const [walletModalVisible, setWalletModalVisible] = useState(false);
  const [walletMode, setWalletMode] = useState("TOPUP");
  const [walletAccount, setWalletAccount] = useState("STOCKBIT_IDR");
  const [walletAmount, setWalletAmount] = useState("1000000");
  const [fxRate, setFxRate] = useState("16000");

  useEffect(() => {
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(TOKEN_KEY);
        if (saved) setToken(saved);
      } finally {
        setBooting(false);
      }
    })();
  }, []);

  const api = axios.create({
    baseURL: API_URL,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  const loadAll = async () => {
    if (!token) return;
    setRefreshing(true);
    try {
      const [portRes, balRes, watchRes, txRes, divRes, brokerRes] = await Promise.all([
        api.get("/portfolio/summary"),
        api.get("/wallet/balances"),
        api.get("/watchlist"),
        api.get("/transactions"),
        api.get("/dividends"),
        api.get("/brokers"),
      ]);
      setHoldings(portRes.data.holdings || []);
      setBalances(balRes.data || balances);
      setWatchlist(watchRes.data || { IDX: [], US: [] });
      setTransactions(txRes.data || []);
      setDividends(divRes.data || []);
      setBrokers(brokerRes.data || []);
      api.get("/fx/live").then((r) => setFxRate(String(r.data.rate))).catch(() => {});

      try {
        const taxRes = await api.get("/analytics/tax-report?year=2026");
        setTaxReport(taxRes.data);
      } catch {
        setTaxReport(null);
      }
    } catch (err) {
      if (err.response?.status === 401) handleLogout();
      else console.log("Load error:", err.message);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (token) loadAll();
  }, [token]);

  const handleAuth = async () => {
    try {
      if (authMode === "register") {
        if (!username.trim() || !email.trim() || !password) {
          Alert.alert("Lengkapi data", "Username, email, dan password wajib diisi.");
          return;
        }
        const res = await axios.post(`${API_URL}/auth/register`, {
          username: username.trim(),
          email: email.trim(),
          password,
        });
        await AsyncStorage.setItem(TOKEN_KEY, res.data.access_token);
        setToken(res.data.access_token);
      } else {
        const res = await axios.post(`${API_URL}/auth/login`, {
          username: username.trim(),
          password,
        });
        await AsyncStorage.setItem(TOKEN_KEY, res.data.access_token);
        setToken(res.data.access_token);
      }
    } catch (err) {
      Alert.alert(
        authMode === "login" ? "Login gagal" : "Daftar gagal",
        err.response?.data?.detail || "Periksa data & pastikan backend berjalan"
      );
    }
  };

  const handleLogout = async () => {
    await AsyncStorage.removeItem(TOKEN_KEY);
    setToken("");
    setHoldings([]);
    setWatchlist({ IDX: [], US: [] });
    setTransactions([]);
    setDividends([]);
    setTaxReport(null);
  };

  const handleAddWatchlist = async (mkt, ticker) => {
    try {
      await api.post("/watchlist", { market: mkt, ticker });
      Alert.alert("Berhasil", `${ticker} ditambahkan ke Watchlist ${mkt}`);
      await loadAll();
    } catch (err) {
      Alert.alert("Gagal", err.response?.data?.detail || "Tidak bisa menambahkan ticker");
    }
  };

  const handleRemoveWatchlist = (mkt, ticker) => {
    Alert.alert("Hapus Watchlist", `Hapus ${ticker} dari watchlist ${mkt}?`, [
      { text: "Batal", style: "cancel" },
      {
        text: "Hapus",
        style: "destructive",
        onPress: async () => {
          try {
            await api.delete(`/watchlist/${mkt}/${ticker}`);
            await loadAll();
          } catch (err) {
            Alert.alert("Gagal", err.response?.data?.detail || "Gagal menghapus");
          }
        },
      },
    ]);
  };

  const handleSubmitOrderModal = async () => {
    const brokerName = market === "US" ? "PLUANG" : "STOCKBIT";
    const brokerId = (brokers.find((b) => b.name.toUpperCase().includes(brokerName)) || brokers[0])?.id;
    try {
      if (modalMode === "TX") {
        await api.post("/transactions", {
          broker_id: brokerId,
          market,
          ticker: txTicker.trim().toUpperCase(),
          tx_type: txType,
          shares: Number(txShares),
          price: Number(txPrice),
          tx_date: today,
        });
        Alert.alert("Berhasil", "Transaksi berhasil disimpan!");
      } else {
        await api.post("/dividends", {
          broker_id: brokerId,
          market,
          ticker: txTicker.trim().toUpperCase(),
          gross_amount: Number(divGross),
          tax_amount: Number(divTax),
          pay_date: today,
        });
        Alert.alert("Berhasil", "Dividen berhasil dicatat!");
      }
      setModalVisible(false);
      await loadAll();
    } catch (err) {
      Alert.alert("Gagal", err.response?.data?.detail || "Gagal menyimpan data");
    }
  };

  const handleSubmitWallet = async () => {
    const amt = Number(walletAmount);
    if (!amt || amt <= 0) {
      Alert.alert("Nominal tidak valid", "Masukkan angka lebih dari 0.");
      return;
    }
    try {
      const platform = walletMode === "TOPUP" && walletAccount === "STOCKBIT_IDR" ? "STOCKBIT" : "PLUANG";
      const brokerId = (brokers.find((b) => b.name.toUpperCase().includes(platform)) || brokers[0])?.id;
      if (walletMode === "TOPUP") {
        await api.post("/wallet/transactions", {
          broker_id: brokerId,
          platform,
          payment_method: platform === "STOCKBIT" ? "RDN" : "BCA_DIRECT",
          currency: "IDR",
          tx_type: "DEPOSIT",
          gross_amount: amt,
          note: "Top up via Mobile",
          tx_date: today,
        });
        Alert.alert("Berhasil", `Top up ${formatMoney(amt, "IDR")} tercatat!`);
      } else {
        const rate = Number(fxRate) || 16000;
        const effectiveRate = rate * 1.002775;
        await api.post("/wallet/convert", {
          broker_id: brokerId,
          direction: "IDR_TO_USD",
          amount: amt,
          mid_market_rate: rate,
          conv_date: today,
        });
        Alert.alert("Konversi Berhasil", `${formatMoney(amt, "IDR")} → $${((amt / rate) * (1 - 0.002775)).toFixed(2)}`);
      }
      setWalletModalVisible(false);
      await loadAll();
    } catch (err) {
      Alert.alert("Gagal", err.response?.data?.detail || "Gagal memproses wallet");
    }
  };

  if (booting) {
    return (
      <SafeAreaView style={[styles.container, { justifyContent: "center", alignItems: "center" }]}>
        <ActivityIndicator size="large" color="#10b981" />
      </SafeAreaView>
    );
  }

  if (!token) {
    return (
      <SafeAreaView style={[styles.container, { justifyContent: "center", padding: 24 }]}>
        <StatusBar barStyle="light-content" backgroundColor="#121417" />
        <View style={styles.authCard}>
          <Text style={[styles.logoText, { fontSize: 22, marginBottom: 4 }]}>StockTerminal</Text>
          <Text style={{ color: "#94a3b8", fontSize: 12, marginBottom: 18 }}>
            {authMode === "login"
              ? "Masuk untuk melihat portofolio ID & US kamu"
              : "Buat akun baru untuk mulai mencatat"}
          </Text>
          <TextInput style={styles.authInput} placeholder="Username" placeholderTextColor="#64748b" value={username} onChangeText={setUsername} autoCapitalize="none" />
          {authMode === "register" && (
            <TextInput style={styles.authInput} placeholder="Email" placeholderTextColor="#64748b" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
          )}
          <TextInput style={styles.authInput} placeholder="Password" placeholderTextColor="#64748b" secureTextEntry value={password} onChangeText={setPassword} />
          <TouchableOpacity onPress={handleAuth} style={[styles.primaryBtn, { alignItems: "center", paddingVertical: 11, marginTop: 4 }]}>
            <Text style={[styles.primaryBtnText, { fontSize: 14 }]}>{authMode === "login" ? "Masuk" : "Daftar Akun"}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setAuthMode(authMode === "login" ? "register" : "login")} style={{ marginTop: 14, alignItems: "center" }}>
            <Text style={{ color: "#38bdf8", fontSize: 12 }}>
              {authMode === "login" ? "Belum punya akun? Daftar di sini" : "Sudah punya akun? Masuk di sini"}
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={{ flex: 1 }}>
    <NavigationContainer theme={DarkTheme}>
      <StatusBar barStyle="light-content" backgroundColor="#121417" />
      <Tab.Navigator
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarStyle: { backgroundColor: "#15181c", borderTopColor: "#262b33", height: 60, paddingBottom: 6, paddingTop: 6 },
          tabBarActiveTintColor: "#10b981",
          tabBarInactiveTintColor: "#64748b",
          tabBarIcon: ({ color, size }) => {
            const icons = {
              Watchlist: "star-outline",
              Search: "search-outline",
              Portfolio: "pie-chart-outline",
              History: "receipt-outline",
            };
            return <Ionicons name={icons[route.name]} size={size} color={color} />;
          },
        })}
      >
        <Tab.Screen name="Watchlist">
          {() => (
            <WatchlistScreen
              market={market}
              setMarket={setMarket}
              watchlist={watchlist}
              holdings={holdings}
              onAddWatchlist={handleAddWatchlist}
              onRemoveWatchlist={handleRemoveWatchlist}
              onRefresh={loadAll}
              refreshing={refreshing}
              onLogout={handleLogout}
            />
          )}
        </Tab.Screen>
        <Tab.Screen name="Search">
          {() => <SearchScreen market={market} setMarket={setMarket} api={api} onAddWatchlist={handleAddWatchlist} />}
        </Tab.Screen>
        <Tab.Screen name="Portfolio">
          {() => (
            <PortfolioScreen
              market={market}
              setMarket={setMarket}
              holdings={holdings}
              balances={balances}
              taxReport={taxReport}
              onRefresh={loadAll}
              refreshing={refreshing}
              onOpenWalletModal={() => setWalletModalVisible(true)}
              onOpenOrderModal={(mode) => {
                setModalMode(mode);
                setTxTicker(market === "IDX" ? "BBCA.JK" : "QQQ");
                setModalVisible(true);
              }}
            />
          )}
        </Tab.Screen>
        <Tab.Screen name="History">
          {() => (
            <HistoryScreen
              market={market}
              transactions={transactions}
              dividends={dividends}
              onRefresh={loadAll}
              refreshing={refreshing}
              onOpenOrderModal={(mode) => {
                setModalMode(mode);
                setTxTicker(market === "IDX" ? "BBCA.JK" : "QQQ");
                setModalVisible(true);
              }}
            />
          )}
        </Tab.Screen>
      </Tab.Navigator>

      {/* MODAL INPUT TRANSAKSI / DIVIDEN */}
      <Modal visible={modalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <Text style={styles.logoText}>Catat {modalMode === "TX" ? "Transaksi" : "Dividen"} ({market})</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Ionicons name="close" size={22} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
              <TouchableOpacity onPress={() => setModalMode("TX")} style={[styles.pill, modalMode === "TX" && styles.pillActive]}>
                <Text style={[styles.pillText, modalMode === "TX" && styles.pillTextActive]}>Transaksi</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setModalMode("DIV")} style={[styles.pill, modalMode === "DIV" && styles.pillActive]}>
                <Text style={[styles.pillText, modalMode === "DIV" && styles.pillTextActive]}>Dividen</Text>
              </TouchableOpacity>
            </View>

            <TextInput style={styles.authInput} placeholder="Ticker (cth: BBCA.JK / QQQ)" placeholderTextColor="#64748b" value={txTicker} onChangeText={setTxTicker} autoCapitalize="characters" />

            {modalMode === "TX" ? (
              <>
                <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
                  <TouchableOpacity onPress={() => setTxType("BUY")} style={[styles.pill, { flex: 1, alignItems: "center" }, txType === "BUY" && styles.pillActive]}>
                    <Text style={[styles.pillText, txType === "BUY" && styles.pillTextActive]}>BUY</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setTxType("SELL")} style={[styles.pill, { flex: 1, alignItems: "center" }, txType === "SELL" && { borderColor: "#f43f5e", backgroundColor: "rgba(244,63,94,0.12)" }]}>
                    <Text style={[styles.pillText, txType === "SELL" && { color: "#f43f5e" }]}>SELL</Text>
                  </TouchableOpacity>
                </View>
                <TextInput style={styles.authInput} placeholder="Jumlah lembar" placeholderTextColor="#64748b" keyboardType="numeric" value={txShares} onChangeText={setTxShares} />
                <TextInput style={styles.authInput} placeholder="Harga per lembar" placeholderTextColor="#64748b" keyboardType="numeric" value={txPrice} onChangeText={setTxPrice} />
              </>
            ) : (
              <>
                <TextInput style={styles.authInput} placeholder="Nominal Kotor" placeholderTextColor="#64748b" keyboardType="numeric" value={divGross} onChangeText={setDivGross} />
                <TextInput style={styles.authInput} placeholder="Pajak" placeholderTextColor="#64748b" keyboardType="numeric" value={divTax} onChangeText={setDivTax} />
              </>
            )}

            <TouchableOpacity onPress={handleSubmitOrderModal} style={[styles.primaryBtn, { alignItems: "center", paddingVertical: 12 }]}>
              <Text style={styles.primaryBtnText}>Simpan</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL WALLET & KONVERSI FX */}
      <Modal visible={walletModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <Text style={styles.logoText}>Wallet & FX</Text>
              <TouchableOpacity onPress={() => setWalletModalVisible(false)}>
                <Ionicons name="close" size={22} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
              <TouchableOpacity onPress={() => setWalletMode("TOPUP")} style={[styles.pill, walletMode === "TOPUP" && styles.pillActive]}>
                <Text style={[styles.pillText, walletMode === "TOPUP" && styles.pillTextActive]}>Top Up IDR</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setWalletMode("FX")} style={[styles.pill, walletMode === "FX" && styles.pillActive]}>
                <Text style={[styles.pillText, walletMode === "FX" && styles.pillTextActive]}>Konversi → USD</Text>
              </TouchableOpacity>
            </View>

            {walletMode === "TOPUP" ? (
              <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
                {["STOCKBIT_IDR", "PLUANG_IDR"].map((acc) => (
                  <TouchableOpacity key={acc} onPress={() => setWalletAccount(acc)} style={[styles.pill, { flex: 1, alignItems: "center" }, walletAccount === acc && styles.pillActive]}>
                    <Text style={[styles.pillText, walletAccount === acc && styles.pillTextActive]}>
                      {acc === "STOCKBIT_IDR" ? "Stockbit" : "Pluang"}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : (
              <>
                <TextInput style={styles.authInput} placeholder="Kurs dasar USD/IDR (cth: 16000)" placeholderTextColor="#64748b" keyboardType="numeric" value={fxRate} onChangeText={setFxRate} />
                <Text style={[styles.subText, { marginBottom: 8 }]}>
                  Estimasi dapat (setelah spread 0.2775%): $
                  {((Number(walletAmount || 0) / (Number(fxRate) || 16000)) * (1 - 0.002775)).toFixed(2)}
                </Text>
              </>
            )}

            <TextInput style={styles.authInput} placeholder="Nominal IDR" placeholderTextColor="#64748b" keyboardType="numeric" value={walletAmount} onChangeText={setWalletAmount} />

            <TouchableOpacity onPress={handleSubmitWallet} style={[styles.primaryBtn, { alignItems: "center", paddingVertical: 12 }]}>
              <Text style={styles.primaryBtnText}>{walletMode === "TOPUP" ? "Simpan Top Up" : "Konversi Sekarang"}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </NavigationContainer>
      <ToolsButton api={api} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#121417" },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, backgroundColor: "#15181c", borderBottomWidth: 1, borderBottomColor: "#262b33" },
  logoText: { color: "#fff", fontSize: 19, fontWeight: "800" },
  marketToggle: { flexDirection: "row", backgroundColor: "#0f1215", borderRadius: 8, padding: 3 },
  marketBtn: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 6 },
  marketBtnActive: { backgroundColor: "#10b981" },
  marketBtnText: { color: "#94a3b8", fontWeight: "700", fontSize: 12 },
  marketBtnTextActive: { color: "#052e16" },
  pillRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10 },
  pill: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: "#2a3038" },
  pillActive: { borderColor: "#10b981", backgroundColor: "rgba(16,185,129,0.12)" },
  pillText: { color: "#94a3b8", fontSize: 12, fontWeight: "600" },
  pillTextActive: { color: "#10b981" },
  addCircleBtn: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: "#2a3038", justifyContent: "center", alignItems: "center" },
  addRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16, marginBottom: 10 },
  input: { flex: 1, backgroundColor: "#181b20", color: "#fff", borderWidth: 1, borderColor: "#2a3038", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13 },
  primaryBtn: { backgroundColor: "#10b981", paddingHorizontal: 14, paddingVertical: 9, borderRadius: 8, justifyContent: "center" },
  primaryBtnText: { color: "#052e16", fontWeight: "700", fontSize: 13 },
  stockRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#1e232a", gap: 8 },
  avatarCircle: { width: 34, height: 34, borderRadius: 17, backgroundColor: "#1f242c", justifyContent: "center", alignItems: "center" },
  avatarText: { color: "#10b981", fontWeight: "800", fontSize: 12 },
  tickerText: { color: "#fff", fontSize: 14, fontWeight: "700" },
  subText: { color: "#64748b", fontSize: 11, marginTop: 2 },
  priceText: { color: "#fff", fontSize: 13, fontWeight: "600" },
  pctText: { fontSize: 11, fontWeight: "600", marginTop: 2 },
  searchBarWrap: { flexDirection: "row", alignItems: "center", gap: 8, margin: 14, backgroundColor: "#181b20", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: "#262b33" },
  searchInput: { flex: 1, color: "#fff", fontSize: 13 },
  topTabRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#262b33", backgroundColor: "#15181c" },
  topTabItem: { flex: 1, alignItems: "center", paddingVertical: 11, borderBottomWidth: 2, borderBottomColor: "transparent" },
  topTabItemActive: { borderBottomColor: "#10b981" },
  topTabText: { color: "#64748b", fontSize: 12, fontWeight: "700" },
  topTabTextActive: { color: "#10b981" },
  card: { backgroundColor: "#181b20", borderRadius: 12, padding: 14, borderWidth: 1, borderColor: "#262b33", marginBottom: 16 },
  sectionTitle: { color: "#e2e8f0", fontSize: 14, fontWeight: "700", marginBottom: 8 },
  summaryCard: { backgroundColor: "#181b20", margin: 14, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: "#262b33" },
  summaryGridRow: { flexDirection: "row", justifyContent: "space-between" },
  summaryCol: { flex: 1 },
  summaryVal: { color: "#fff", fontSize: 14, fontWeight: "700" },
  summaryLabel: { color: "#64748b", fontSize: 11, marginTop: 2 },
  tableHeader: { flexDirection: "row", paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: "#262b33", backgroundColor: "#15181c" },
  thText: { color: "#64748b", fontSize: 10, fontWeight: "600" },
  posRow: { flexDirection: "row", paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#1e232a" },
  emptyText: { color: "#64748b", textAlign: "center", marginTop: 30, fontSize: 13 },
  authCard: { backgroundColor: "#181b20", borderRadius: 12, padding: 20, borderWidth: 1, borderColor: "#262b33" },
  authInput: { backgroundColor: "#0f1215", color: "#fff", borderWidth: 1, borderColor: "#2a3038", borderRadius: 8, paddingHorizontal: 12, height: 44, fontSize: 13, marginBottom: 12 },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "flex-end" },
  modalCard: { backgroundColor: "#181b20", borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 20, borderTopWidth: 1, borderColor: "#262b33" },
});