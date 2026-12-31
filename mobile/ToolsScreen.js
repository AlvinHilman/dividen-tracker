import React, { useState } from "react";
import { ActivityIndicator, Linking, Modal, SafeAreaView, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";

import SocialSection from "./SocialSection";
import ExtraSection from "./ExtraSection";

const text = { color: "#e2e8f0", marginBottom: 4 };
const box = { borderWidth: 1, borderColor: "#2a3038", borderRadius: 8, padding: 10, marginBottom: 8 };

export default function ToolsButton({ api }) {
  const [open, setOpen] = useState(false);
  const [market, setMarket] = useState("IDX");
  const [ticker, setTicker] = useState("");
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState("");

  const load = async (url) => {
    setRows([]);
    setStatus("loading");
    try {
      const res = await api.get(url, { timeout: 60000 });
      setRows(res.data);
      setStatus(res.data.length ? "" : "Tidak ada data");
    } catch (e) {
      setStatus(e.response?.data?.detail || "Gagal memuat");
    }
  };
  const symbol = () => {
    const t = ticker.trim().toUpperCase();
    return market === "IDX" && !t.endsWith(".JK") ? `${t}.JK` : t;
  };
  const button = (label, onPress) => (
    <TouchableOpacity onPress={onPress} style={[box, { marginRight: 8 }]}>
      <Text style={{ color: "#10b981" }}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <>
      <TouchableOpacity onPress={() => setOpen(true)} style={{ position: "absolute", right: 16, bottom: 90, backgroundColor: "#10b981", borderRadius: 24, padding: 14 }}>
        <Text style={{ color: "#fff", fontWeight: "700" }}>Tools</Text>
      </TouchableOpacity>
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: "#0f1215" }}>
          <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 40 }}>
            <View style={{ flexDirection: "row" }}>
              {button("Tutup", () => setOpen(false))}
              {button(`Pasar: ${market}`, () => { setMarket(market === "IDX" ? "US" : "IDX"); setRows([]); })}
              {button("Screener", () => load(`/tools/screener?market=${market}`))}
            </View>
            <TextInput value={ticker} onChangeText={setTicker} placeholder="Ticker, mis. BBCA" placeholderTextColor="#64748b" autoCapitalize="characters" style={[box, { color: "#fff" }]} />
            {button("Cari berita", () => ticker.trim() && load(`/tools/news?ticker=${symbol()}`))}
            {status === "loading" ? <ActivityIndicator /> : <Text style={text}>{status}</Text>}
            {rows.map((r) => r.title ? (
              <TouchableOpacity key={r.url} style={box} onPress={() => Linking.openURL(r.url)}>
                <Text style={text}>{r.title}</Text>
                <Text style={{ color: "#64748b" }}>{r.source} {r.date}</Text>
              </TouchableOpacity>
            ) : (
              <View key={r.ticker} style={box}>
                <Text style={text}>{r.ticker}  {r.price}</Text>
                <Text style={{ color: "#94a3b8" }}>Yield {r.yield}% | PER {r.per ?? "-"} | PBV {r.pbv ?? "-"}</Text>
              </View>
            ))}
            <SocialSection api={api} symbol={symbol} market={market} />
            <ExtraSection api={api} symbol={symbol} market={market} />
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </>
  );
}
