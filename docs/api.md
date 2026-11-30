# API reference

All responses are JSON. Authenticated browser mutations require the `sid` and `csrf` cookies and an `x-csrf-token` header matching the CSRF cookie.

| Method | Route | Access | Purpose |
|---|---|---|---|
| GET | `/api/health` | Public | Health check |
| POST | `/api/auth/register` | Public | Create customer |
| POST | `/api/auth/login` | Public | Start session |
| GET | `/api/auth/me` | Signed in | Current user |
| POST | `/api/auth/logout` | Signed in | End session |
| GET | `/api/products?q=&category=` | Public | Browse active products |
| GET | `/api/products/:id` | Public | Product detail |
| POST | `/api/admin/products` | Admin | Create product |
| PATCH | `/api/admin/products/:id` | Admin | Update product |
| DELETE | `/api/admin/products/:id` | Admin | Archive product |
| GET | `/api/cart` | Customer | Read cart |
| POST | `/api/cart/items` | Customer | Set item quantity |
| DELETE | `/api/cart/items/:productId` | Customer | Remove cart item |
| POST | `/api/orders/checkout` | Customer | Create demo order |
| GET | `/api/orders` | Customer | Own order history |
| GET | `/api/admin/orders` | Admin | All orders |
| PATCH | `/api/admin/orders/:id/status` | Admin | Change order status |
| GET | `/api/admin/audit-logs` | Admin | Review admin and order events |

## Product payload

```json
{
  "sku": "KEYBOARD-001",
  "name": "Mechanical Keyboard",
  "description": "Compact mechanical keyboard.",
  "category": "Accessories",
  "priceCents": 7999,
  "stock": 24
}
```

## Checkout response

The checkout endpoint creates an order with `paymentMethod: "demo"`. It does not process a real payment.
