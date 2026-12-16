# PizzaHub (Server)

REST API for PizzaHub, a pizza ordering and delivery platform. Customers order food, restaurants (vendors) manage menus and orders, and admins review the platform.

## Links
- Live site: https://pizzahub-intekhab.netlify.app/
- Live API: https://pizzahub-api-intekhab.netlify.app/
- Client repository: https://github.com/ahmedintekhab76-stack/pizzahub-client

## Features
- JWT verification (Better Auth keys) and role-based middleware
- Menu search, filtering, price sorting and pagination
- Order rules: customers only, no duplicates, one-time accept or reject
- Free plan limit of 3 active items, Premium through Stripe Checkout and webhooks
- Image upload through ImgBB, ownership checks, 401/403 responses
- Admin can manage users and menu items; transactions are read only

## Technology (npm packages)
express, mongodb, jose, stripe, cors, dotenv, serverless-http

## Run locally
1. `npm install`
2. Copy `.env.example` to `.env` and fill in the values
3. `npm run dev` (the client must also be running, it publishes the JWT public keys)

## Environment variables
`PORT`, `CLIENT_URL`, `MONGODB_URI`, `DB_NAME`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `IMGBB_API_KEY`, `PREMIUM_PRICE_CENTS`

## Challenge: search and sorting
`GET /api/menu` accepts `search` (item name, description, restaurant), `category`, `location`, `minPrice`, `maxPrice`, `sort` (`price_asc`, `price_desc`, `newest`, `featured`), `page`, `limit`.

## Challenge: JWT middleware flow
1. The client asks Better Auth for a token (`/api/auth/token`) and sends `Authorization: Bearer <token>`.
2. `verifyToken` checks the signature, issuer and expiry using the JWKS at `CLIENT_URL/api/auth/jwks`. Invalid or expired tokens get 401.
3. The user is loaded from the database, so the role is never taken from the client. Blocked users get 403.
4. `requireRole(...)` answers 403 for the wrong role.

## Stripe webhook
URL: `<server>/api/payments/webhook`
Events: `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.deleted`
