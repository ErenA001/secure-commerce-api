# Security model

## Authentication and authorization

- Passwords use salted `scrypt` hashes.
- Sessions use random opaque tokens; the database stores only SHA-256 token hashes.
- Session cookies are `HttpOnly` and `SameSite=Strict`; production adds `Secure`.
- Mutating authenticated requests require a double-submit CSRF token.
- Customer registration always creates a `customer`; only the one-time bootstrap script can create or promote an administrator.
- Admin routes check the role on every request.

## Data integrity

- SQL uses prepared statements.
- Checkout runs inside a SQLite `BEGIN IMMEDIATE` transaction.
- Stock is checked and decremented in the same transaction as order creation.
- Prices are integer cents to avoid floating-point currency calculations.
- Product removal is a soft archive so historical order items remain readable.
- Admin actions are written to an audit log.

## Payment boundary

Checkout is deliberately a demo flow. It does not collect card data, call a payment processor, or claim that money has moved. A production integration must use a PCI-compliant payment provider and verified webhooks; never store raw card numbers or CVV values in this application.

## Production gaps

The in-memory rate limiter is single-process only. A production deployment also needs centralized rate limiting, HTTPS termination, secret rotation, session cleanup/revocation controls, backups, monitoring, and a real payment provider integration.
