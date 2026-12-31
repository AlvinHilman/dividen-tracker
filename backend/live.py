import json
import os
import time
from typing import Literal
from urllib.parse import quote_plus
from urllib.request import Request, urlopen

import yfinance as yf
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import Column, DateTime, Float, ForeignKey, Integer, String, func
from sqlalchemy.orm import Session

from auth import get_current_user
from database import Base, get_db

router = APIRouter(prefix="/live")
START_CASH = {"IDX": 100_000_000.0, "US": 10_000.0}
_cache = {}


class VirtualTrade(Base):
    __tablename__ = "virtual_trades"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    market = Column(String, nullable=False)
    ticker = Column(String, nullable=False)
    side = Column(String, nullable=False)
    shares = Column(Float, nullable=False)
    price = Column(Float, nullable=False)
    created_at = Column(DateTime, server_default=func.now())


def get_quote(ticker: str) -> dict:
    ticker = ticker.strip().upper()
    saved = _cache.get(ticker)
    # kuota gratis GoAPI kecil, jadi harga IDX disimpan lebih lama
    ttl = 300 if ticker.endswith(".JK") and os.getenv("GOAPI_API_KEY") else 10
    if saved and time.time() - saved[0] < ttl:
        return saved[1]
    result = None
    key = os.getenv("FINNHUB_API_KEY")
    if key and not ticker.endswith(".JK"):
        try:
            req = Request(f"https://finnhub.io/api/v1/quote?symbol={quote_plus(ticker)}", headers={"X-Finnhub-Token": key})
            with urlopen(req, timeout=8) as res:
                price = json.load(res).get("c")
            if price:
                result = {"ticker": ticker, "price": float(price), "source": "Finnhub"}
        except Exception:
            pass
    goapi = os.getenv("GOAPI_API_KEY")
    if goapi and ticker.endswith(".JK"):
        try:
            req = Request(f"https://api.goapi.io/stock/idx/prices?symbols={quote_plus(ticker[:-3])}",
                          headers={"X-API-KEY": goapi, "Accept": "application/json"})
            with urlopen(req, timeout=8) as res:
                row = json.load(res)["data"]["results"][0]
            result = {"ticker": ticker, "price": float(row["close"]), "source": "GoAPI", "time": str(row["date"])}
        except Exception as e:
            print(f"GoAPI gagal untuk {ticker}: {e}")
    if not result:
        try:
            closes = yf.Ticker(ticker).history(period="1d", interval="1m", timeout=10)["Close"].dropna()
            result = {"ticker": ticker, "price": float(closes.iloc[-1]), "source": "Yahoo (bisa tertunda)",
                      "time": closes.index[-1].isoformat()}
        except Exception:
            raise HTTPException(502, f"Harga {ticker} tidak tersedia")
    _cache[ticker] = (time.time(), result)
    return result


@router.get("/quote", dependencies=[Depends(get_current_user)])
def quote(ticker: str):
    return get_quote(ticker)


def portfolio(db: Session, user_id: int, market: str):
    cash, positions = START_CASH[market], {}
    trades = db.query(VirtualTrade).filter_by(user_id=user_id, market=market).order_by(VirtualTrade.id).all()
    for t in trades:
        p = positions.setdefault(t.ticker, {"shares": 0.0, "avg": 0.0})
        if t.side == "BUY":
            p["avg"] = (p["shares"] * p["avg"] + t.shares * t.price) / (p["shares"] + t.shares)
            p["shares"] += t.shares
            cash -= t.shares * t.price
        else:
            p["shares"] -= t.shares
            cash += t.shares * t.price
    return cash, {k: v for k, v in positions.items() if v["shares"] > 0}


class Order(BaseModel):
    market: Literal["IDX", "US"]
    ticker: str = Field(min_length=1, max_length=20)
    side: Literal["BUY", "SELL"]
    shares: int = Field(gt=0)


@router.get("/virtual")
def virtual(market: Literal["IDX", "US"] = "IDX", db: Session = Depends(get_db), user=Depends(get_current_user)):
    cash, positions = portfolio(db, user.id, market)
    rows, total = [], cash
    for ticker, p in positions.items():
        try:
            price = get_quote(ticker)["price"]
        except HTTPException:
            price = p["avg"]
        total += price * p["shares"]
        rows.append({"ticker": ticker, "shares": p["shares"], "avg": round(p["avg"], 2), "price": price,
                     "pl": round((price - p["avg"]) * p["shares"], 2)})
    return {"cash": cash, "total": total, "return_pct": round((total / START_CASH[market] - 1) * 100, 2), "positions": rows}


@router.post("/virtual/order")
def order(o: Order, db: Session = Depends(get_db), user=Depends(get_current_user)):
    ticker = o.ticker.strip().upper()
    if o.market == "IDX":
        if not ticker.endswith(".JK"):
            ticker += ".JK"
        if o.shares % 100:
            raise HTTPException(400, "Saham IDX harus kelipatan 100 lembar (1 lot)")
    price = get_quote(ticker)["price"]
    cash, positions = portfolio(db, user.id, o.market)
    if o.side == "BUY" and o.shares * price > cash:
        raise HTTPException(400, "Saldo virtual tidak cukup")
    if o.side == "SELL" and o.shares > positions.get(ticker, {}).get("shares", 0):
        raise HTTPException(400, "Lembar yang dimiliki tidak cukup")
    db.add(VirtualTrade(user_id=user.id, market=o.market, ticker=ticker, side=o.side, shares=o.shares, price=price))
    db.commit()
    return {"ticker": ticker, "price": price}
