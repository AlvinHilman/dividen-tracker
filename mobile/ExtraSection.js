import React, { useEffect, useState } from "react";
import { Alert, Text, TextInput, TouchableOpacity, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Line, Rect } from "react-native-svg";

const box = { borderWidth: 1, borderColor: "#2a3038", borderRadius: 8, padding: 10, marginBottom: 8 };
const text = { color: "#e2e8f0" };
const title = [text, { marginTop: 12, marginBottom: 4, fontWeight: "700" }];

function Button({ label, onPress }) {
  return (
    <TouchableOpacity onPress={onPress} style={box}>
      <Text style={{ color: "#10b981" }}>{label}</Text>
    </TouchableOpacity>
  );
}

function Field({ label, value, onChange }) {
  return <TextInput value={value} onChangeText={onChange} keyboardType="numeric" placeholder={label} placeholderTextColor="#64748b" style={[box, text]} />;
}

export default function ExtraSection({ api, symbol, market }) {
  const [candles, setCandles] = useState([]);
  const [income, setIncome] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [target, setTarget] = useState("");
  const [sim, setSim] = useState({});
  const [message, setMessage] = useState("");

  useEffect(() => {
    AsyncStorage.getItem("price_alerts").then((v) => v && setAlerts(JSON.parse(v))).catch(() => {});
  }, []);

  const save = (next) => {
    setAlerts(next);
    AsyncStorage.setItem("price_alerts", JSON.stringify(next)).catch(() => {});
  };
  const run = async (fn) => {
    try { setMessage(""); await fn(); } catch (e) { setMessage(e.response?.data?.detail || "Gagal memuat"); }
  };

  // Alert dicek tiap 1 menit selama aplikasi terbuka
  useEffect(() => {
    if (!alerts.length) return;
    const check = async () => {
      for (const a of alerts) {
        try {
          const { price } = (await api.get(`/tools/quote?ticker=${a.ticker}`)).data;
          if (a.above ? price >= a.price : price <= a.price) {
            Alert.alert("Price alert", `${a.ticker} sekarang ${price} (target ${a.price})`);
            save(alerts.filter((x) => x.id !== a.id));
            return;
          }
        } catch (e) {}
      }
    };
    check();
    const timer = setInterval(check, 60000);
    return () => clearInterval(timer);
  }, [alerts]);

  const addAlert = () => run(async () => {
    const goal = Number(target);
    if (!(goal > 0)) return;
    const ticker = symbol();
    const { price } = (await api.get(`/tools/quote?ticker=${ticker}`)).data;
    save([...alerts, { id: Date.now(), ticker, price: goal, above: goal > price }]);
    setTarget("");
  });
  const loadChart = () => run(async () => {
    setCandles((await api.get(`/tools/chart?ticker=${symbol()}&market=${market}&period=3mo`)).data.candles);
  });
  const loadIncome = () => run(async () => {
    setIncome((await api.get(`/income/overview?market=${market}`, { timeout: 60000 })).data);
  });

  const max = Math.max(...candles.map((c) => c.h));
  const min = Math.min(...candles.map((c) => c.l));
  const y = (v) => 5 + ((max - v) / (max - min || 1)) * 140;
  const w = 320 / (candles.length || 1);
  const n = (key) => Number(sim[key]) || 0;
  const total = n("shares") + n("add");
  const average = total ? (n("shares") * n("avg") + n("add") * n("price")) / total : 0;
  const today = new Date().toLocaleDateString("en-CA");

  return (
    <View>
      <Text style={{ color: "#f43f5e" }}>{message}</Text>
      <Text style={title}>Candlestick 3 bulan</Text>
      <Button label="Tampilkan chart" onPress={loadChart} />
      {candles.length > 0 && (
        <Svg width="100%" height={150} viewBox="0 0 320 150">
          {candles.map((c, i) => {
            const color = c.c >= c.o ? "#10b981" : "#f43f5e";
            return (
              <React.Fragment key={c.date}>
                <Line x1={i * w + w / 2} x2={i * w + w / 2} y1={y(c.h)} y2={y(c.l)} stroke={color} />
                <Rect x={i * w + w * 0.15} width={w * 0.7} y={y(Math.max(c.o, c.c))} height={Math.max(Math.abs(y(c.o) - y(c.c)), 1)} fill={color} />
              </React.Fragment>
            );
          })}
        </Svg>
      )}

      <Text style={title}>Price alert</Text>
      <Field label="Harga target" value={target} onChange={setTarget} />
      <Button label="Tambah alert" onPress={addAlert} />
      {alerts.map((a) => (
        <Button key={a.id} label={`${a.ticker} ${a.above ? "≥" : "≤"} ${a.price}  (ketuk untuk hapus)`} onPress={() => save(alerts.filter((x) => x.id !== a.id))} />
      ))}

      <Text style={title}>Dividen</Text>
      <Button label="Muat kalender dividen" onPress={loadIncome} />
      {income && (
        <View>
          <Text style={text}>Proyeksi setahun (kotor): {Math.round(income.projected_total).toLocaleString("id-ID")}</Text>
          {income.events.map((e) => (
            <Text key={e.ticker + e.date} style={{ color: e.date >= today ? "#f59e0b" : "#64748b" }}>
              {e.date}  {e.ticker}  {e.value ?? "nominal belum ada"}
            </Text>
          ))}
        </View>
      )}

      <Text style={title}>Simulasi average down</Text>
      {[["shares", "Lembar dimiliki"], ["avg", "Harga rata-rata"], ["add", "Lembar tambahan"], ["price", "Harga beli baru"]].map(([key, label]) => (
        <Field key={key} label={label} value={sim[key]} onChange={(v) => setSim({ ...sim, [key]: v })} />
      ))}
      <Text style={text}>Rata-rata baru: {average.toFixed(2)} ({total} lembar)</Text>
    </View>
  );
}
