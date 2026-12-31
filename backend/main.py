from datetime import date, datetime, timedelta
from typing import Optional
import os

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import inspect, text
from sqlalchemy.orm import Session
import yfinance as yf
import math
import os
from concurrent.futures import ThreadPoolExecutor

import models
import schemas
from auth import create_access_token, get_current_user, hash_password, verify_password
from features import router as tools_router
from live import get_quote
from live import router as live_router
from community import router as community_router
from database import Base, SessionLocal, engine, get_db

# Buat semua tabel di PostgreSQL jika belum ada
Base.metadata.create_all(bind=engine)


def upgrade_schema():
    """create_all tidak menambah kolom ke tabel lama, jadi kolom yang kurang ditambahkan di sini."""
    insp = inspect(engine)
    with engine.begin() as conn:
        user_cols = {c["name"] for c in insp.get_columns("users")}
        if "password_hash" in user_cols and "hashed_password" not in user_cols:
            conn.execute(text("ALTER TABLE users RENAME COLUMN password_hash TO hashed_password"))
            user_cols.add("hashed_password")
        for table in Base.metadata.sorted_tables:
            have = user_cols if table.name == "users" else {c["name"] for c in insp.get_columns(table.name)}
            for col in table.columns:
                if col.name in have:
                    continue
                ddl = f"ALTER TABLE {table.name} ADD COLUMN {col.name} {col.type.compile(engine.dialect)}"
                if col.default is not None and col.default.is_scalar:
                    value = col.default.arg
                    ddl += f" DEFAULT '{value}'" if isinstance(value, str) else f" DEFAULT {str(value).upper()}"
                conn.execute(text(ddl))


def seed_brokers():
    with SessionLocal() as db:
        names = [b.name.upper() for b in db.query(models.Broker).all()]
        for name, market in (("Stockbit", "IDX"), ("Pluang", "US")):
            if not any(name.upper() in n for n in names):
                db.add(models.Broker(name=name, market=market))
        db.commit()


upgrade_schema()
seed_brokers()

app = FastAPI(title="Dividend & Portfolio Aggregator API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.exception_handler(RequestValidationError)
def validation_error(request, exc):
    pesan = "; ".join(f"{e['loc'][-1]}: {e['msg']}" for e in exc.errors())
    return JSONResponse(status_code=422, content={"detail": f"Data tidak valid ({pesan})"})


def normalize_ticker(ticker: str, market: str) -> str:
    ticker = ticker.strip().upper()
    if market.upper() == "IDX" and not ticker.endswith(".JK"):
        ticker += ".JK"
    return ticker


def require_broker(db: Session, broker_id: int):
    if not db.get(models.Broker, broker_id):
        raise HTTPException(status_code=400, detail="Broker tidak ditemukan")


def ensure_no_oversell(db: Session, user_id: int):
    """Tolak perubahan yang membuat kepemilikan minus pada tanggal mana pun."""
    db.flush()
    rows = db.query(models.Transaction).filter(models.Transaction.user_id == user_id).all()
    held = {}
    # Pada tanggal yang sama, beli dihitung lebih dulu
    for t in sorted(rows, key=lambda x: (x.tx_date, x.tx_type != "BUY", x.id)):
        key = normalize_ticker(t.ticker, t.market)
        held[key] = held.get(key, 0.0) + (t.shares if t.tx_type == "BUY" else -t.shares)
        if held[key] < -1e-9:
            db.rollback()
            raise HTTPException(status_code=400, detail=f"Jumlah jual {key} melebihi kepemilikan")


def sorted_transactions(db: Session, user_id: int):
    rows = db.query(models.Transaction).filter(models.Transaction.user_id == user_id).all()
    return sorted(rows, key=lambda x: (x.tx_date, x.tx_type != "BUY", x.id))


def daily_stamp_duty(txs) -> dict:
    """Bea meterai Rp10.000 sekali per hari per broker jika total transaksi IDX > Rp10 juta."""
    totals, first = {}, {}
    for t in txs:
        if t.market == "IDX":
            key = (t.tx_date, t.broker_id)
            totals[key] = totals.get(key, 0.0) + t.shares * t.price
            first.setdefault(key, t.id)
    return {first[k]: 10000.0 for k, total in totals.items() if total > 10_000_000}


def transaction_fee(t, stamps: dict, is_plus: bool = False) -> float:
    if t.market == "IDX":
        return calc_idx_fee(t.tx_type, t.shares, t.price) + stamps.get(t.id, 0.0)
    return calc_us_fee(t.tx_type, t.shares, t.price, is_plus)


# --- HELPER HARGA & KURS ---
def fetch_live_price(ticker: str, fallback: float = 0.0) -> float:
    key = "GOAPI_API_KEY" if ticker.upper().endswith(".JK") else "FINNHUB_API_KEY"
    if os.getenv(key):
        try:
            return get_quote(ticker)["price"]
        except HTTPException:
            return fallback
    try:
        t = yf.Ticker(ticker)
        hist = t.history(period="5d")
        closes = hist["Close"].dropna()
        if not closes.empty:
            return float(closes.iloc[-1])
    except Exception:
        pass
    return fallback


def fetch_live_fx(fallback: float = 18419.0) -> float:
    try:
        t = yf.Ticker("USDIDR=X")
        hist = t.history(period="5d")
        closes = hist["Close"].dropna()
        if not closes.empty:
            return float(closes.iloc[-1])
    except Exception:
        pass
    return fallback


# --- FEE CALCULATORS ---
def calc_idx_fee(tx_type: str, shares: float, price: float) -> float:
    rate = 0.0015 if tx_type == "BUY" else 0.0025
    return shares * price * rate


def calc_us_fee(tx_type: str, shares: float, price: float, is_plus: bool = False) -> float:
    gross = shares * price
    if gross <= 0:
        return 0.0
    rate = 0.002 if is_plus else 0.003
    platform_fee = gross * rate
    jfx_fee = min(gross * 0.0005, 0.10)
    ppn = round((platform_fee + jfx_fee) * 0.11 + 0.004999, 2)
    reg = 0.0
    if tx_type == "SELL":
        sec = max(gross * 0.0000206, 0.01)
        taf = min(max(shares * 0.000166, 0.01), 8.30)
        cat = max(shares * 0.0000265, 0.01)
        reg = sec + taf + cat
    return platform_fee + jfx_fee + ppn + reg


def calc_wallet_fee(payment_method: str, gross_amount: float) -> float:
    if payment_method == "VA_BCA_BRI_MDR":
        return 1665.0 if gross_amount > 2_000_000 else 4995.0
    if payment_method == "GOPAY":
        return gross_amount * 0.01665
    return 0.0


# --- ENDPOINT AUTH ---
@app.post("/auth/register")
def register(payload: schemas.UserRegister, db: Session = Depends(get_db)):
    exists = (
        db.query(models.User)
        .filter(
            (models.User.username == payload.username)
            | (models.User.email == payload.email)
        )
        .first()
    )
    if exists:
        raise HTTPException(status_code=400, detail="Username atau email sudah terdaftar")

    user = models.User(
        username=payload.username,
        email=payload.email,
        hashed_password=hash_password(payload.password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token({"sub": str(user.id)})
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user.id, "username": user.username, "email": user.email},
    }


@app.post("/auth/login")
def login(payload: schemas.UserLogin, db: Session = Depends(get_db)):
    user = db.query(models.User).filter(models.User.username == payload.username).first()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Username atau password salah")

    token = create_access_token({"sub": str(user.id)})
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user.id, "username": user.username, "email": user.email},
    }


@app.get("/auth/me")
def get_me(current_user: models.User = Depends(get_current_user)):
    return {"id": current_user.id, "username": current_user.username, "email": current_user.email}


# --- BROKERS & FX ---
@app.get("/brokers")
def list_brokers(db: Session = Depends(get_db)):
    brokers = db.query(models.Broker).all()
    return [{"id": b.id, "name": b.name} for b in brokers]


@app.get("/fx/live")
def get_live_fx():
    return {"pair": "USDIDR", "rate": round(fetch_live_fx(), 2)}


# --- WATCHLIST (POSTGRESQL) ---
@app.get("/watchlist")
def get_watchlist(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    items = (
        db.query(models.WatchlistItem)
        .filter(models.WatchlistItem.user_id == current_user.id)
        .all()
    )
    result = {"IDX": [], "US": []}
    for item in items:
        m = item.market.upper()
        if m in result and item.ticker not in result[m]:
            result[m].append(item.ticker)
    return result


@app.post("/watchlist")
def add_watchlist_item(
    payload: schemas.WatchlistCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    market = payload.market.upper()
    if market not in ("IDX", "US"):
        raise HTTPException(status_code=400, detail="Market harus IDX atau US")
    if not payload.ticker.strip():
        raise HTTPException(status_code=400, detail="Ticker wajib diisi")
    ticker = normalize_ticker(payload.ticker, market)

    existing = (
        db.query(models.WatchlistItem)
        .filter(
            models.WatchlistItem.user_id == current_user.id,
            models.WatchlistItem.market == market,
            models.WatchlistItem.ticker == ticker,
        )
        .first()
    )
    if existing:
        return {"message": "Sudah ada di watchlist", "ticker": ticker}

    new_item = models.WatchlistItem(
        user_id=current_user.id,
        market=market,
        ticker=ticker,
    )
    db.add(new_item)
    db.commit()
    return {"message": "Berhasil ditambahkan", "ticker": ticker, "market": market}


@app.delete("/watchlist/{market}/{ticker}")
def delete_watchlist_item(
    market: str,
    ticker: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    item = (
        db.query(models.WatchlistItem)
        .filter(
            models.WatchlistItem.user_id == current_user.id,
            models.WatchlistItem.market == market.upper(),
            models.WatchlistItem.ticker.in_([ticker.upper(), normalize_ticker(ticker, market)]),
        )
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="Ticker tidak ditemukan di watchlist")

    db.delete(item)
    db.commit()
    return {"message": "Dihapus dari watchlist"}


# --- PORTFOLIO SUMMARY ---
@app.get("/portfolio/summary")
def portfolio_summary(
    is_pluang_plus: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    txs = sorted_transactions(db, current_user.id)
    stamps = daily_stamp_duty(txs)

    positions = {}
    for t in txs:
        key = normalize_ticker(t.ticker, t.market)
        pos = positions.setdefault(key, {
            "ticker": key,
            "market": t.market,
            "currency": "USD" if t.market == "US" else "IDR",
            "shares": 0.0,
            "total_cost": 0.0,
            "last_price": float(t.price),
        })
        pos["last_price"] = float(t.price)

        if t.tx_type == "BUY":
            pos["shares"] += t.shares
            pos["total_cost"] += t.shares * t.price + transaction_fee(t, stamps, is_pluang_plus)
        elif pos["shares"] > 0:
            avg = pos["total_cost"] / pos["shares"]
            pos["shares"] -= t.shares
            pos["total_cost"] = max(pos["shares"] * avg, 0.0)

    holdings = []
    for p in positions.values():
        if p["shares"] <= 0:
            continue
        live_price = fetch_live_price(p["ticker"], fallback=p["last_price"])
        avg_price = p["total_cost"] / p["shares"] if p["shares"] > 0 else 0.0
        market_value = p["shares"] * live_price
        unrealized_pl = market_value - p["total_cost"]
        unrealized_pl_pct = (unrealized_pl / p["total_cost"] * 100) if p["total_cost"] > 0 else 0.0
        holdings.append({
            "ticker": p["ticker"],
            "market": p["market"],
            "currency": p["currency"],
            "shares": round(p["shares"], 4),
            "avg_price": round(avg_price, 2),
            "current_price": round(live_price, 2),
            "total_cost": round(p["total_cost"], 2),
            "market_value": round(market_value, 2),
            "unrealized_pl": round(unrealized_pl, 2),
            "unrealized_pl_pct": round(unrealized_pl_pct, 2),
        })

    return {"holdings": holdings}


# --- TRANSACTIONS CRUD ---
@app.get("/transactions")
def list_transactions(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    rows = (
        db.query(models.Transaction)
        .filter(models.Transaction.user_id == current_user.id)
        .order_by(models.Transaction.tx_date.desc(), models.Transaction.id.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "broker_id": r.broker_id,
            "market": r.market,
            "ticker": r.ticker,
            "tx_type": r.tx_type,
            "shares": float(r.shares),
            "price": float(r.price),
            "tx_date": str(r.tx_date),
        }
        for r in rows
    ]


@app.post("/transactions")
def create_transaction(
    payload: schemas.TransactionCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    require_broker(db, payload.broker_id)
    tx = models.Transaction(
        user_id=current_user.id,
        broker_id=payload.broker_id,
        market=payload.market.upper(),
        ticker=normalize_ticker(payload.ticker, payload.market),
        tx_type=payload.tx_type.upper(),
        shares=payload.shares,
        price=payload.price,
        tx_date=payload.tx_date,
    )
    db.add(tx)
    ensure_no_oversell(db, current_user.id)
    db.commit()
    db.refresh(tx)
    return {"id": tx.id, "message": "Transaksi berhasil disimpan"}


@app.put("/transactions/{tx_id}")
def update_transaction(
    tx_id: int,
    payload: schemas.TransactionUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    tx = (
        db.query(models.Transaction)
        .filter(models.Transaction.id == tx_id, models.Transaction.user_id == current_user.id)
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaksi tidak ditemukan")
    if payload.shares is not None:
        tx.shares = payload.shares
    if payload.price is not None:
        tx.price = payload.price
    ensure_no_oversell(db, current_user.id)
    db.commit()
    return {"message": "Transaksi diperbarui"}


@app.delete("/transactions/{tx_id}")
def delete_transaction(
    tx_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    tx = (
        db.query(models.Transaction)
        .filter(models.Transaction.id == tx_id, models.Transaction.user_id == current_user.id)
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaksi tidak ditemukan")
    db.delete(tx)
    ensure_no_oversell(db, current_user.id)
    db.commit()
    return {"message": "Transaksi dihapus"}


# --- DIVIDENDS ---
@app.get("/dividends")
def list_dividends(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    rows = (
        db.query(models.Dividend)
        .filter(models.Dividend.user_id == current_user.id)
        .order_by(models.Dividend.pay_date.desc(), models.Dividend.id.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "broker_id": r.broker_id,
            "market": r.market,
            "ticker": r.ticker,
            "gross_amount": float(r.gross_amount),
            "tax_amount": float(r.tax_amount),
            "net_amount": float(r.gross_amount) - float(r.tax_amount),
            "pay_date": str(r.pay_date),
        }
        for r in rows
    ]


@app.post("/dividends")
def create_dividend(
    payload: schemas.DividendCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    require_broker(db, payload.broker_id)
    if payload.tax_amount > payload.gross_amount:
        raise HTTPException(status_code=400, detail="Pajak tidak boleh melebihi dividen kotor")
    div = models.Dividend(
        user_id=current_user.id,
        broker_id=payload.broker_id,
        market=payload.market.upper(),
        ticker=normalize_ticker(payload.ticker, payload.market),
        gross_amount=payload.gross_amount,
        tax_amount=payload.tax_amount,
        net_amount=payload.gross_amount - payload.tax_amount,
        pay_date=payload.pay_date,
    )
    db.add(div)
    db.commit()
    db.refresh(div)
    return {"id": div.id, "message": "Dividen berhasil dicatat"}


@app.put("/dividends/{div_id}")
def update_dividend(
    div_id: int,
    payload: schemas.DividendUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    div = (
        db.query(models.Dividend)
        .filter(models.Dividend.id == div_id, models.Dividend.user_id == current_user.id)
        .first()
    )
    if not div:
        raise HTTPException(status_code=404, detail="Dividen tidak ditemukan")
    if payload.gross_amount is not None:
        div.gross_amount = payload.gross_amount
    if payload.tax_amount is not None:
        div.tax_amount = payload.tax_amount
    if div.tax_amount > div.gross_amount:
        db.rollback()
        raise HTTPException(status_code=400, detail="Pajak tidak boleh melebihi dividen kotor")
    div.net_amount = div.gross_amount - div.tax_amount
    db.commit()
    return {"message": "Dividen diperbarui"}


@app.delete("/dividends/{div_id}")
def delete_dividend(
    div_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    div = (
        db.query(models.Dividend)
        .filter(models.Dividend.id == div_id, models.Dividend.user_id == current_user.id)
        .first()
    )
    if not div:
        raise HTTPException(status_code=404, detail="Dividen tidak ditemukan")
    db.delete(div)
    db.commit()
    return {"message": "Dividen dihapus"}


@app.get("/dividends/summary")
def dividends_summary(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    rows = db.query(models.Dividend).filter(models.Dividend.user_id == current_user.id).all()
    total_idr, total_usd = 0.0, 0.0
    breakdown = {}
    for r in rows:
        net = float(r.gross_amount) - float(r.tax_amount)
        if r.market == "IDX":
            total_idr += net
        else:
            total_usd += net
        breakdown[r.ticker] = breakdown.get(r.ticker, 0.0) + net
    return {"total_net_idr": total_idr, "total_net_usd": total_usd, "breakdown_by_ticker": breakdown}


@app.get("/dividends/analytics")
def dividends_analytics(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]
    data = [{"month": m, "idx": 0.0, "usd": 0.0} for m in months]
    rows = db.query(models.Dividend).filter(models.Dividend.user_id == current_user.id).all()
    for r in rows:
        idx = r.pay_date.month - 1
        net = float(r.gross_amount) - float(r.tax_amount)
        if r.market == "IDX":
            data[idx]["idx"] += net
        else:
            data[idx]["usd"] += net
    return {"monthly": data}


# --- WALLET & FX ---
@app.get("/wallet/balances")
def wallet_balances(
    is_pluang_plus: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    wtxs = db.query(models.WalletTransaction).filter(models.WalletTransaction.user_id == current_user.id).all()
    stockbit_idr, pluang_idr, pluang_usd = 0.0, 0.0, 0.0
    for w in wtxs:
        net = float(w.net_amount)
        sign = 1 if w.tx_type == "DEPOSIT" else -1
        if w.currency == "USD":
            pluang_usd += sign * net
        elif w.platform == "PLUANG":
            pluang_idr += sign * net
        else:
            stockbit_idr += sign * net

    # Hitung arus kas dari transaksi saham
    txs = sorted_transactions(db, current_user.id)
    stamps = daily_stamp_duty(txs)
    stamp_total = sum(stamps.values())
    for t in txs:
        gross = t.shares * t.price
        fee = transaction_fee(t, stamps, is_pluang_plus)
        cash = -(gross + fee) if t.tx_type == "BUY" else gross - fee
        if t.market == "IDX":
            stockbit_idr += cash
        else:
            pluang_usd += cash

    return {
        "stockbit_idr_balance": round(stockbit_idr, 2),
        "pluang_idr_balance": round(pluang_idr, 2),
        "pluang_usd_balance": round(pluang_usd, 2),
        "avg_fx_rate": 0.0,
        "idx_stamp_duty_total": stamp_total,
    }


@app.get("/wallet/transactions")
def list_wallet_transactions(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    rows = (
        db.query(models.WalletTransaction)
        .filter(models.WalletTransaction.user_id == current_user.id)
        .order_by(models.WalletTransaction.tx_date.desc(), models.WalletTransaction.id.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "platform": r.platform,
            "currency": r.currency,
            "tx_type": r.tx_type,
            "gross_amount": float(r.gross_amount),
            "fee_amount": float(r.fee_amount),
            "net_amount": float(r.net_amount),
            "tx_date": str(r.tx_date),
        }
        for r in rows
    ]


@app.post("/wallet/transactions")
def create_wallet_transaction(
    payload: schemas.WalletTxCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    require_broker(db, payload.broker_id)
    fee = 0.0
    if payload.tx_type == "DEPOSIT":
        if payload.payment_method == "MANUAL":
            fee = payload.fee_amount
        else:
            fee = calc_wallet_fee(payload.payment_method, payload.gross_amount)
    if fee >= payload.gross_amount:
        raise HTTPException(status_code=400, detail="Nominal harus lebih besar dari biaya")
    net = payload.gross_amount - fee
    w = models.WalletTransaction(
        user_id=current_user.id,
        broker_id=payload.broker_id,
        platform=payload.platform.upper(),
        payment_method=payload.payment_method,
        currency="USD" if payload.payment_method == "USD_DIRECT" else payload.currency.upper(),
        tx_type=payload.tx_type.upper(),
        gross_amount=payload.gross_amount,
        fee_amount=fee,
        net_amount=net,
        note=payload.note,
        tx_date=payload.tx_date,
    )
    db.add(w)
    db.commit()
    db.refresh(w)
    return {"id": w.id, "fee_amount": fee, "net_amount": net}


@app.delete("/wallet/transactions/{w_id}")
def delete_wallet_transaction(
    w_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    w = (
        db.query(models.WalletTransaction)
        .filter(models.WalletTransaction.id == w_id, models.WalletTransaction.user_id == current_user.id)
        .first()
    )
    if not w:
        raise HTTPException(status_code=404, detail="Data wallet tidak ditemukan")
    db.delete(w)
    db.commit()
    return {"message": "Wallet transaction dihapus"}


@app.post("/wallet/convert")
def convert_fx(
    payload: schemas.FXConvertCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    require_broker(db, payload.broker_id)
    spread = 0.002775
    if payload.direction == "IDR_TO_USD":
        received = (payload.amount / payload.mid_market_rate) * (1 - spread)
        out_tx = models.WalletTransaction(
            user_id=current_user.id,
            broker_id=payload.broker_id,
            platform="PLUANG",
            payment_method="FX_CONVERT",
            currency="IDR",
            tx_type="WITHDRAW",
            gross_amount=payload.amount,
            fee_amount=payload.amount * spread,
            net_amount=payload.amount,
            tx_date=payload.conv_date,
        )
        in_tx = models.WalletTransaction(
            user_id=current_user.id,
            broker_id=payload.broker_id,
            platform="PLUANG",
            payment_method="FX_CONVERT",
            currency="USD",
            tx_type="DEPOSIT",
            gross_amount=received,
            fee_amount=0.0,
            net_amount=received,
            tx_date=payload.conv_date,
        )
    else:
        received = payload.amount * payload.mid_market_rate * (1 - spread)
        out_tx = models.WalletTransaction(
            user_id=current_user.id,
            broker_id=payload.broker_id,
            platform="PLUANG",
            payment_method="FX_CONVERT",
            currency="USD",
            tx_type="WITHDRAW",
            gross_amount=payload.amount,
            fee_amount=0.0,
            net_amount=payload.amount,
            tx_date=payload.conv_date,
        )
        in_tx = models.WalletTransaction(
            user_id=current_user.id,
            broker_id=payload.broker_id,
            platform="PLUANG",
            payment_method="FX_CONVERT",
            currency="IDR",
            tx_type="DEPOSIT",
            gross_amount=received,
            fee_amount=0.0,
            net_amount=received,
            tx_date=payload.conv_date,
        )
    db.add_all([out_tx, in_tx])
    db.commit()
    return {"message": "Konversi berhasil", "received": round(received, 2)}


# --- GROUPS ---
@app.get("/groups")
def list_groups(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    rows = db.query(models.PortfolioGroup).filter(models.PortfolioGroup.user_id == current_user.id).all()
    return [{"id": r.id, "name": r.name, "target_pct": float(r.target_pct)} for r in rows]


@app.post("/groups")
def create_group(
    payload: schemas.GroupCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    g = models.PortfolioGroup(user_id=current_user.id, name=payload.name, target_pct=payload.target_pct)
    db.add(g)
    db.commit()
    db.refresh(g)
    return {"id": g.id, "name": g.name, "target_pct": float(g.target_pct)}


@app.delete("/groups/{group_id}")
def delete_group(
    group_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    g = (
        db.query(models.PortfolioGroup)
        .filter(models.PortfolioGroup.id == group_id, models.PortfolioGroup.user_id == current_user.id)
        .first()
    )
    if not g:
        raise HTTPException(status_code=404, detail="Grup tidak ditemukan")
    db.query(models.TickerGroupAssignment).filter(models.TickerGroupAssignment.group_id == g.id).delete()
    db.delete(g)
    db.commit()
    return {"message": "Grup dihapus"}


@app.get("/groups/assignments")
def get_assignments(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    rows = db.query(models.TickerGroupAssignment).filter(models.TickerGroupAssignment.user_id == current_user.id).all()
    return {r.ticker: r.group_id for r in rows}


@app.post("/groups/assign")
def assign_group(
    payload: schemas.GroupAssign,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    if payload.group_id is not None:
        group = db.get(models.PortfolioGroup, payload.group_id)
        if not group or group.user_id != current_user.id:
            raise HTTPException(status_code=404, detail="Grup tidak ditemukan")
    row = (
        db.query(models.TickerGroupAssignment)
        .filter(models.TickerGroupAssignment.user_id == current_user.id, models.TickerGroupAssignment.ticker == payload.ticker.upper())
        .first()
    )
    if payload.group_id is None:
        if row:
            db.delete(row)
    elif row:
        row.group_id = payload.group_id
    else:
        db.add(models.TickerGroupAssignment(user_id=current_user.id, ticker=payload.ticker.upper(), group_id=payload.group_id))
    db.commit()
    return {"message": "Berhasil diperbarui"}


# --- STOCK DETAIL (CHART & CORP ACTIONS) ---
@app.get("/stocks/{ticker}/detail")
def stock_detail(ticker: str, period: str = Query("6mo")):
    t = yf.Ticker(ticker)
    try:
        # baris tanpa harga (NaN, sering di saham IDX) membuat respons JSON gagal
        hist = t.history(period=period, timeout=10).dropna(subset=["Close"])
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Gagal mengambil data Yahoo Finance: {e}")
    chart = [
        {
            "date": idx.strftime("%Y-%m-%d"),
            "close": round(float(row["Close"]), 2),
            "volume": int(row["Volume"]) if math.isfinite(row.get("Volume", float("nan"))) else 0,
        }
        for idx, row in hist.iterrows()
    ]
    if not chart:
        raise HTTPException(status_code=404, detail="Ticker tidak ditemukan")
    info = {}
    try:
        info = t.info or {}
    except Exception:
        pass

    actions = []
    try:
        div_s = t.dividends
        if div_s is not None and len(div_s) > 0:
            for d_idx, val in div_s.tail(10).items():
                actions.append({"date": d_idx.strftime("%Y-%m-%d"), "type": "DIVIDEND", "value": float(val)})
    except Exception:
        pass

    actions.sort(key=lambda x: x["date"], reverse=True)
    return {
        "ticker": ticker.upper(),
        "name": info.get("shortName") or ticker.upper(),
        "sector": info.get("sector") or "-",
        "currency": "IDR" if ticker.upper().endswith(".JK") else "USD",
        "dividend_yield_pct": finite(info.get("trailingAnnualDividendYield"), 100) or 0,
        "trailing_pe": finite(info.get("trailingPE")),
        "price_to_book": finite(info.get("priceToBook")),
        "roe_pct": finite(info.get("returnOnEquity"), 100),
        "chart": chart,
        "corporate_actions": actions,
    }

@app.get("/analytics/tax-report")
def get_tax_report(
    year: int = 2026,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    txs = sorted_transactions(db, current_user.id)
    divs = (
        db.query(models.Dividend)
        .filter(models.Dividend.user_id == current_user.id)
        .all()
    )

    stamps = daily_stamp_duty(sorted_transactions(db, current_user.id))
    positions = {}  # ticker -> {"shares": float, "avg_cost": float}
    realized_idx = 0.0
    realized_us = 0.0
    idx_sell_gross = 0.0
    idx_pph_final = 0.0
    us_div_gross = 0.0
    us_div_tax = 0.0
    idx_div_gross = 0.0
    idx_div_tax = 0.0

    for tx in txs:
        t = normalize_ticker(tx.ticker, tx.market)
        if t not in positions:
            positions[t] = {"shares": 0.0, "avg_cost": 0.0}
        pos = positions[t]
        tx_year = tx.tx_date.year if hasattr(tx.tx_date, "year") else int(str(tx.tx_date)[:4])

        if tx.tx_type.upper() == "BUY":
            total_cost = pos["shares"] * pos["avg_cost"] + float(tx.shares) * float(tx.price) + transaction_fee(tx, stamps)
            pos["shares"] += float(tx.shares)
            pos["avg_cost"] = total_cost / pos["shares"] if pos["shares"] > 0 else 0.0
        elif tx.tx_type.upper() == "SELL":
            qty = min(float(tx.shares), pos["shares"]) if pos["shares"] > 0 else float(tx.shares)
            pnl = qty * (float(tx.price) - pos["avg_cost"]) - transaction_fee(tx, stamps)
            pos["shares"] = max(0.0, pos["shares"] - qty)

            if tx_year == year:
                if tx.market.upper() == "IDX":
                    realized_idx += pnl
                    gross_sell = float(tx.shares) * float(tx.price)
                    idx_sell_gross += gross_sell
                    idx_pph_final += gross_sell * 0.001  # 0.1% PPh Final jual saham IDX
                else:
                    realized_us += pnl

    for d in divs:
        d_year = d.pay_date.year if hasattr(d.pay_date, "year") else int(str(d.pay_date)[:4])
        if d_year != year:
            continue
        if d.market.upper() == "IDX":
            idx_div_gross += float(d.gross_amount)
            idx_div_tax += float(d.tax_amount)
        else:
            us_div_gross += float(d.gross_amount)
            us_div_tax += float(d.tax_amount) if float(d.tax_amount) > 0 else float(d.gross_amount) * 0.15

    return {
        "year": year,
        "idx": {
            "realized_pl_idr": round(realized_idx, 2),
            "gross_sell_idr": round(idx_sell_gross, 2),
            "pph_final_0_1_pct_idr": round(idx_pph_final, 2),
            "dividend_gross_idr": round(idx_div_gross, 2),
            "dividend_tax_idr": round(idx_div_tax, 2),
        },
        "us": {
            "realized_pl_usd": round(realized_us, 2),
            "dividend_gross_usd": round(us_div_gross, 2),
            "dividend_tax_w8ben_usd": round(us_div_tax, 2),
        },
    }


def finite(value, factor: float = 1):
    if isinstance(value, (int, float)) and math.isfinite(value):
        return round(value * factor, 2)
    return None


# --- SPARKLINE (harga asli 1 bulan) ---
def fetch_closes(ticker: str) -> list:
    try:
        hist = yf.Ticker(ticker).history(period="1mo", timeout=10)
        return [round(float(v), 2) for v in hist["Close"].dropna()]
    except Exception:
        return []


@app.get("/market/sparklines")
def sparklines(tickers: str, current_user: models.User = Depends(get_current_user)):
    names = [t for t in dict.fromkeys(tickers.upper().split(",")) if t][:40]
    with ThreadPoolExecutor(max_workers=8) as pool:
        return dict(zip(names, pool.map(fetch_closes, names)))


# --- KALENDER & PROYEKSI DIVIDEN ---
def fetch_dividend_info(ticker: str) -> dict:
    result = {"annual_dps": 0.0, "events": [], "ok": False}
    try:
        t = yf.Ticker(ticker)
        divs = t.dividends
        since = date.today() - timedelta(days=365)
        for day, value in divs.tail(8).items():
            result["events"].append({"date": day.date().isoformat(), "value": float(value)})
        result["annual_dps"] = float(sum(v for d, v in divs.items() if d.date() > since))
        result["ok"] = True
        upcoming = (t.calendar or {}).get("Ex-Dividend Date")
        if upcoming and upcoming >= date.today():
            if not any(e["date"] == upcoming.isoformat() for e in result["events"]):
                result["events"].append({"date": upcoming.isoformat(), "value": None})
    except Exception:
        pass
    return result


@app.get("/income/overview")
def income_overview(
    market: str = "IDX",
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    holdings = portfolio_summary(False, db, current_user)["holdings"]
    holdings = [h for h in holdings if h["market"] == market.upper()]
    with ThreadPoolExecutor(max_workers=6) as pool:
        infos = list(pool.map(fetch_dividend_info, [h["ticker"] for h in holdings]))
    rows, events = [], []
    for h, info in zip(holdings, infos):
        dps = info["annual_dps"]
        rows.append({
            "ticker": h["ticker"],
            "ok": info["ok"],
            "annual_dps": round(dps, 4),
            "yield_on_cost": round(dps / h["avg_price"] * 100, 2) if h["avg_price"] else 0,
            "current_yield": round(dps / h["current_price"] * 100, 2) if h["current_price"] else 0,
            "projected": round(dps * h["shares"], 2),
        })
        events += [{"ticker": h["ticker"], **e} for e in info["events"]]
    events.sort(key=lambda e: e["date"], reverse=True)
    return {"rows": rows, "events": events[:20], "projected_total": round(sum(r["projected"] for r in rows), 2)}


app.include_router(tools_router)
app.include_router(live_router)
app.include_router(community_router)
