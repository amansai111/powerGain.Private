# PowerGain Supplements Store — Business Management & Smart POS

**Store Address:** Bonda Gaon, Opposite Assam Roofing Limited, Narangi, Guwahati - 781026  
**Developer:** Aman Sai  
**Contact:** 9365329917  

---

## 1. Quick Launch Guide (Using This ZIP Package)

### Requirements
- **Node.js 22+** (`node -v`)
- **PostgreSQL 15+** (Render, Railway, Neon, Supabase, Cloud SQL, or local Postgres)

### Step-by-Step Setup & Launch
1. **Extract the ZIP** into a folder and open a terminal inside it:
   ```bash
   npm install
   ```
2. **Create `.env`** from `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Fill in:
   - `DATABASE_URL` (your PostgreSQL connection string) — or `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`
   - `SESSION_SECRET` (any random 32+ character secret)
   - `NODE_ENV=production`
   - `PORT=3000`
3. **Create database tables** in PostgreSQL:
   ```bash
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   ```
4. **Build frontend & start production server:**
   ```bash
   npm run build
   npm start
   ```
   Your app will run on `http://localhost:3000` (or the platform's assigned `PORT`).

### Easy Cloud Hosting Options
- **Render / Railway / Koyeb / VPS:** Upload this code (or push to GitHub), attach a PostgreSQL database (`DATABASE_URL`), set `SESSION_SECRET` and `NODE_ENV=production`, Build Command: `npm install && npm run build`, Start Command: `npm start`. Run `drizzle-kit push` once after provisioning the DB.
- **Google Cloud Run + Cloud SQL:** Already configured in AI Studio; use `Share / Deploy` in AI Studio to publish directly to your Shared App URL without extra setup.

---

## 2. How to Use PowerGain Supplements Store Online

1. **Login / First-Time Admin Setup**
   - Open your live web app URL on mobile, tablet, or computer.
   - Sign in with your Admin username/password (or click **Claim Admin Account** if launching on a fresh empty database, or use **Sign in with Google**).
   - From **Reports → Staff & Role Management**, Admin can create **Staff** logins for billing counter employees.

2. **Theme Selection**
   - Default theme is **Light Cream**. You can switch anytime between **Light Cream**, **Royal Blue**, **Sage Green**, and **Black Gold** from the login page, sidebar, or **About** tab.

3. **Adding Products & Excel Import (`Inventory` tab)**
   - Click **Add Product** to enter supplements manually (only **Product Name** is required; price, GST %, batch, expiry, and barcode are optional, and selling price can be entered/changed live at billing). Admin can delete any product safely even after past billing.
   - Or click **Import Excel**, download the sample `.xlsx` template, fill your stock list, and upload `.xlsx` / `.xls` / `.csv` to bulk-import products.

4. **Adding Customers (`Customers` tab)**
   - Click **Add Customer** or **Import Excel** to add members with mobile numbers and addresses.
   - Click **Ledger** on any customer to view purchase history, delete bills (Admin), and record credit/due payments.

5. **Counter Billing (`Smart POS` tab)**
   - Search by product name, brand, or scan a barcode (`Enter` adds directly to bill), and optionally enter/edit the selling price per item in the cart.
   - Select customer (or walk-in), check **Send / Deliver to Customer Address** when shipping/delivering to a customer address so it prints on the bill, PDF, and WhatsApp message.
   - Invoices generate strictly serially starting from **`000001`**, continuing sequentially (`000002`, `000003`...) even if an older bill is deleted.
   - Stock updates automatically; print the bill, download PDF, share on **WhatsApp**, or delete any invoice as Admin (from Dashboard, Smart POS Recent Bills, Customer Ledger, Reports → All Invoices, or inside the Bill modal).

6. **Stock Purchases, Expenses, Reports & Backup**
   - **Purchases:** Add suppliers and record purchase invoices to auto-increase stock and track vendor dues.
   - **Expenses:** Record rent, electricity, transport, and other shop costs to track real net profit.
   - **Reports:** View Daily/Weekly/Monthly/Yearly Sales, **All Invoices**, Product-wise Sales, Profit & Loss, Stock, GST, and Expense reports, and export to **PDF** or **Excel (.xlsx)**.

---

## 3. How to Save & Restore Your Database Backup (`.json`)

1. **Download Backup (Weekly / Daily Habit)**
   - Login as **Admin** → go to **Reports** → scroll to **PostgreSQL Backup & Recovery**.
   - Click **Download Full Database Backup (.json)** (`powergain-backup-YYYY-MM-DD.json`) and save the file to **Google Drive** or your PC/pendrive.
2. **How to Use / Restore the Downloaded `.json` Backup in the Future**
   - Whether on your current site or after launching a brand-new server/database from the ZIP:
   - Login as **Admin** → open **Reports** → **PostgreSQL Backup & Recovery**.
   - Click **Restore Backup (.json)** and choose your saved `powergain-backup-YYYY-MM-DD.json` file.
   - All products, customers, bills (invoices), purchases, suppliers, payments, and expenses are restored safely into PostgreSQL, automatically skipping any duplicate bills or barcodes.

