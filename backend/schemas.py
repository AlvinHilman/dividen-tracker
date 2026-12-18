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