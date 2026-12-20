export default function MiniSparkline({ isUp = true, seed = 1 }) {
  const color = isUp ? "#10b981" : "#f43f5e";
  const points = isUp
    ? [
        [0, 18], [8, 15], [16, 17], [24, 11],
        [32, 13], [40, 8], [48, 9], [56, 4],
      ]
    : [
        [0, 5], [8, 8], [16, 6], [24, 11],
        [32, 10], [40, 15], [48, 13], [56, 18],
      ];

  const offset = (seed % 3) - 1;
  const d = points
    .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x},${Math.max(2, Math.min(20, y + (i % 2 === 0 ? offset : -offset)))}`)
    .join(" ");

  return (
    <svg width="56" height="22" viewBox="0 0 56 22" style={{ display: "block" }}>
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}