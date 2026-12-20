from datetime import date, datetime, timedelta
from typing import Optional
import os

from fastapi import Depends, FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy import func
from sqlalchemy.orm import Session
import yfinance as yf

import models
import schemas
from database import Base, engine, get_db

# Buat semua tabel di PostgreSQL jika belum ada
Base.metadata.create_all(bind=engine)

app = FastAPI(title="Dividend & Portfolio Aggregator API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- AUTH CONFIG ---
SECRET_KEY = os.getenv("SECRET_KEY", "super-secret-dividend-tracker-key-2026")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_DAYS = 7

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


def create_access_token(data: dict) -> str:
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(days=ACCESS_TOKEN_EXPIRE_DAYS)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> models.User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Token tidak valid atau sudah kedaluwarsa",
    )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("sub")
        if user_id is None:
            raise credentials_exception
    except JWTError:
        raise credentials_exception

    user = db.query(models.User).filter(models.User.id == int(user_id)).first()
    if not user:
        raise credentials_exception
    return user


# --- HELPER HARGA & KURS ---
def fetch_live_price(ticker: str, fallback: float = 0.0) -> float:
    try:
        t = yf.Ticker(ticker)
        hist = t.history(period="5d")
        if not hist.empty:
            return float(hist["Close"].iloc[-1])
    except Exception:
        pass
    return fallback


def fetch_live_fx(fallback: float = 18419.0) -> float:
    try:
        t = yf.Ticker("USDIDR=X")
        hist = t.history(period="5d")
        if not hist.empty:
            return float(hist["Close"].iloc[-1])
    except Exception:
        pass
    return fallback


# --- FEE CALCULATORS ---
def calc_idx_fee(tx_type: str, shares: float, price: float) -> tuple[float, float]:
    gross = shares * price
    rate = 0.0015 if tx_type == "BUY" else 0.0025
    fee = gross * rate
    stamp_duty = 10000.0 if gross > 10_000_000 else 0.0
    return fee, stamp_duty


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
        password_hash=hash_password(payload.password),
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
    ticker = payload.ticker.strip().upper()
    if market not in ("IDX", "US"):
        raise HTTPException(status_code=400, detail="Market harus IDX atau US")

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
            models.WatchlistItem.ticker == ticker.upper(),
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
    txs = (
        db.query(models.Transaction)
        .filter(models.Transaction.user_id == current_user.id)
        .order_by(models.Transaction.tx_date.asc(), models.Transaction.id.asc())
        .all()
    )

    positions = {}
    for t in txs:
        key = t.ticker
        if key not in positions:
            positions[key] = {
                "ticker": t.ticker,
                "market": t.market,
                "currency": "USD" if t.market == "US" else "IDR",
                "shares": 0.0,
                "total_cost": 0.0,
                "last_price": float(t.price),
            }
        pos = positions[key]
        pos["last_price"] = float(t.price)

        if t.market == "IDX":
            fee, stamp = calc_idx_fee(t.tx_type, float(t.shares), float(t.price))
            tx_fee = fee + stamp
        else:
            tx_fee = calc_us_fee(t.tx_type, float(t.shares), float(t.price), is_pluang_plus)

        if t.tx_type == "BUY":
            pos["shares"] += float(t.shares)
            pos["total_cost"] += float(t.shares) * float(t.price) + tx_fee
        else:
            if pos["shares"] > 0:
                avg = pos["total_cost"] / pos["shares"]
                pos["shares"] -= float(t.shares)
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
    tx = models.Transaction(
        user_id=current_user.id,
        broker_id=payload.broker_id,
        market=payload.market.upper(),
        ticker=payload.ticker.upper(),
        tx_type=payload.tx_type.upper(),
        shares=payload.shares,
        price=payload.price,
        tx_date=payload.tx_date,
    )
    db.add(tx)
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
    div = models.Dividend(
        user_id=current_user.id,
        broker_id=payload.broker_id,
        market=payload.market.upper(),
        ticker=payload.ticker.upper(),
        gross_amount=payload.gross_amount,
        tax_amount=payload.tax_amount,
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
        if w.platform == "STOCKBIT":
            stockbit_idr += sign * net
        elif w.currency == "USD":
            pluang_usd += sign * net
        else:
            pluang_idr += sign * net

    # Hitung arus kas dari transaksi saham
    txs = db.query(models.Transaction).filter(models.Transaction.user_id == current_user.id).all()
    stamp_total = 0.0
    for t in txs:
        gross = float(t.shares) * float(t.price)
        if t.market == "IDX":
            fee, stamp = calc_idx_fee(t.tx_type, float(t.shares), float(t.price))
            stamp_total += stamp
            if t.tx_type == "BUY":
                stockbit_idr -= (gross + fee + stamp)
            else:
                stockbit_idr += (gross - fee - stamp)
        else:
            fee = calc_us_fee(t.tx_type, float(t.shares), float(t.price), is_pluang_plus)
            if t.tx_type == "BUY":
                pluang_usd -= (gross + fee)
            else:
                pluang_usd += (gross - fee)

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
    fee = calc_wallet_fee(payload.payment_method, payload.gross_amount)
    net = max(payload.gross_amount - fee, 0.0) if payload.tx_type == "DEPOSIT" else payload.gross_amount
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
    db.delete(g)
    db.commit()
    return {"message": "Grup dihapus"}


@app.get("/groups/assignments")
def get_assignments(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    rows = db.query(models.GroupAssignment).filter(models.GroupAssignment.user_id == current_user.id).all()
    return {r.ticker: r.group_id for r in rows}


@app.post("/groups/assign")
def assign_group(
    payload: schemas.GroupAssign,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    row = (
        db.query(models.GroupAssignment)
        .filter(models.GroupAssignment.user_id == current_user.id, models.GroupAssignment.ticker == payload.ticker.upper())
        .first()
    )
    if row:
        row.group_id = payload.group_id
    else:
        db.add(models.GroupAssignment(user_id=current_user.id, ticker=payload.ticker.upper(), group_id=payload.group_id))
    db.commit()
    return {"message": "Berhasil diperbarui"}


# --- STOCK DETAIL (CHART & CORP ACTIONS) ---
@app.get("/stocks/{ticker}/detail")
def stock_detail(ticker: str, period: str = Query("6mo")):
    t = yf.Ticker(ticker)
    hist = t.history(period=period)
    chart = [
        {"date": idx.strftime("%Y-%m-%d"), "close": round(float(row["Close"]), 2)}
        for idx, row in hist.iterrows()
    ]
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
        "dividend_yield_pct": round((info.get("dividendYield") or 0) * 100, 2),
        "trailing_pe": round(info["trailingPE"], 2) if info.get("trailingPE") else None,
        "chart": chart,
        "corporate_actions": actions,
    }