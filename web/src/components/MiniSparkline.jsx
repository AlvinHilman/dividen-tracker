export default function MiniSparkline({ data }) {
  if (!data || data.length < 2) return <div style={{ width: 56, height: 22, color: "#475569", fontSize: 10, textAlign: "center" }}>–</div>;
  const min = Math.min(...data);
  const range = Math.max(...data) - min || 1;
  const points = data.map((v, i) => `${(i / (data.length - 1)) * 56},${20 - ((v - min) / range) * 18}`).join(" ");
  return (
    <svg width="56" height="22" viewBox="0 0 56 22" style={{ display: "block", flexShrink: 0 }}>
      <polyline points={points} fill="none" stroke={data[data.length - 1] >= data[0] ? "#10b981" : "#f43f5e"} strokeWidth="1.5" />
    </svg>
  );
}
