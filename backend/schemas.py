from pydantic import BaseModel
from datetime import date

class BrokerCreate(BaseModel):
    name: str
    buy_fee_pct: float = 0.0015   # Default 0.15%
    sell_fee_pct: float = 0.0025  # Default 0.25%

class BrokerResponse(BrokerCreate):
    id: int

    class Config:
        from_attributes = True

class TransactionCreate(BaseModel):
    broker_id: int
    ticker: str
    market: str      # "IDX" atau "US"
    tx_type: str     # "BUY" atau "SELL"
    shares: float    # Jumlah lembar (contoh 1 lot IDX = 100 lembar)
    price: float     # Harga per lembar
    tx_date: date

class TransactionResponse(TransactionCreate):
    id: int

    class Config:
        from_attributes = True

class DividendCreate(BaseModel):
    broker_id: int
    ticker: str
    market: str           # "IDX" atau "US"
    gross_amount: float   # Nominal kotor
    tax_amount: float = 0.0
    pay_date: date

class DividendResponse(DividendCreate):
    id: int
    net_amount: float

    class Config:
        from_attributes = True

class WalletTxCreate(BaseModel):
    broker_id: int
    platform: str = "STOCKBIT"       # "STOCKBIT" atau "PLUANG"
    payment_method: str = "RDN"      # "RDN", "BCA_DIRECT", "VA_BCA_BRI_MDR", "GOPAY", "USD_DIRECT"
    currency: str = "IDR"            # "IDR" atau "USD"
    tx_type: str = "DEPOSIT"         # "DEPOSIT" atau "WITHDRAW"
    gross_amount: float
    fee_amount: float = 0.0          # Otomatis dihitung jika platform == "PLUANG" & DEPOSIT
    note: str = ""
    tx_date: date

class WalletTxResponse(WalletTxCreate):
    id: int
    net_amount: float

    class Config:
        from_attributes = True


class FXConvertCreate(BaseModel):
    broker_id: int
    direction: str = "IDR_TO_USD"   # "IDR_TO_USD" atau "USD_TO_IDR"
    amount: float                   # Nominal sumber (IDR jika IDR_TO_USD, USD jika USD_TO_IDR)
    mid_market_rate: float          # Misal 18419
    conv_date: date

class FXConvertResponse(BaseModel):
    id: int
    broker_id: int
    direction: str
    idr_amount: float
    usd_amount: float
    mid_market_rate: float
    effective_rate: float
    spread_pct: float
    conv_date: date

    class Config:
        from_attributes = True