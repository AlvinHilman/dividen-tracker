import React, { useState } from "react";
import { Text, TextInput, TouchableOpacity, View } from "react-native";

const box = { borderWidth: 1, borderColor: "#2a3038", borderRadius: 8, padding: 10, marginBottom: 8 };
const text = { color: "#e2e8f0" };

export default function SocialSection({ api, symbol, market, section }) {
  const [posts, setPosts] = useState([]);
  const [draft, setDraft] = useState("");
  const [shares, setShares] = useState("100");
  const [shown, setShown] = useState("");
  const [message, setMessage] = useState("");

  const run = async (fn) => {
    try { setMessage(""); await fn(); } catch (e) { setMessage(e.response?.data?.detail || "Gagal memuat"); }
  };
  const load = (ticker) => run(async () => {
    setPosts((await api.get(`/community/posts?ticker=${ticker}`)).data);
    setShown(ticker);
  });
  const send = () => draft.trim() && run(async () => {
    await api.post("/community/posts", { ticker: shown, text: draft });
    setDraft("");
    await load(shown);
  });
  const order = (side) => run(async () => {
    const r = await api.post("/live/virtual/order", { market, ticker: symbol(), side, shares: Number(shares) });
    setMessage(`${side === "BUY" ? "Beli" : "Jual"} ${r.data.ticker} di ${r.data.price} berhasil`);
  });
  const portfolio = () => run(async () => {
    const { data } = await api.get(`/live/virtual?market=${market}`);
    setMessage(`Kas ${Math.round(data.cash)}\nTotal ${Math.round(data.total)} (${data.return_pct}%)\n` +
      data.positions.map((p) => `${p.ticker} ${p.shares} lbr, P/L ${p.pl}`).join("\n"));
  });
  const button = (label, onPress) => (
    <TouchableOpacity onPress={onPress} style={[box, { marginRight: 8 }]}>
      <Text style={{ color: "#10b981" }}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View>
      {section === "Virtual" && (<View>
      <Text style={[text, { marginTop: 12, fontWeight: "700" }]}>Virtual trading (isi ticker di atas)</Text>
      <TextInput value={shares} onChangeText={setShares} keyboardType="numeric" style={[box, text]} />
      <View style={{ flexDirection: "row" }}>
        {button("Beli", () => order("BUY"))}
        {button("Jual", () => order("SELL"))}
        {button("Portofolio", portfolio)}
      </View>
      </View>)}

      <Text style={{ color: "#f59e0b" }}>{message}</Text>
      {section === "Komunitas" && (<View>
      {button("Buka komunitas saham ini", () => load(symbol()))}
      {shown !== "" && (
        <>
          <TextInput value={draft} onChangeText={setDraft} maxLength={500} placeholder={`Pendapatmu tentang ${shown}`} placeholderTextColor="#64748b" style={[box, text]} />
          {button("Kirim", send)}
          {posts.map((p) => (
            <View key={p.id} style={box}>
              <Text style={text}>{p.username}: {p.text}</Text>
              {p.replies.map((r) => <Text key={r.id} style={{ color: "#94a3b8", marginLeft: 12 }}>{r.username}: {r.text}</Text>)}
            </View>
          ))}
        </>
      )}
      </View>)}

    </View>
  );
}
