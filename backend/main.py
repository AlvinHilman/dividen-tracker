from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from typing import List
import yfinance as yf

from database import engine, Base, get_db
import models
import schemas
import auth
from fees import (
    calculate_stockbit_idx_fee,
    calculate_pluang_us_fee,
    calculate_pluang_fx_idr_to_usd,
    calculate_pluang_fx_usd_to_idr,
    calculate_pluang_topup_fee,
)

# Otomatis membuat semua tabel di PostgreSQL jika belum ada
Base.metadata.create_all(bind=engine)

app = FastAPI(title="Dividend & Portfolio Aggregator API")

# Aktifkan CORS agar frontend React (Vite) bisa memanggil API ini
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def read_root():
    return {"status": "ok", "message": "API dan Database PostgreSQL siap digunakan!"}


# ================= AUTH (MULTI-USER JWT) =================
@app.post("/auth/register", response_model=schemas.TokenResponse)
def register_user(user: schemas.UserRegister, db: Session = Depends(get_db)):
    if db.query(models.User).filter(
        (models.User.username == user.username) | (models.User.email == user.email)
    ).first():
        raise HTTPException(status_code=400, detail="Username atau email sudah terdaftar")

    db_user = models.User(
        username=user.username,
        email=user.email,
        hashed_password=auth.hash_password(user.password),
    )
    db.add(db_user)
    db.commit()
    db.refresh(db_user)

    token = auth.create_access_token({"sub": str(db_user.id)})
    return {"access_token": token, "token_type": "bearer", "user": db_user}


@app.post("/auth/login", response_model=schemas.TokenResponse)
def login_user(cred: schemas.UserLogin, db: Session = Depends(get_db)):
    user = db.query(models.User).filter(models.User.username == cred.username).first()
    if not user or not auth.verify_password(cred.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Username atau password salah")

    token = auth.create_access_token({"sub": str(user.id)})
    return {"access_token": token, "token_type": "bearer", "user": user}


@app.get("/auth/me", response_model=schemas.UserResponse)
def get_me(current_user: models.User = Depends(auth.get_current_user)):
    return current_user


# ================= MARKET DATA (PUBLIK) =================
@app.get("/quote/{ticker}")
def get_stock_quote(ticker: str):
    try:
        stock = yf.Ticker(ticker.upper())
        info = stock.fast_info
        price = info.last_price
        currency = info.currency

        if price is None:
            raise HTTPException(status_code=404, detail="Ticker tidak ditemukan")

        return {
            "ticker": ticker.upper(),
            "price": round(float(price), 2),
            "currency": currency,
        }
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Gagal mengambil data: {str(e)}")


@app.get("/fx/live")
def get_live_usd_idr():
    try:
        ticker = yf.Ticker("USDIDR=X")
        rate = ticker.fast_info.last_price
        if not rate:
            return {"pair": "USD/IDR", "rate": 18419.0, "source": "fallback"}
        return {"pair": "USD/IDR", "rate": round(float(rate), 2), "source": "yfinance"}
    except Exception:
        return {"pair": "USD/IDR", "rate": 18419.0, "source": "fallback"}


@app.get("/stocks/{ticker}/detail")
def get_stock_detail(ticker: str, period: str = "6mo"):
    """
    period: 1mo, 3mo, 6mo, 1y, 5y, max
    Mengembalikan data grafik harga (OHLC/Close) + Corporate Actions (Dividen & Stock Split).
    """
    symbol = ticker.upper()
    try:
        stock = yf.Ticker(symbol)
        hist = stock.history(period=period)

        chart = []
        if hist is not None and not hist.empty:
            for idx, row in hist.iterrows():
                chart.append({
                    "date": idx.strftime("%Y-%m-%d"),
                    "close": round(float(row["Close"]), 2),
                    "open": round(float(row["Open"]), 2),
                    "high": round(float(row["High"]), 2),
                    "low": round(float(row["Low"]), 2),
                    "volume": int(row["Volume"]),
                })

        actions = []
        corp = stock.actions
        if corp is not None and not corp.empty:
            recent_corp = corp.tail(15)
            for idx, row in recent_corp.iterrows():
                div_val = float(row.get("Dividends", 0.0))
                split_val = float(row.get("Stock Splits", 0.0))
                if div_val > 0:
                    actions.append({
                        "date": idx.strftime("%Y-%m-%d"),
                        "type": "DIVIDEND",
                        "value": round(div_val, 4),
                    })
                if split_val > 0:
                    actions.append({
                        "date": idx.strftime("%Y-%m-%d"),
                        "type": "STOCK_SPLIT",
                        "value": split_val,
                    })
        actions.reverse()

        info = stock.info or {}
        return {
            "ticker": symbol,
            "name": info.get("longName") or info.get("shortName") or symbol,
            "sector": info.get("sector") or "-",
            "currency": info.get("currency") or ("IDR" if symbol.endswith(".JK") else "USD"),
            "dividend_yield_pct": round((info.get("dividendYield") or 0) * 100, 2),
            "trailing_pe": round(info.get("trailingPE"), 2) if info.get("trailingPE") else None,
            "chart": chart,
            "corporate_actions": actions,
        }
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Gagal memuat detail saham {symbol}: {str(e)}")


# ================= BROKER =================
@app.post("/brokers", response_model=schemas.BrokerResponse)
def create_broker(broker: schemas.BrokerCreate, db: Session = Depends(get_db)):
    existing = db.query(models.Broker).filter(models.Broker.name == broker.name).first()
    if existing:
        raise HTTPException(status_code=400, detail="Broker sudah terdaftar")
    db_broker = models.Broker(**broker.model_dump())
    db.add(db_broker)
    db.commit()
    db.refresh(db_broker)
    return db_broker


@app.get("/brokers", response_model=List[schemas.BrokerResponse])
def list_brokers(db: Session = Depends(get_db)):
    return db.query(models.Broker).all()


# ================= TRANSAKSI SAHAM (PER USER) =================
@app.post("/transactions", response_model=schemas.TransactionResponse)
def create_transaction(
    tx: schemas.TransactionCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    broker = db.query(models.Broker).filter(models.Broker.id == tx.broker_id).first()
    if not broker:
        raise HTTPException(status_code=404, detail="Broker tidak ditemukan")

    data = tx.model_dump()
    data["ticker"] = data["ticker"].upper()
    data["market"] = data["market"].upper()
    data["tx_type"] = data["tx_type"].upper()
    data["user_id"] = current_user.id

    db_tx = models.Transaction(**data)
    db.add(db_tx)
    db.commit()
    db.refresh(db_tx)
    return db_tx


@app.get("/transactions", response_model=List[schemas.TransactionResponse])
def list_transactions(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    return (
        db.query(models.Transaction)
        .filter(models.Transaction.user_id == current_user.id)
        .order_by(models.Transaction.tx_date.desc())
        .all()
    )


@app.put("/transactions/{tx_id}", response_model=schemas.TransactionResponse)
def update_transaction(
    tx_id: int,
    payload: schemas.TransactionUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    tx = db.query(models.Transaction).filter(
        models.Transaction.id == tx_id,
        models.Transaction.user_id == current_user.id,
    ).first()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaksi tidak ditemukan")

    for k, v in payload.model_dump(exclude_unset=True).items():
        if isinstance(v, str) and k in ("ticker", "market", "tx_type"):
            v = v.upper()
        setattr(tx, k, v)
    db.commit()
    db.refresh(tx)
    return tx


@app.delete("/transactions/{tx_id}")
def delete_transaction(
    tx_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    tx = db.query(models.Transaction).filter(
        models.Transaction.id == tx_id,
        models.Transaction.user_id == current_user.id,
    ).first()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaksi tidak ditemukan")
    db.delete(tx)
    db.commit()
    return {"message": "Transaksi berhasil dihapus", "id": tx_id}


# ================= RINGKASAN PORTOFOLIO (PER USER) =================
@app.get("/portfolio/summary")
def get_portfolio_summary(
    is_pluang_plus: bool = False,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    transactions = (
        db.query(models.Transaction)
        .filter(models.Transaction.user_id == current_user.id)
        .order_by(models.Transaction.tx_date.asc())
        .all()
    )
    holdings = {}

    for tx in transactions:
        key = tx.ticker
        if key not in holdings:
            holdings[key] = {
                "ticker": tx.ticker,
                "market": tx.market,
                "shares": 0.0,
                "total_cost": 0.0,
            }

        gross = tx.shares * tx.price
        if tx.market == "IDX":
            fee = calculate_stockbit_idx_fee(gross, tx.tx_type, "STOCK")
        else:
            fee = calculate_pluang_us_fee(gross, tx.shares, tx.tx_type, is_pluang_plus)

        if tx.tx_type == "BUY":
            holdings[key]["shares"] += tx.shares
            holdings[key]["total_cost"] += (gross + fee)
        elif tx.tx_type == "SELL":
            if holdings[key]["shares"] > 0:
                avg_cost = holdings[key]["total_cost"] / holdings[key]["shares"]
                holdings[key]["shares"] -= tx.shares
                holdings[key]["total_cost"] -= (avg_cost * tx.shares)

    result = []
    for ticker, item in holdings.items():
        if item["shares"] <= 0:
            continue

        avg_price = item["total_cost"] / item["shares"]
        current_price = avg_price
        currency = "IDR" if item["market"] == "IDX" else "USD"

        try:
            stock = yf.Ticker(ticker)
            live = stock.fast_info.last_price
            if live:
                current_price = float(live)
            if stock.fast_info.currency:
                currency = stock.fast_info.currency
        except Exception:
            pass

        market_value = item["shares"] * current_price
        unrealized_pl = market_value - item["total_cost"]
        pl_pct = (unrealized_pl / item["total_cost"] * 100) if item["total_cost"] > 0 else 0

        result.append({
            "ticker": ticker,
            "market": item["market"],
            "currency": currency,
            "shares": round(item["shares"], 4),
            "avg_price": round(avg_price, 2),
            "current_price": round(current_price, 2),
            "total_cost": round(item["total_cost"], 2),
            "market_value": round(market_value, 2),
            "unrealized_pl": round(unrealized_pl, 2),
            "unrealized_pl_pct": round(pl_pct, 2),
        })

    return {"holdings": result}


# ================= PORTFOLIO GROUP & TARGET REBALANCE =================
@app.get("/groups", response_model=List[schemas.GroupResponse])
def list_groups(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    return (
        db.query(models.PortfolioGroup)
        .filter(models.PortfolioGroup.user_id == current_user.id)
        .all()
    )


@app.post("/groups", response_model=schemas.GroupResponse)
def create_group(
    grp: schemas.GroupCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    db_grp = models.PortfolioGroup(
        user_id=current_user.id,
        name=grp.name.strip(),
        target_pct=grp.target_pct,
    )
    db.add(db_grp)
    db.commit()
    db.refresh(db_grp)
    return db_grp


@app.put("/groups/{group_id}", response_model=schemas.GroupResponse)
def update_group(
    group_id: int,
    payload: schemas.GroupUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    grp = db.query(models.PortfolioGroup).filter(
        models.PortfolioGroup.id == group_id,
        models.PortfolioGroup.user_id == current_user.id,
    ).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Grup tidak ditemukan")

    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(grp, k, v)
    db.commit()
    db.refresh(grp)
    return grp


@app.delete("/groups/{group_id}")
def delete_group(
    group_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    grp = db.query(models.PortfolioGroup).filter(
        models.PortfolioGroup.id == group_id,
        models.PortfolioGroup.user_id == current_user.id,
    ).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Grup tidak ditemukan")

    db.query(models.TickerGroupAssignment).filter(
        models.TickerGroupAssignment.group_id == group_id,
        models.TickerGroupAssignment.user_id == current_user.id,
    ).delete()
    db.delete(grp)
    db.commit()
    return {"message": "Grup berhasil dihapus"}


@app.post("/groups/assign")
def assign_ticker_group(
    payload: schemas.TickerGroupAssign,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    ticker = payload.ticker.upper()
    existing = db.query(models.TickerGroupAssignment).filter(
        models.TickerGroupAssignment.user_id == current_user.id,
        models.TickerGroupAssignment.ticker == ticker,
    ).first()

    if payload.group_id is None:
        if existing:
            db.delete(existing)
            db.commit()
        return {"ticker": ticker, "group_id": None}

    if existing:
        existing.group_id = payload.group_id
    else:
        db.add(models.TickerGroupAssignment(
            user_id=current_user.id,
            ticker=ticker,
            group_id=payload.group_id,
        ))
    db.commit()
    return {"ticker": ticker, "group_id": payload.group_id}


@app.get("/groups/assignments")
def list_assignments(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    rows = db.query(models.TickerGroupAssignment).filter(
        models.TickerGroupAssignment.user_id == current_user.id
    ).all()
    return {r.ticker: r.group_id for r in rows}


# ================= DIVIDEN TRACKER & ANALITIK (PER USER) =================
@app.post("/dividends", response_model=schemas.DividendResponse)
def create_dividend(
    div: schemas.DividendCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    broker = db.query(models.Broker).filter(models.Broker.id == div.broker_id).first()
    if not broker:
        raise HTTPException(status_code=404, detail="Broker tidak ditemukan")

    data = div.model_dump()
    data["ticker"] = data["ticker"].upper()
    data["market"] = data["market"].upper()
    data["net_amount"] = round(data["gross_amount"] - data["tax_amount"], 2)
    data["user_id"] = current_user.id

    db_div = models.Dividend(**data)
    db.add(db_div)
    db.commit()
    db.refresh(db_div)
    return db_div


@app.get("/dividends", response_model=List[schemas.DividendResponse])
def list_dividends(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    return (
        db.query(models.Dividend)
        .filter(models.Dividend.user_id == current_user.id)
        .order_by(models.Dividend.pay_date.desc())
        .all()
    )


@app.put("/dividends/{div_id}", response_model=schemas.DividendResponse)
def update_dividend(
    div_id: int,
    payload: schemas.DividendUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    div = db.query(models.Dividend).filter(
        models.Dividend.id == div_id,
        models.Dividend.user_id == current_user.id,
    ).first()
    if not div:
        raise HTTPException(status_code=404, detail="Dividen tidak ditemukan")

    for k, v in payload.model_dump(exclude_unset=True).items():
        if isinstance(v, str) and k in ("ticker", "market"):
            v = v.upper()
        setattr(div, k, v)
    div.net_amount = round(div.gross_amount - div.tax_amount, 2)
    db.commit()
    db.refresh(div)
    return div


@app.delete("/dividends/{div_id}")
def delete_dividend(
    div_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    div = db.query(models.Dividend).filter(
        models.Dividend.id == div_id,
        models.Dividend.user_id == current_user.id,
    ).first()
    if not div:
        raise HTTPException(status_code=404, detail="Data dividen tidak ditemukan")
    db.delete(div)
    db.commit()
    return {"message": "Dividen berhasil dihapus", "id": div_id}


@app.get("/dividends/summary")
def get_dividend_summary(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    dividends = (
        db.query(models.Dividend)
        .filter(models.Dividend.user_id == current_user.id)
        .all()
    )
    total_idr = 0.0
    total_usd = 0.0
    by_ticker = {}

    for d in dividends:
        if d.market == "IDX":
            total_idr += d.net_amount
        else:
            total_usd += d.net_amount

        by_ticker[d.ticker] = round(by_ticker.get(d.ticker, 0.0) + d.net_amount, 2)

    return {
        "total_net_idr": round(total_idr, 2),
        "total_net_usd": round(total_usd, 2),
        "breakdown_by_ticker": by_ticker,
    }


@app.get("/dividends/analytics")
def get_dividend_analytics(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    divs = (
        db.query(models.Dividend)
        .filter(models.Dividend.user_id == current_user.id)
        .all()
    )
    monthly_idx = {f"{m:02d}": 0.0 for m in range(1, 13)}
    monthly_usd = {f"{m:02d}": 0.0 for m in range(1, 13)}

    for d in divs:
        m_key = f"{d.pay_date.month:02d}"
        if d.market == "IDX":
            monthly_idx[m_key] += d.net_amount
        else:
            monthly_usd[m_key] += d.net_amount

    months_chart = [
        {"month": m, "idx": round(monthly_idx[m], 2), "usd": round(monthly_usd[m], 2)}
        for m in sorted(monthly_idx.keys())
    ]

    return {
        "monthly": months_chart,
        "total_idr": round(sum(monthly_idx.values()), 2),
        "total_usd": round(sum(monthly_usd.values()), 2),
    }


@app.get("/dividends/history/{ticker}")
def get_dividend_history_from_yf(ticker: str):
    try:
        stock = yf.Ticker(ticker.upper())
        divs = stock.dividends
        if divs is None or divs.empty:
            return {"ticker": ticker.upper(), "history": []}

        recent = divs.tail(10)
        history = [
            {"date": idx.strftime("%Y-%m-%d"), "amount_per_share": round(float(val), 4)}
            for idx, val in recent.items()
        ]
        history.reverse()
        return {"ticker": ticker.upper(), "history": history}
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Gagal mengambil riwayat dividen: {str(e)}")


# ================= WALLET & KONVERSI FX (PER USER) =================
@app.post("/wallet/transactions", response_model=schemas.WalletTxResponse)
def create_wallet_tx(
    wtx: schemas.WalletTxCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    broker = db.query(models.Broker).filter(models.Broker.id == wtx.broker_id).first()
    if not broker:
        raise HTTPException(status_code=404, detail="Broker tidak ditemukan")

    data = wtx.model_dump()
    platform = data.pop("platform").upper()
    method = data.pop("payment_method").upper()
    data["currency"] = data["currency"].upper()
    data["tx_type"] = data["tx_type"].upper()
    data["user_id"] = current_user.id

    if data["tx_type"] == "DEPOSIT" and platform == "PLUANG":
        fee_info = calculate_pluang_topup_fee(data["gross_amount"], method)
        data["fee_amount"] = fee_info["total_fee"]
        data["net_amount"] = fee_info["net_amount"]
        if not data["note"]:
            data["note"] = f"Top Up Pluang ({method})"
    elif data["tx_type"] == "DEPOSIT":
        data["net_amount"] = round(data["gross_amount"] - data["fee_amount"], 2)
        if not data["note"]:
            data["note"] = f"Top Up Stockbit ({method})"
    else:
        data["net_amount"] = round(data["gross_amount"] + data["fee_amount"], 2)

    db_wtx = models.WalletTransaction(**data)
    db.add(db_wtx)
    db.commit()
    db.refresh(db_wtx)
    return db_wtx


@app.get("/wallet/transactions", response_model=List[schemas.WalletTxResponse])
def list_wallet_transactions(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    return (
        db.query(models.WalletTransaction)
        .filter(models.WalletTransaction.user_id == current_user.id)
        .order_by(models.WalletTransaction.tx_date.desc())
        .all()
    )


@app.delete("/wallet/transactions/{wtx_id}")
def delete_wallet_transaction(
    wtx_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    wtx = db.query(models.WalletTransaction).filter(
        models.WalletTransaction.id == wtx_id,
        models.WalletTransaction.user_id == current_user.id,
    ).first()
    if not wtx:
        raise HTTPException(status_code=404, detail="Transaksi wallet tidak ditemukan")
    db.delete(wtx)
    db.commit()
    return {"message": "Transaksi wallet berhasil dihapus", "id": wtx_id}


@app.post("/wallet/convert", response_model=schemas.FXConvertResponse)
def convert_currency(
    fx: schemas.FXConvertCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    broker = db.query(models.Broker).filter(models.Broker.id == fx.broker_id).first()
    if not broker:
        raise HTTPException(status_code=404, detail="Broker tidak ditemukan")

    direction = fx.direction.upper()

    if direction == "IDR_TO_USD":
        calc = calculate_pluang_fx_idr_to_usd(fx.amount, fx.mid_market_rate)
        db_fx = models.FXConversion(
            user_id=current_user.id,
            broker_id=fx.broker_id,
            direction=direction,
            idr_amount=round(fx.amount, 2),
            usd_amount=calc["usd_received"],
            mid_market_rate=fx.mid_market_rate,
            effective_rate=calc["effective_rate"],
            spread_pct=calc["spread_pct"],
            conv_date=fx.conv_date,
        )
    else:
        calc = calculate_pluang_fx_usd_to_idr(fx.amount, fx.mid_market_rate)
        db_fx = models.FXConversion(
            user_id=current_user.id,
            broker_id=fx.broker_id,
            direction=direction,
            idr_amount=calc["idr_received"],
            usd_amount=round(fx.amount, 4),
            mid_market_rate=fx.mid_market_rate,
            effective_rate=calc["effective_rate"],
            spread_pct=calc["spread_pct"],
            conv_date=fx.conv_date,
        )

    db.add(db_fx)
    db.commit()
    db.refresh(db_fx)
    return db_fx


@app.get("/wallet/conversions", response_model=List[schemas.FXConvertResponse])
def list_fx_conversions(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    return (
        db.query(models.FXConversion)
        .filter(models.FXConversion.user_id == current_user.id)
        .order_by(models.FXConversion.conv_date.desc())
        .all()
    )


@app.delete("/wallet/conversions/{fx_id}")
def delete_fx_conversion(
    fx_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    fx = db.query(models.FXConversion).filter(
        models.FXConversion.id == fx_id,
        models.FXConversion.user_id == current_user.id,
    ).first()
    if not fx:
        raise HTTPException(status_code=404, detail="Data konversi FX tidak ditemukan")
    db.delete(fx)
    db.commit()
    return {"message": "Konversi FX berhasil dihapus", "id": fx_id}


@app.get("/wallet/balances")
def get_wallet_balances(
    is_pluang_plus: bool = False,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user),
):
    stockbit_idr = 0.0
    pluang_idr = 0.0
    pluang_usd = 0.0
    total_idr_converted = 0.0
    total_usd_bought = 0.0

    brokers = {b.id: b.name.upper() for b in db.query(models.Broker).all()}

    for w in db.query(models.WalletTransaction).filter(models.WalletTransaction.user_id == current_user.id).all():
        b_name = brokers.get(w.broker_id, "")
        sign = 1 if w.tx_type == "DEPOSIT" else -1
        if "PLUANG" in b_name:
            if w.currency == "IDR":
                pluang_idr += sign * w.net_amount
            else:
                pluang_usd += sign * w.net_amount
        else:
            stockbit_idr += sign * w.net_amount

    for f in db.query(models.FXConversion).filter(models.FXConversion.user_id == current_user.id).all():
        if f.direction == "IDR_TO_USD":
            pluang_idr -= f.idr_amount
            pluang_usd += f.usd_amount
            total_idr_converted += f.idr_amount
            total_usd_bought += f.usd_amount
        else:
            pluang_usd -= f.usd_amount
            pluang_idr += f.idr_amount

    daily_idx_volume = {}
    for tx in db.query(models.Transaction).filter(models.Transaction.user_id == current_user.id).all():
        gross = tx.shares * tx.price
        if tx.market == "IDX":
            fee = calculate_stockbit_idx_fee(gross, tx.tx_type, "STOCK")
            day_key = str(tx.tx_date)
            daily_idx_volume[day_key] = daily_idx_volume.get(day_key, 0.0) + gross
            stockbit_idr += -(gross + fee) if tx.tx_type == "BUY" else (gross - fee)
        else:
            fee = calculate_pluang_us_fee(gross, tx.shares, tx.tx_type, is_pluang_plus)
            pluang_usd += -(gross + fee) if tx.tx_type == "BUY" else (gross - fee)

    stamp_duty_total = sum(10000.0 for vol in daily_idx_volume.values() if vol > 10_000_000)
    stockbit_idr -= stamp_duty_total

    for d in db.query(models.Dividend).filter(models.Dividend.user_id == current_user.id).all():
        if d.market == "IDX":
            stockbit_idr += d.net_amount
        else:
            pluang_usd += d.net_amount

    avg_fx_rate = (total_idr_converted / total_usd_bought) if total_usd_bought > 0 else 0.0

    return {
        "stockbit_idr_balance": round(stockbit_idr, 2),
        "pluang_idr_balance": round(pluang_idr, 2),
        "pluang_usd_balance": round(pluang_usd, 4),
        "avg_fx_rate": round(avg_fx_rate, 2),
        "idx_stamp_duty_total": stamp_duty_total,
    }