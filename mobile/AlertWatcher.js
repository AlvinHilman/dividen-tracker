import { useEffect } from "react";
import { Alert } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

const read = async () => JSON.parse((await AsyncStorage.getItem("price_alerts")) || "[]");

// Dipasang di luar Modal, jadi tetap berjalan selama aplikasi terbuka
export default function AlertWatcher({ api }) {
  useEffect(() => {
    const check = async () => {
      try {
        for (const a of await read()) {
          try {
            const { price } = (await api.get(`/tools/quote?ticker=${a.ticker}`)).data;
            if (a.above ? price >= a.price : price <= a.price) {
              const rest = (await read()).filter((x) => x.id !== a.id);
              await AsyncStorage.setItem("price_alerts", JSON.stringify(rest));
              Alert.alert("Price alert", `${a.ticker} sekarang ${price} (target ${a.price})`);
            }
          } catch (e) {}
        }
      } catch (e) {}
    };
    check();
    const timer = setInterval(check, 60000);
    return () => clearInterval(timer);
  }, []);
  return null;
}
