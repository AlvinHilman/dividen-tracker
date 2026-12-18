from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from typing import List
import yfinance as yf

from database import engine, Base, get_db
import models
import schemas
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


# --- LIVE QUOTE SAHAM ---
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


# --- ENDPOINT BROKER ---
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


# --- ENDPOINT TRANSAKSI SAHAM ---
@app.post("/transactions", response_model=schemas.TransactionResponse)
def create_transaction(tx: schemas.TransactionCreate, db: Session = Depends(get_db)):
    broker = db.query(models.Broker).filter(models.Broker.id == tx.broker_id).first()
    if not broker:
        raise HTTPException(status_code=404, detail="Broker tidak ditemukan")

    data = tx.model_dump()
    data["ticker"] = data["ticker"].upper()
    data["market"] = data["market"].upper()
    data["tx_type"] = data["tx_type"].upper()

    db_tx = models.Transaction(**data)
    db.add(db_tx)
    db.commit()
    db.refresh(db_tx)
    return db_tx


@app.get("/transactions", response_model=List[schemas.TransactionResponse])
def list_transactions(db: Session = Depends(get_db)):
    return db.query(models.Transaction).order_by(models.Transaction.tx_date.desc()).all()


# --- RINGKASAN PORTOFOLIO & AVERAGE PRICE ---
@app.get("/portfolio/summary")
def get_portfolio_summary(is_pluang_plus: bool = False, db: Session = Depends(get_db)):
    transactions = db.query(models.Transaction).order_by(models.Transaction.tx_date.asc()).all()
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


# --- ENDPOINT DIVIDEN TRACKER ---
@app.post("/dividends", response_model=schemas.DividendResponse)
def create_dividend(div: schemas.DividendCreate, db: Session = Depends(get_db)):
    broker = db.query(models.Broker).filter(models.Broker.id == div.broker_id).first()
    if not broker:
        raise HTTPException(status_code=404, detail="Broker tidak ditemukan")

    data = div.model_dump()
    data["ticker"] = data["ticker"].upper()
    data["market"] = data["market"].upper()
    data["net_amount"] = round(data["gross_amount"] - data["tax_amount"], 2)

    db_div = models.Dividend(**data)
    db.add(db_div)
    db.commit()
    db.refresh(db_div)
    return db_div


@app.get("/dividends", response_model=List[schemas.DividendResponse])
def list_dividends(db: Session = Depends(get_db)):
    return db.query(models.Dividend).order_by(models.Dividend.pay_date.desc()).all()


@app.get("/dividends/summary")
def get_dividend_summary(db: Session = Depends(get_db)):
    dividends = db.query(models.Dividend).all()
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


@app.get("/dividends/history/{ticker}")
def get_dividend_history_from_yf(ticker: str):
    """Tarik riwayat pembagian dividen terakhir langsung dari Yahoo Finance"""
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


# --- ENDPOINT TOP UP / WITHDRAW WALLET ---
@app.post("/wallet/transactions", response_model=schemas.WalletTxResponse)
def create_wallet_tx(wtx: schemas.WalletTxCreate, db: Session = Depends(get_db)):
    broker = db.query(models.Broker).filter(models.Broker.id == wtx.broker_id).first()
    if not broker:
        raise HTTPException(status_code=404, detail="Broker tidak ditemukan")

    data = wtx.model_dump()
    platform = data.pop("platform").upper()
    method = data.pop("payment_method").upper()
    data["currency"] = data["currency"].upper()
    data["tx_type"] = data["tx_type"].upper()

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


# --- ENDPOINT KONVERSI KURS (IDR <-> USD) ---
@app.post("/wallet/convert", response_model=schemas.FXConvertResponse)
def convert_currency(fx: schemas.FXConvertCreate, db: Session = Depends(get_db)):
    broker = db.query(models.Broker).filter(models.Broker.id == fx.broker_id).first()
    if not broker:
        raise HTTPException(status_code=404, detail="Broker tidak ditemukan")

    direction = fx.direction.upper()

    if direction == "IDR_TO_USD":
        calc = calculate_pluang_fx_idr_to_usd(fx.amount, fx.mid_market_rate)
        db_fx = models.FXConversion(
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


# --- SALDO REAL-TIME WALLET (STOCKBIT IDR, PLUANG IDR, PLUANG USD) ---
@app.get("/wallet/balances")
def get_wallet_balances(is_pluang_plus: bool = False, db: Session = Depends(get_db)):
    stockbit_idr = 0.0
    pluang_idr = 0.0
    pluang_usd = 0.0
    total_idr_converted = 0.0
    total_usd_bought = 0.0

    brokers = {b.id: b.name.upper() for b in db.query(models.Broker).all()}

    # 1. Top Up / Withdraw
    for w in db.query(models.WalletTransaction).all():
        b_name = brokers.get(w.broker_id, "")
        sign = 1 if w.tx_type == "DEPOSIT" else -1

        if "PLUANG" in b_name:
            if w.currency == "IDR":
                pluang_idr += sign * w.net_amount
            else:
                pluang_usd += sign * w.net_amount
        else:
            stockbit_idr += sign * w.net_amount

    # 2. Konversi FX (IDR Pluang <-> USD Pluang)
    for f in db.query(models.FXConversion).all():
        if f.direction == "IDR_TO_USD":
            pluang_idr -= f.idr_amount
            pluang_usd += f.usd_amount
            total_idr_converted += f.idr_amount
            total_usd_bought += f.usd_amount
        else:
            pluang_usd -= f.usd_amount
            pluang_idr += f.idr_amount

    # 3. Transaksi Saham
    daily_idx_volume = {}
    for tx in db.query(models.Transaction).all():
        gross = tx.shares * tx.price
        if tx.market == "IDX":
            fee = calculate_stockbit_idx_fee(gross, tx.tx_type, "STOCK")
            day_key = str(tx.tx_date)
            daily_idx_volume[day_key] = daily_idx_volume.get(day_key, 0.0) + gross
            if tx.tx_type == "BUY":
                stockbit_idr -= (gross + fee)
            else:
                stockbit_idr += (gross - fee)
        else:
            fee = calculate_pluang_us_fee(gross, tx.shares, tx.tx_type, is_pluang_plus)
            if tx.tx_type == "BUY":
                pluang_usd -= (gross + fee)
            else:
                pluang_usd += (gross - fee)

    # Bea Meterai harian IDX jika total transaksi harian > Rp10.000.000
    stamp_duty_total = sum(10000.0 for vol in daily_idx_volume.values() if vol > 10_000_000)
    stockbit_idr -= stamp_duty_total

    # 4. Dividen Bersih
    for d in db.query(models.Dividend).all():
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

# --- KURS LIVE USD/IDR ---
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


# --- RIWAYAT WALLET & KONVERSI FX ---
@app.get("/wallet/transactions", response_model=List[schemas.WalletTxResponse])
def list_wallet_transactions(db: Session = Depends(get_db)):
    return db.query(models.WalletTransaction).order_by(models.WalletTransaction.tx_date.desc()).all()


@app.get("/wallet/conversions", response_model=List[schemas.FXConvertResponse])
def list_fx_conversions(db: Session = Depends(get_db)):
    return db.query(models.FXConversion).order_by(models.FXConversion.conv_date.desc()).all()


# --- ENDPOINT DELETE (CRUD LENGKAP) ---
@app.delete("/transactions/{tx_id}")
def delete_transaction(tx_id: int, db: Session = Depends(get_db)):
    tx = db.query(models.Transaction).filter(models.Transaction.id == tx_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaksi tidak ditemukan")
    db.delete(tx)
    db.commit()
    return {"message": "Transaksi berhasil dihapus", "id": tx_id}


@app.delete("/dividends/{div_id}")
def delete_dividend(div_id: int, db: Session = Depends(get_db)):
    div = db.query(models.Dividend).filter(models.Dividend.id == div_id).first()
    if not div:
        raise HTTPException(status_code=404, detail="Data dividen tidak ditemukan")
    db.delete(div)
    db.commit()
    return {"message": "Dividen berhasil dihapus", "id": div_id}


@app.delete("/wallet/transactions/{wtx_id}")
def delete_wallet_transaction(wtx_id: int, db: Session = Depends(get_db)):
    wtx = db.query(models.WalletTransaction).filter(models.WalletTransaction.id == wtx_id).first()
    if not wtx:
        raise HTTPException(status_code=404, detail="Transaksi wallet tidak ditemukan")
    db.delete(wtx)
    db.commit()
    return {"message": "Transaksi wallet berhasil dihapus", "id": wtx_id}


@app.delete("/wallet/conversions/{fx_id}")
def delete_fx_conversion(fx_id: int, db: Session = Depends(get_db)):
    fx = db.query(models.FXConversion).filter(models.FXConversion.id == fx_id).first()
    if not fx:
        raise HTTPException(status_code=404, detail="Data konversi FX tidak ditemukan")
    db.delete(fx)
    db.commit()
    return {"message": "Konversi FX berhasil dihapus", "id": fx_id}