# Restaurant QR Ordering System

This project turns your existing `index.html`, `style.css`, `app.js`, and `track.js` into a server-backed QR table ordering website. Customers scan a table QR code using their phone camera; no app installation is needed.

## Features
- Menu with food images, categories, prices, and veg/non-veg marker
- Cart and order placement
- Cash or UPI selection
- Unique order tracking URL with automatic refresh every 5 seconds
- Staff dashboard to update order and payment status
- QR codes for 10 tables (print from staff dashboard)
- Hindi/English toggle in customer menu and tracking

## Run locally
1. Install Node.js 18 or newer on a computer or hosting platform.
2. Extract this ZIP.
3. Run `npm install`
4. Copy `.env.example` to `.env` and set a strong `ADMIN_PASSWORD`, `SESSION_SECRET`, `RESTAURANT_NAME`, `BASE_URL`, and `UPI_ID`.
5. Run `npm start`
6. Open `http://localhost:3000/admin.html` and login with `ADMIN_PASSWORD`.
7. Print the QR codes from the staff dashboard.

For testing on the same Wi-Fi, set `BASE_URL` to your computer's LAN IP, e.g. `http://192.168.1.5:3000`, and allow the port through the firewall. For customers to scan from anywhere, deploy on HTTPS hosting with persistent disk storage and set `BASE_URL` to the public HTTPS domain.

## Important payment note
The UPI option records the order as `pending`; staff must verify the payment in the merchant UPI app/bank before changing Payment to `Paid / Verified`. This starter does NOT claim automatic UPI payment verification. For automatic confirmation, integrate a payment gateway (such as Razorpay) using merchant KYC/API keys and verified server-side webhooks. Never put secret keys in frontend JavaScript.

## Admin security and production
- Change the default admin password and session secret before deployment.
- Use HTTPS in production.
- Use persistent storage for `data/restaurant.db` and `data/sessions.sqlite`; ephemeral hosting may erase orders.
- Back up the database.
- The starter seeds 10 tables and 5 sample food items. Edit the `menu_items` rows in SQLite to add your actual dishes and image URLs; do not leave sample prices/items in a live restaurant.
- The server currently supports the seeded 10 tables. Add more rows to the `tables` table if needed.
