# PayPal Complete MCP Server

Your AI assistant can now handle every PayPal workflow without you touching the dashboard. Create and capture orders, issue refunds, send invoices, manage subscriptions, run payouts, and resolve disputes, all through natural language.

## Tools

| Category | Tool | What it does |
|----------|------|--------------|
| Orders | `create_order` | Create a PayPal order |
| Orders | `capture_order` | Capture payment for an approved order |
| Orders | `get_order` | Retrieve order details |
| Orders | `authorize_order` | Authorize (but not capture) an order |
| Payments | `capture_payment` | Capture an authorized payment |
| Payments | `refund_payment` | Refund a captured payment |
| Payments | `get_payment` | Retrieve capture details |
| Payments | `list_payments` | List recent payments |
| Invoices | `create_invoice` | Create a new invoice |
| Invoices | `send_invoice` | Email an invoice to the recipient |
| Invoices | `list_invoices` | List all invoices |
| Invoices | `get_invoice` | Get invoice details |
| Invoices | `cancel_invoice` | Cancel an invoice |
| Invoices | `record_invoice_payment` | Record an offline payment against an invoice |
| Subscriptions | `create_plan` | Create a billing plan |
| Subscriptions | `create_subscription` | Start a subscription |
| Subscriptions | `get_subscription` | Get subscription details |
| Subscriptions | `cancel_subscription` | Cancel a subscription |
| Subscriptions | `suspend_subscription` | Temporarily suspend a subscription |
| Payouts | `create_payout` | Send bulk payouts |
| Payouts | `get_payout` | Get payout batch status |
| Payouts | `get_payout_item_details` | Get individual payout item details |
| Payouts | `cancel_payout_item` | Cancel an unclaimed payout |
| Disputes | `list_disputes` | List open disputes |
| Disputes | `get_dispute` | Get dispute details |
| Disputes | `accept_dispute_claim` | Accept a dispute claim |
| Reporting | `get_transaction_list` | Fetch transaction history |
| Reporting | `get_balance` | Check account balance |
| Reporting | `get_account_info` | Get account information |

## Setup

### 1. Get PayPal API credentials

1. Log into [PayPal Developer](https://developer.paypal.com/)
2. Create a new app under "My Apps & Credentials"
3. Copy your Client ID and Client Secret
4. Set `PAYPAL_ENV` to `sandbox` for testing or `live` for production

### 2. Configure environment variables

```
PAYPAL_CLIENT_ID=your_client_id
PAYPAL_CLIENT_SECRET=your_client_secret
PAYPAL_ENV=sandbox
```

### 3. Run locally

```bash
npm install
PORT=8080 node src/index.ts
```

## Health check

```
GET /health
```

Returns `{"status":"ok","server":"paypal-complete","version":"1.0.0"}`.

## MCP endpoint

```
POST /mcp
```

---

Built with the [MCPize](https://mcpize.com) framework. Automation infrastructure by [MastermindsHQ](https://mastermindshq.business).
