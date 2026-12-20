from pydantic import BaseModel
from datetime import date
from typing import Optional


# --- AUTH ---
class UserRegister(BaseModel):
    username: str
    email: str
    password: str

class UserLogin(BaseModel):
    username: str
    password: str

class UserResponse(BaseModel):
    id: int
    username: str
    email: str
    is_pluang_plus: bool

    class Config:
        from_attributes = True

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


# --- BROKER ---
class BrokerCreate(BaseModel):
    name: str
    market: str = "IDX"

class BrokerResponse(BrokerCreate):
    id: int

    class Config:
        from_attributes = True


# --- TRANSAKSI SAHAM ---
class TransactionCreate(BaseModel):
    broker_id: int
    ticker: str
    market: str
    tx_type: str
    shares: float
    price: float
    tx_date: date

class TransactionUpdate(BaseModel):
    ticker: Optional[str] = None
    market: Optional[str] = None
    tx_type: Optional[str] = None
    shares: Optional[float] = None
    price: Optional[float] = None
    tx_date: Optional[date] = None

class TransactionResponse(TransactionCreate):
    id: int

    class Config:
        from_attributes = True


# --- DIVIDEN ---
class DividendCreate(BaseModel):
    broker_id: int
    ticker: str
    market: str
    gross_amount: float
    tax_amount: float = 0.0
    pay_date: date

class DividendUpdate(BaseModel):
    ticker: Optional[str] = None
    market: Optional[str] = None
    gross_amount: Optional[float] = None
    tax_amount: Optional[float] = None
    pay_date: Optional[date] = None

class DividendResponse(DividendCreate):
    id: int
    net_amount: float

    class Config:
        from_attributes = True


# --- WALLET & KONVERSI FX ---
class WalletTxCreate(BaseModel):
    broker_id: int
    platform: str = "STOCKBIT"
    payment_method: str = "RDN"
    currency: str = "IDR"
    tx_type: str = "DEPOSIT"
    gross_amount: float
    fee_amount: float = 0.0
    note: str = ""
    tx_date: date

class WalletTxUpdate(BaseModel):
    currency: Optional[str] = None
    tx_type: Optional[str] = None
    gross_amount: Optional[float] = None
    fee_amount: Optional[float] = None
    note: Optional[str] = None
    tx_date: Optional[date] = None

class WalletTxResponse(BaseModel):
    id: int
    broker_id: int
    currency: str
    tx_type: str
    gross_amount: float
    fee_amount: float
    net_amount: float
    note: str
    tx_date: date

    class Config:
        from_attributes = True


class FXConvertCreate(BaseModel):
    broker_id: int
    direction: str = "IDR_TO_USD"
    amount: float
    mid_market_rate: float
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


# --- PORTFOLIO GROUP & REBALANCE ---
class GroupCreate(BaseModel):
    name: str
    target_pct: float = 0.0

class GroupUpdate(BaseModel):
    name: Optional[str] = None
    target_pct: Optional[float] = None

class GroupResponse(BaseModel):
    id: int
    name: str
    target_pct: float

    class Config:
        from_attributes = True

class TickerGroupAssign(BaseModel):
    ticker: str
    group_id: Optional[int] = None

class WatchlistCreate(BaseModel):
    market: str
    ticker: str

class GroupAssign(BaseModel):
    ticker: str
    group_id: Optional[int] = None