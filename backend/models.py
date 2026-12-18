from sqlalchemy import Column, Integer, String, Float, Date, ForeignKey
from sqlalchemy.orm import relationship
from database import Base

class Broker(Base):
    __tablename__ = "brokers"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, index=True, nullable=False)
    buy_fee_pct = Column(Float, default=0.0015)   # Contoh: 0.15%
    sell_fee_pct = Column(Float, default=0.0025)  # Contoh: 0.25%

    transactions = relationship("Transaction", back_populates="broker")


class Transaction(Base):
    __tablename__ = "transactions"

    id = Column(Integer, primary_key=True, index=True)
    broker_id = Column(Integer, ForeignKey("brokers.id"), nullable=False)
    ticker = Column(String, index=True, nullable=False)  # Contoh: BBCA.JK, QQQ, JEPI
    market = Column(String, nullable=False)              # IDX atau US
    tx_type = Column(String, nullable=False)             # BUY atau SELL
    shares = Column(Float, nullable=False)               # Jumlah lembar saham
    price = Column(Float, nullable=False)                # Harga per lembar
    tx_date = Column(Date, nullable=False)

    broker = relationship("Broker", back_populates="transactions")

class Dividend(Base):
    __tablename__ = "dividends"

    id = Column(Integer, primary_key=True, index=True)
    broker_id = Column(Integer, ForeignKey("brokers.id"), nullable=False)
    ticker = Column(String, index=True, nullable=False)   # Contoh: BBCA.JK, BBRI.JK, JEPI
    market = Column(String, nullable=False)               # IDX atau US
    gross_amount = Column(Float, nullable=False)          # Dividen kotor (sebelum pajak)
    tax_amount = Column(Float, default=0.0)               # Potongan pajak (misal 15% US / 10% IDX)
    net_amount = Column(Float, nullable=False)            # Dividen bersih yang diterima
    pay_date = Column(Date, nullable=False)

    broker = relationship("Broker")

class WalletTransaction(Base):
    __tablename__ = "wallet_transactions"

    id = Column(Integer, primary_key=True, index=True)
    broker_id = Column(Integer, ForeignKey("brokers.id"), nullable=False)
    currency = Column(String, nullable=False)       # "IDR" atau "USD"
    tx_type = Column(String, nullable=False)        # "DEPOSIT", "WITHDRAW"
    gross_amount = Column(Float, nullable=False)
    fee_amount = Column(Float, default=0.0)
    net_amount = Column(Float, nullable=False)
    note = Column(String, default="")
    tx_date = Column(Date, nullable=False)

    broker = relationship("Broker")


class FXConversion(Base):
    __tablename__ = "fx_conversions"

    id = Column(Integer, primary_key=True, index=True)
    broker_id = Column(Integer, ForeignKey("brokers.id"), nullable=False)
    direction = Column(String, default="IDR_TO_USD")  # "IDR_TO_USD" atau "USD_TO_IDR"
    idr_amount = Column(Float, nullable=False)
    usd_amount = Column(Float, nullable=False)
    mid_market_rate = Column(Float, nullable=False)
    effective_rate = Column(Float, nullable=False)
    spread_pct = Column(Float, default=0.002775)
    conv_date = Column(Date, nullable=False)

    broker = relationship("Broker")