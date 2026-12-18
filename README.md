# Rush Arena — Free Fire Tournament Platform (Cloudflare Workers + D1)

A full-stack Free Fire & Gaming Tournament website powered by **Cloudflare Workers**, **Cloudflare D1 (SQLite)**, and **Static Assets**.

## Features
- **₹1 Entry & 48-Slot Live Grid**: Players can view all 48 slots (or 2/4 slots for 1v1/2v2), pick an available slot, scan the Admin's UPI QR Code, and register with their Free Fire UID & UTR.
- **Prize Pool Breakdown**: Configurable 1st (₹15), 2nd (₹10), 3rd (₹5), and Admin Share (₹20) per tournament.
- **Game Modes**: Survival Mode, Rush Mode, Lone Wolf, 1v1 Custom, 2v2 Custom (and unlimited custom modes from Admin Panel).
- **Room ID & Password System**: Admin sets Room ID & Password per tournament and controls visibility (Hidden / Registered Verified Players Only / Public).
- **Full Admin Panel (`/admin.html`)**: Edit site name, tagline, banner, hero text, rules, social links, upload Payment QR Code, set UPI ID, manage tournaments, verify payments, assign 1st/2nd/3rd winners, and change admin password.

## Local Development
1. Initialize local D1 database:
   ```bash
   npx wrangler d1 execute rush-arena-db --local --file=./db/schema.sql
   npx wrangler d1 execute rush-arena-db --local --file=./db/seed.sql
   ```
2. Start local server:
   ```bash
   npm run dev
   ```
3. Open `http://localhost:8787` (Website) and `http://localhost:8787/admin.html` (Admin Panel, default password: `admin123`).

## Deploy to Cloudflare
1. Login & create D1 database:
   ```bash
   npx wrangler login
   npx wrangler d1 create rush-arena-db
   ```
2. Copy the `database_id` into `wrangler.toml`.
3. Run schema & seed on remote D1:
   ```bash
   npx wrangler d1 execute rush-arena-db --remote --file=./db/schema.sql
   npx wrangler d1 execute rush-arena-db --remote --file=./db/seed.sql
   ```
4. Set production admin password secret & deploy:
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npm run deploy
   ```
