export function calcIdxFee(txType, shares, price) {
  const gross = (Number(shares) || 0) * (Number(price) || 0);
  const feeRate = txType === "BUY" ? 0.0015 : 0.0025;
  const brokerFee = gross * feeRate;
  const stampDuty = gross > 10000000 ? 10000 : 0;
  const totalFee = brokerFee + stampDuty;
  const net = txType === "BUY" ? gross + totalFee : gross - totalFee;
  return { gross, brokerFee, stampDuty, totalFee, net };
}

export function calcUsFee(txType, shares, price, isPlus = false) {
  const qty = Number(shares) || 0;
  const px = Number(price) || 0;
  const gross = qty * px;
  if (gross <= 0) return { gross: 0, platformFee: 0, jfxFee: 0, ppn: 0, regFees: 0, totalFee: 0, net: 0 };

  const rate = isPlus ? 0.002 : 0.003;
  const platformFee = gross * rate;
  const jfxFee = Math.min(gross * 0.0005, 0.1);
  const ppn = Math.ceil((platformFee + jfxFee) * 0.11 * 100) / 100;

  let regFees = 0;
  if (txType === "SELL") {
    const sec = Math.max(gross * 0.0000206, 0.01);
    const taf = Math.min(Math.max(qty * 0.000166, 0.01), 8.3);
    const cat = Math.max(qty * 0.0000265, 0.01);
    regFees = sec + taf + cat;
  }

  const totalFee = platformFee + jfxFee + ppn + regFees;
  const net = txType === "BUY" ? gross + totalFee : gross - totalFee;
  return { gross, platformFee, jfxFee, ppn, regFees, totalFee, net };
}

export function calcWalletFee(method, amount) {
  const gross = Number(amount) || 0;
  if (gross <= 0) return { fee: 0, net: 0 };
  if (method === "VA_BCA_BRI_MDR") {
    const fee = gross > 2000000 ? 1665 : 4995;
    return { fee, net: Math.max(gross - fee, 0) };
  }
  if (method === "GOPAY") {
    const fee = gross * 0.01665;
    return { fee, net: Math.max(gross - fee, 0) };
  }
  return { fee: 0, net: gross };
}

export function calcFxConversion(direction, amount, midRate) {
  const val = Number(amount) || 0;
  const rate = Number(midRate) || 1;
  const spread = 0.002775;
  if (direction === "IDR_TO_USD") {
    const usd = (val / rate) * (1 - spread);
    const effectiveRate = rate * (1 + spread);
    return { received: usd, currency: "USD", effectiveRate };
  }
  const idr = val * rate * (1 - spread);
  const effectiveRate = rate * (1 - spread);
  return { received: idr, currency: "IDR", effectiveRate };
}