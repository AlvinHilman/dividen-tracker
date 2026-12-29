# Dividend & Portfolio Aggregator (IDX & US)

Aplikasi pelacak portofolio saham dan dividen lintas pasar (Indonesia/IDX & Amerika Serikat/US) berbasis **FastAPI**, **PostgreSQL**, dan **React (Vite)**.

## Fitur Utama
- **Dual Market Switcher (`IDX` & `US`)** dengan pemisahan mata uang (`IDR` vs `USD`), grafik alokasi aset, dan bar chart dividen per ticker.
- **Sistem 3 Wallet**: `Stockbit IDR`, `Pluang IDR (Transit)`, dan `Pluang USD`.
- **Kalkulasi Fee & Pajak Otomatis**:
  - **Stockbit (IDX)**: Fee beli `0.15%`, jual saham `0.25%` (include PPh Final `0.1%`), bea meterai harian `Rp10.000` (> Rp10 juta).
  - **Pluang (US)**: Reguler `0.30%` / Pluang Plus `0.20%`, JFX/KBI, PPN `11%`, SEC/TAF/CAT saat jual, spread FX `0.2775%` per arah, serta biaya admin + PPN top up (`BCA Direct`, `VA`, `GoPay`).
- **Live Price & Kurs `USD/IDR`** via `yfinance` dengan kalkulasi **Total Net Worth gabungan (IDR)**.
- **CRUD Lengkap** (tambah, lihat riwayat, dan hapus) untuk Transaksi Saham, Dividen, dan Wallet.

## Cara Menjalankan

### 1. Backend (FastAPI)
```bash
cd backend
venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0
```
File `backend/.env` berisi `DATABASE_URL` dan `SECRET_KEY`.

### 2. Web
```bash
cd web
npm install
npm run dev
```

### 3. Mobile
```bash
cd mobile
npm install
npx expo start
```
Isi `EXPO_PUBLIC_API_URL` di `mobile/.env` dengan IP laptop, misalnya `http://192.168.1.9:8000`.
