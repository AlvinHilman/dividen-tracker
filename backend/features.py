import math
import time
from concurrent.futures import ThreadPoolExecutor

import yfinance as yf
from fastapi import APIRouter, Depends, HTTPException

from auth import get_current_user

router = APIRouter(prefix="/tools", dependencies=[Depends(get_current_user)])
BENCHMARK = {"IDX": ("^JKSE", "IHSG"), "US": ("^GSPC", "S&P 500")}
UNIVERSE = {
    "IDX": "BBCA BBRI BMRI BBNI TLKM ASII UNVR ICBP INDF ADRO PTBA ITMG ANTM UNTR KLBF SMGR PGAS MDKA CPIN HMSP".split(),
    "US": "AAPL MSFT JNJ KO PEP PG XOM CVX VZ T O MCD ABBV PFE JPM".split(),
}
_cache = {}


def num(value, factor=1):
    if isinstance(value, (int, float)) and math.isfinite(value):
        return round(value * factor, 2)
    return None


def history(ticker, period):
    try:
        hist = yf.Ticker(ticker).history(period=period, timeout=10)
        return hist.dropna(subset=["Open", "High", "Low", "Close"])
    except Exception:
        raise HTTPException(502, "Gagal mengambil data Yahoo Finance")


@router.get("/chart")
def chart(ticker: str, market: str = "IDX", period: str = "6mo"):
    stock = history(ticker.upper(), period)
    if stock.empty:
        raise HTTPException(404, "Data harga tidak ditemukan")
    symbol, label = BENCHMARK.get(market, BENCHMARK["IDX"])
    candles = [
        {"date": i.strftime("%Y-%m-%d"), "o": num(float(r["Open"])), "h": num(float(r["High"])),
         "l": num(float(r["Low"])), "c": num(float(r["Close"]))}
        for i, r in stock.iterrows()
    ]
    compare = []
    index = history(symbol, period)
    if not index.empty:
        bench = {i.strftime("%Y-%m-%d"): float(r["Close"]) for i, r in index.iterrows()}
        common = [c for c in candles if c["date"] in bench]
        if common:
            s0, b0 = common[0]["c"], bench[common[0]["date"]]
            compare = [{"date": c["date"], "stock": num(c["c"] / s0 - 1, 100),
                        "bench": num(bench[c["date"]] / b0 - 1, 100)} for c in common]
    return {"candles": candles, "compare": compare, "benchmark": label}


def screen_one(ticker):
    try:
        info = yf.Ticker(ticker).info
        price = num(info.get("currentPrice") or info.get("regularMarketPrice"))
        if not price:
            return None
        return {"ticker": ticker, "price": price, "sector": info.get("sector") or "-",
                "yield": num(info.get("trailingAnnualDividendYield"), 100) or 0,
                "per": num(info.get("trailingPE")), "pbv": num(info.get("priceToBook"))}
    except Exception:
        return None


@router.get("/screener")
def screener(market: str = "IDX"):
    market = market if market in UNIVERSE else "IDX"
    saved = _cache.get(market)
    if saved and time.time() - saved[0] < 3600:
        return saved[1]
    names = [t + (".JK" if market == "IDX" else "") for t in UNIVERSE[market]]
    with ThreadPoolExecutor(max_workers=6) as pool:
        rows = [r for r in pool.map(screen_one, names) if r]
    if not rows:
        raise HTTPException(502, "Data screener tidak tersedia")
    _cache[market] = (time.time(), rows)
    return rows


@router.get("/quote")
def quote(ticker: str):
    hist = history(ticker.upper(), "5d")
    if hist.empty:
        raise HTTPException(404, "Ticker tidak ditemukan")
    return {"ticker": ticker.upper(), "price": num(float(hist["Close"].iloc[-1]))}


@router.get("/news")
def news(ticker: str):
    try:
        items = yf.Ticker(ticker.upper()).news or []
    except Exception:
        raise HTTPException(502, "Gagal mengambil berita")
    result = []
    for item in items[:10]:
        c = item.get("content") or item
        url = (c.get("canonicalUrl") or {}).get("url") or c.get("link")
        if c.get("title") and url and url.startswith("http"):
            result.append({"title": c["title"], "url": url,
                           "source": (c.get("provider") or {}).get("displayName") or c.get("publisher") or "",
                           "date": str(c.get("pubDate") or "")[:10]})
    return result
