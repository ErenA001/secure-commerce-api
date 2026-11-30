# Secure Commerce API

A security-focused e-commerce backend and admin workspace built with Node.js and SQLite. It demonstrates customer authentication, role-based admin access, product inventory, shopping carts, transactional checkout, order management, and audit logging. A browser-based admin console is available at `/admin`.

## Features

- Customer registration and login with salted `scrypt` password hashes.
- Opaque server-side sessions; only session-token hashes are stored.
- `HttpOnly`, `SameSite=Strict` cookies and CSRF validation for state-changing requests.
- Separate customer and administrator roles; public registration cannot create admins.
- Product catalog with search, categories, stock, integer-cent pricing, and soft archive.
- Cart management and transactional checkout with inventory checks.
- Order history, admin order status management, and inventory restocking on eligible cancellation.
- Audit log for product and order administration actions.
- Prepared SQL statements, request-size limits, security headers, and rate limits.

## Requirements

- Node.js 22.13 or newer. The project uses the built-in `node:sqlite` module and has no third-party npm dependencies.

## Run on macOS

```bash
cp .env.example .env
npm test
npm run seed
npm start
```

The API listens on `http://localhost:3100`. The database is created under `data/commerce.db`.

## Create an administrator

Set a unique password of at least 16 characters. Do not commit the `.env` file.

```bash
export ADMIN_NAME="Store Administrator"
export ADMIN_EMAIL="admin@example.com"
export ADMIN_PASSWORD="use-a-unique-password-of-at-least-16-chars"
npm run create-admin
```

The script creates or promotes only the specified account. Customer registration never accepts a role field.

## Demo flow

1. Create an administrator using the bootstrap script.
2. Sign in as admin and create a product through `POST /api/admin/products`.
3. Register a customer account.
4. Add the product to the cart through `POST /api/cart/items`.
5. Call `POST /api/orders/checkout` to create a demo order.
6. Verify that stock decreased and the order appears in `GET /api/orders`.

See `docs/api.md` for routes and request shapes.

## Admin console

After creating an administrator, run the server and open `http://localhost:3100/admin`. The console supports administrator sign-in, product creation and archiving, order review and status changes, and audit-log review.

## Architecture

```mermaid
flowchart TD
  Client[Storefront / API client] --> API[Node.js HTTP API]
  API --> Auth[Session + RBAC]
  API --> Catalog[Product catalog]
  API --> Cart[Cart service]
  Cart --> Checkout[Transactional checkout]
  Checkout --> DB[(SQLite)]
  Catalog --> DB
  Auth --> DB
  API --> Audit[Audit log]
  Audit --> DB
```

## Important payment note

This repository intentionally uses a demo checkout. It does not collect payment card details or call a real payment provider. A production payment integration must use a trusted payment processor and verified webhooks; raw card data must not be stored here.

## Limitations and production work

- `node:sqlite` is experimental in Node 22; validate the runtime version before deployment.
- The in-memory rate limiter is for a single-process demonstration.
- Production needs HTTPS, centralized rate limiting, secret rotation, session revocation and cleanup, backups, monitoring, and a real payment provider.
- The admin bootstrap command must be run in a trusted environment and its credentials must not be stored in Git.

## License

MIT. See `LICENSE`.
