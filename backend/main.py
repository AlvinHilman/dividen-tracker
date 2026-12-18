from fastapi import FastAPI, HTTPException, Depends
from sqlalchemy.orm import Session
from typing import List
import yfinance as yf
from fastapi.middleware.cors import CORSMiddleware

from database import engine, Base, get_db
import models
import schemas

Base.metadata.create_all(bind=engine)

app = FastAPI(title="Dividend & Portfolio Aggregator API")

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

# --- ENDPOINT TRANSAKSI ---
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
def get_portfolio_summary(db: Session = Depends(get_db)):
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

        broker = tx.broker
        gross = tx.shares * tx.price

        if tx.tx_type == "BUY":
            fee = gross * broker.buy_fee_pct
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
    """Tarik riwayat pembagian dividen 1 tahun terakhir langsung dari Yahoo Finance"""
    try:
        stock = yf.Ticker(ticker.upper())
        divs = stock.dividends
        if divs is None or divs.empty:
            return {"ticker": ticker.upper(), "history": []}

        # Ambil 10 pembagian dividen terakhir
        recent = divs.tail(10)
        history = [
            {"date": idx.strftime("%Y-%m-%d"), "amount_per_share": round(float(val), 4)}
            for idx, val in recent.items()
        ]
        history.reverse()
        return {"ticker": ticker.upper(), "history": history}
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Gagal mengambil riwayat dividen: {str(e)}")

