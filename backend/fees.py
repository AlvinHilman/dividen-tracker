import math

def round_up(value: float, decimals: int = 2) -> float:
    multiplier = 10 ** decimals
    return math.ceil(value * multiplier - 1e-9) / multiplier


def calculate_stockbit_idx_fee(
    gross: float,
    tx_type: str,
    instrument_type: str = "STOCK",  # "STOCK" atau "ETF"
) -> float:
    """
    Stockbit Sekuritas (IDR) - All-in:
    - Beli (Saham & ETF): 0.15%
    - Jual Saham: 0.25% (termasuk PPh Final 0.1%)
    - Jual ETF/Right/Warrant: 0.15%
    """
    tx_type = tx_type.upper()
    inst = instrument_type.upper()

    if tx_type == "BUY":
        return round(gross * 0.0015, 2)
    else:  # SELL
        rate = 0.0025 if inst == "STOCK" else 0.0015
        return round(gross * rate, 2)


def calculate_pluang_us_fee(
    gross: float,
    shares: float,
    tx_type: str,
    is_pluang_plus: bool = False,
) -> float:
    """
    Pluang Saham AS (USD):
    - Biaya Transaksi: 0.30% (Reguler) / 0.20% (Pluang Plus)
    - JFX & KBI: 0.05% (maks $0.10 per transaksi)
    - PPN: 11% atas (Biaya Transaksi + JFX & KBI), dibulatkan ke atas 2 desimal
    - Khusus JUAL:
      * SEC: max(gross * 0.0000206, $0.01)
      * TAF (FINRA): min(max(shares * 0.000166, $0.01), $8.30)
      * CAT (FINRA): max(shares * 0.0000265, $0.01)
    """
    tx_rate = 0.0020 if is_pluang_plus else 0.0030
    fee_tx = gross * tx_rate
    fee_jfx = min(gross * 0.0005, 0.10)
    ppn = round_up((fee_tx + fee_jfx) * 0.11, 2)
    total = fee_tx + fee_jfx + ppn

    if tx_type.upper() == "SELL":
        fee_sec = max(gross * 0.0000206, 0.01)
        fee_taf = min(max(shares * 0.000166, 0.01), 8.30)
        fee_cat = max(shares * 0.0000265, 0.01)
        total += fee_sec + fee_taf + fee_cat

    return round(total, 4)


def calculate_pluang_fx_idr_to_usd(idr_amount: float, mid_market_rate: float):
    """
    Spread Pluang: 0.25% + PPN 11% = 0.2775% efektif per arah.
    """
    effective_spread_pct = 0.002775
    usd_received = (idr_amount / mid_market_rate) * (1.0 - effective_spread_pct)
    effective_rate = mid_market_rate * (1.0 + effective_spread_pct)
    return {
        "usd_received": round(usd_received, 4),
        "effective_rate": round(effective_rate, 2),
        "spread_pct": effective_spread_pct,
    }


def calculate_pluang_fx_usd_to_idr(usd_amount: float, mid_market_rate: float):
    effective_spread_pct = 0.002775
    idr_received = (usd_amount * mid_market_rate) * (1.0 - effective_spread_pct)
    effective_rate = mid_market_rate * (1.0 - effective_spread_pct)
    return {
        "idr_received": round(idr_received, 2),
        "effective_rate": round(effective_rate, 2),
        "spread_pct": effective_spread_pct,
    }

def calculate_pluang_topup_fee(gross_amount: float, method: str) -> dict:
    """
    Menghitung biaya admin dasar + PPN 11% dari biaya untuk Top Up Pluang.
    method:
      - "BCA_DIRECT"      : Rp0 (min Rp500.000)
      - "VA_BCA_BRI_MDR"  : <= Rp2.000.000 -> Rp4.500 + PPN Rp495 = Rp4.995
                            > Rp2.000.000  -> Rp1.500 + PPN Rp165 = Rp1.665
      - "GOPAY"           : 1.5% + PPN 0.165% = 1.665% dari nominal
      - "RDN"             : Rp0
      - "USD_DIRECT"      : Rp0
      - "MANUAL"          : 0 (pakai fee_amount manual dari user)
    """
    m = method.upper()
    admin_fee = 0.0
    ppn = 0.0

    if m == "BCA_DIRECT":
        admin_fee, ppn = 0.0, 0.0
    elif m == "VA_BCA_BRI_MDR":
        if gross_amount <= 2_000_000:
            admin_fee = 4500.0
            ppn = 495.0
        else:
            admin_fee = 1500.0
            ppn = 165.0
    elif m == "GOPAY":
        admin_fee = round(gross_amount * 0.015, 2)
        ppn = round(admin_fee * 0.11, 2)
    elif m in ("RDN", "USD_DIRECT"):
        admin_fee, ppn = 0.0, 0.0

    total_fee = round(admin_fee + ppn, 2)
    return {
        "admin_fee": admin_fee,
        "ppn": ppn,
        "total_fee": total_fee,
        "net_amount": round(gross_amount - total_fee, 2),
    }