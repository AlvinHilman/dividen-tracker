from sqlalchemy import Column, Integer, String, Float, Date, ForeignKey, Boolean
from sqlalchemy.orm import relationship
from database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String, unique=True, index=True, nullable=False)
    email = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=False)
    is_pluang_plus = Column(Boolean, default=False)


class Broker(Base):
    __tablename__ = "brokers"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, index=True, nullable=False)
    market = Column(String, default="IDX")  # IDX / US / BOTH


class PortfolioGroup(Base):
    __tablename__ = "portfolio_groups"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    name = Column(String, nullable=False)
    target_pct = Column(Float, default=0.0)  # Target alokasi % (Fitur 5: Rebalance)


class TickerGroupAssignment(Base):
    __tablename__ = "ticker_group_assignments"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    ticker = Column(String, index=True, nullable=False)
    group_id = Column(Integer, ForeignKey("portfolio_groups.id"), nullable=False)


class Transaction(Base):
    __tablename__ = "transactions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    broker_id = Column(Integer, ForeignKey("brokers.id"), nullable=False)
    ticker = Column(String, index=True, nullable=False)
    market = Column(String, nullable=False)   # IDX atau US
    tx_type = Column(String, nullable=False)  # BUY atau SELL
    shares = Column(Float, nullable=False)
    price = Column(Float, nullable=False)
    tx_date = Column(Date, nullable=False)

    broker = relationship("Broker")


class Dividend(Base):
    __tablename__ = "dividends"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    broker_id = Column(Integer, ForeignKey("brokers.id"), nullable=False)
    ticker = Column(String, index=True, nullable=False)
    market = Column(String, nullable=False)
    gross_amount = Column(Float, nullable=False)
    tax_amount = Column(Float, default=0.0)
    net_amount = Column(Float, nullable=False)
    pay_date = Column(Date, nullable=False)

    broker = relationship("Broker")


class WalletTransaction(Base):
    __tablename__ = "wallet_transactions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    broker_id = Column(Integer, ForeignKey("brokers.id"), nullable=False)
    platform = Column(String, default="STOCKBIT")
    payment_method = Column(String, default="RDN")
    currency = Column(String, nullable=False)
    tx_type = Column(String, nullable=False)  # DEPOSIT / WITHDRAW
    gross_amount = Column(Float, nullable=False)
    fee_amount = Column(Float, default=0.0)
    net_amount = Column(Float, nullable=False)
    note = Column(String, default="")
    tx_date = Column(Date, nullable=False)

    broker = relationship("Broker")


class FXConversion(Base):
    __tablename__ = "fx_conversions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    broker_id = Column(Integer, ForeignKey("brokers.id"), nullable=False)
    direction = Column(String, default="IDR_TO_USD")
    idr_amount = Column(Float, nullable=False)
    usd_amount = Column(Float, nullable=False)
    mid_market_rate = Column(Float, nullable=False)
    effective_rate = Column(Float, nullable=False)
    spread_pct = Column(Float, default=0.002775)
    conv_date = Column(Date, nullable=False)

    broker = relationship("Broker")

class WatchlistItem(Base):
    __tablename__ = "watchlist_items"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    market = Column(String(10), nullable=False)  # "IDX" atau "US"
    ticker = Column(String(20), nullable=False)
