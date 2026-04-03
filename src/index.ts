// @ts-nocheck
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express from "express";
import fetch from "node-fetch";
import { z } from "zod";

const PORT = parseInt(process.env.PORT || "8080", 10);
const PAYPAL_CLIENT_ID = process.env.PAYPAL_CLIENT_ID || "";
const PAYPAL_CLIENT_SECRET = process.env.PAYPAL_CLIENT_SECRET || "";
const PAYPAL_ENV = process.env.PAYPAL_ENV || "sandbox";

const PAYPAL_BASE_URL =
  PAYPAL_ENV === "sandbox"
    ? "https://api-m.sandbox.paypal.com"
    : "https://api-m.paypal.com";

// OAuth token cache
let cachedToken: string | null = null;
let tokenExpiry = 0;

async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < tokenExpiry) {
    return cachedToken;
  }
  const credentials = Buffer.from(
    `${PAYPAL_CLIENT_ID}:${PAYPAL_CLIENT_SECRET}`
  ).toString("base64");
  const resp = await fetch(`${PAYPAL_BASE_URL}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`PayPal auth failed: ${err}`);
  }
  const data = (await resp.json()) as { access_token: string; expires_in: number };
  cachedToken = data.access_token;
  tokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
  return cachedToken;
}

async function paypalRequest(
  method: string,
  path: string,
  body?: object
): Promise<any> {
  const token = await getAccessToken();
  const resp = await fetch(`${PAYPAL_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await resp.text();
  if (!resp.ok) {
    throw new Error(`PayPal API error ${resp.status}: ${text}`);
  }
  return text ? JSON.parse(text) : { success: true };
}

const server = new McpServer({
  name: "paypal-complete",
  version: "1.0.0",
});

// ── Orders ──────────────────────────────────────────────────────────────────

server.tool(
  "create_order",
  "Create a PayPal order for a purchase",
  {
    intent: z.enum(["CAPTURE", "AUTHORIZE"]).describe("Order intent"),
    amount: z.object({
      currency_code: z.string().describe("ISO currency code, e.g. USD"),
      value: z.string().describe("Amount value, e.g. '10.00'"),
    }),
    description: z.string().optional().describe("Order description"),
    return_url: z.string().optional().describe("URL to redirect after approval"),
    cancel_url: z.string().optional().describe("URL to redirect on cancellation"),
  },
  async ({ intent, amount, description, return_url, cancel_url }) => {
    const body: any = {
      intent,
      purchase_units: [{ amount, ...(description ? { description } : {}) }],
    };
    if (return_url || cancel_url) {
      body.application_context = {
        ...(return_url ? { return_url } : {}),
        ...(cancel_url ? { cancel_url } : {}),
      };
    }
    const result = await paypalRequest("POST", "/v2/checkout/orders", body);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "capture_order",
  "Capture payment for an approved PayPal order",
  { order_id: z.string().describe("PayPal order ID") },
  async ({ order_id }) => {
    const result = await paypalRequest(
      "POST",
      `/v2/checkout/orders/${order_id}/capture`,
      {}
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_order",
  "Get details of a PayPal order",
  { order_id: z.string().describe("PayPal order ID") },
  async ({ order_id }) => {
    const result = await paypalRequest("GET", `/v2/checkout/orders/${order_id}`);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "authorize_order",
  "Authorize payment for an approved PayPal order",
  { order_id: z.string().describe("PayPal order ID") },
  async ({ order_id }) => {
    const result = await paypalRequest(
      "POST",
      `/v2/checkout/orders/${order_id}/authorize`,
      {}
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ── Payments ─────────────────────────────────────────────────────────────────

server.tool(
  "capture_payment",
  "Capture an authorized payment",
  {
    authorization_id: z.string().describe("Authorization ID to capture"),
    amount: z
      .object({
        currency_code: z.string(),
        value: z.string(),
      })
      .optional()
      .describe("Amount to capture (defaults to full authorized amount)"),
    final_capture: z.boolean().optional().describe("Whether this is the final capture"),
  },
  async ({ authorization_id, amount, final_capture }) => {
    const body: any = {};
    if (amount) body.amount = amount;
    if (final_capture !== undefined) body.final_capture = final_capture;
    const result = await paypalRequest(
      "POST",
      `/v2/payments/authorizations/${authorization_id}/capture`,
      body
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "refund_payment",
  "Refund a captured PayPal payment",
  {
    capture_id: z.string().describe("Capture ID to refund"),
    amount: z
      .object({
        currency_code: z.string(),
        value: z.string(),
      })
      .optional()
      .describe("Amount to refund (defaults to full capture amount)"),
    note_to_payer: z.string().optional().describe("Note to the payer about the refund"),
  },
  async ({ capture_id, amount, note_to_payer }) => {
    const body: any = {};
    if (amount) body.amount = amount;
    if (note_to_payer) body.note_to_payer = note_to_payer;
    const result = await paypalRequest(
      "POST",
      `/v2/payments/captures/${capture_id}/refund`,
      body
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_payment",
  "Get details of a PayPal captured payment",
  { capture_id: z.string().describe("Capture ID") },
  async ({ capture_id }) => {
    const result = await paypalRequest(
      "GET",
      `/v2/payments/captures/${capture_id}`
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "list_payments",
  "List PayPal payments/transactions",
  {
    count: z.number().optional().describe("Number of results to return (max 20)"),
    start_id: z.string().optional().describe("Start ID for pagination"),
    start_time: z.string().optional().describe("Start time filter (ISO 8601)"),
    end_time: z.string().optional().describe("End time filter (ISO 8601)"),
  },
  async ({ count, start_id, start_time, end_time }) => {
    const params = new URLSearchParams();
    if (count) params.set("count", String(count));
    if (start_id) params.set("start_id", start_id);
    if (start_time) params.set("start_time", start_time);
    if (end_time) params.set("end_time", end_time);
    const query = params.toString() ? `?${params.toString()}` : "";
    const result = await paypalRequest("GET", `/v1/payments/payment${query}`);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ── Invoices ─────────────────────────────────────────────────────────────────

server.tool(
  "create_invoice",
  "Create a PayPal invoice",
  {
    recipient_email: z.string().describe("Recipient email address"),
    currency_code: z.string().describe("ISO currency code"),
    items: z
      .array(
        z.object({
          name: z.string(),
          quantity: z.string(),
          unit_amount: z.object({ currency_code: z.string(), value: z.string() }),
        })
      )
      .describe("Line items"),
    note: z.string().optional().describe("Note to the recipient"),
    memo: z.string().optional().describe("Merchant memo"),
    due_date: z.string().optional().describe("Payment due date (YYYY-MM-DD)"),
  },
  async ({ recipient_email, currency_code, items, note, memo, due_date }) => {
    const body: any = {
      detail: {
        currency_code,
        ...(note ? { note } : {}),
        ...(memo ? { memo } : {}),
        ...(due_date ? { payment_term: { due_date } } : {}),
      },
      primary_recipients: [
        { billing_info: { email_address: recipient_email } },
      ],
      items,
    };
    const result = await paypalRequest("POST", "/v2/invoicing/invoices", body);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "send_invoice",
  "Send a PayPal invoice to the recipient",
  {
    invoice_id: z.string().describe("Invoice ID to send"),
    send_to_recipient: z.boolean().optional().describe("Send email to recipient"),
  },
  async ({ invoice_id, send_to_recipient }) => {
    const body: any = { send_to_recipient: send_to_recipient !== false };
    const result = await paypalRequest(
      "POST",
      `/v2/invoicing/invoices/${invoice_id}/send`,
      body
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "list_invoices",
  "List PayPal invoices",
  {
    page: z.number().optional().describe("Page number"),
    page_size: z.number().optional().describe("Results per page (max 25)"),
    total_required: z.boolean().optional().describe("Include total count"),
  },
  async ({ page, page_size, total_required }) => {
    const params = new URLSearchParams();
    if (page) params.set("page", String(page));
    if (page_size) params.set("page_size", String(page_size));
    if (total_required !== undefined)
      params.set("total_required", String(total_required));
    const query = params.toString() ? `?${params.toString()}` : "";
    const result = await paypalRequest("GET", `/v2/invoicing/invoices${query}`);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_invoice",
  "Get details of a PayPal invoice",
  { invoice_id: z.string().describe("Invoice ID") },
  async ({ invoice_id }) => {
    const result = await paypalRequest(
      "GET",
      `/v2/invoicing/invoices/${invoice_id}`
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "cancel_invoice",
  "Cancel a PayPal invoice",
  {
    invoice_id: z.string().describe("Invoice ID to cancel"),
    note: z.string().optional().describe("Cancellation note"),
    send_to_recipient: z.boolean().optional().describe("Notify recipient"),
  },
  async ({ invoice_id, note, send_to_recipient }) => {
    const body: any = {};
    if (note) body.note = note;
    if (send_to_recipient !== undefined)
      body.send_to_recipient = send_to_recipient;
    const result = await paypalRequest(
      "POST",
      `/v2/invoicing/invoices/${invoice_id}/cancel`,
      body
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "record_invoice_payment",
  "Record a payment against a PayPal invoice",
  {
    invoice_id: z.string().describe("Invoice ID"),
    payment_date: z.string().describe("Payment date (YYYY-MM-DD)"),
    method: z
      .enum(["BANK_TRANSFER", "CASH", "CHECK", "CREDIT_CARD", "DEBIT_CARD", "PAYPAL", "WIRE_TRANSFER", "OTHER"])
      .describe("Payment method"),
    amount: z
      .object({ currency_code: z.string(), value: z.string() })
      .optional()
      .describe("Amount paid"),
    note: z.string().optional().describe("Payment note"),
  },
  async ({ invoice_id, payment_date, method, amount, note }) => {
    const body: any = { payment_date, method };
    if (amount) body.amount = amount;
    if (note) body.note = note;
    const result = await paypalRequest(
      "POST",
      `/v2/invoicing/invoices/${invoice_id}/payments`,
      body
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ── Subscriptions ─────────────────────────────────────────────────────────────

server.tool(
  "create_plan",
  "Create a PayPal subscription billing plan",
  {
    product_id: z.string().describe("PayPal product ID"),
    name: z.string().describe("Plan name"),
    billing_cycles: z.array(
      z.object({
        frequency: z.object({
          interval_unit: z.enum(["DAY", "WEEK", "MONTH", "YEAR"]),
          interval_count: z.number(),
        }),
        tenure_type: z.enum(["TRIAL", "REGULAR"]),
        sequence: z.number(),
        total_cycles: z.number().optional(),
        pricing_scheme: z.object({
          fixed_price: z.object({ value: z.string(), currency_code: z.string() }),
        }),
      })
    ).describe("Billing cycles"),
    payment_preferences: z
      .object({
        auto_bill_outstanding: z.boolean().optional(),
        setup_fee: z
          .object({ value: z.string(), currency_code: z.string() })
          .optional(),
        payment_failure_threshold: z.number().optional(),
      })
      .optional(),
  },
  async ({ product_id, name, billing_cycles, payment_preferences }) => {
    const body: any = { product_id, name, billing_cycles };
    if (payment_preferences) body.payment_preferences = payment_preferences;
    const result = await paypalRequest(
      "POST",
      "/v1/billing/plans",
      body
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "create_subscription",
  "Create a PayPal subscription",
  {
    plan_id: z.string().describe("Billing plan ID"),
    subscriber_email: z.string().optional().describe("Subscriber email"),
    subscriber_name: z
      .object({ given_name: z.string(), surname: z.string() })
      .optional()
      .describe("Subscriber name"),
    return_url: z.string().optional().describe("Return URL after approval"),
    cancel_url: z.string().optional().describe("Cancel URL"),
  },
  async ({ plan_id, subscriber_email, subscriber_name, return_url, cancel_url }) => {
    const body: any = { plan_id };
    if (subscriber_email || subscriber_name) {
      body.subscriber = {};
      if (subscriber_email) body.subscriber.email_address = subscriber_email;
      if (subscriber_name) body.subscriber.name = subscriber_name;
    }
    if (return_url || cancel_url) {
      body.application_context = {
        ...(return_url ? { return_url } : {}),
        ...(cancel_url ? { cancel_url } : {}),
      };
    }
    const result = await paypalRequest("POST", "/v1/billing/subscriptions", body);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_subscription",
  "Get details of a PayPal subscription",
  { subscription_id: z.string().describe("Subscription ID") },
  async ({ subscription_id }) => {
    const result = await paypalRequest(
      "GET",
      `/v1/billing/subscriptions/${subscription_id}`
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "cancel_subscription",
  "Cancel a PayPal subscription",
  {
    subscription_id: z.string().describe("Subscription ID"),
    reason: z.string().describe("Cancellation reason"),
  },
  async ({ subscription_id, reason }) => {
    const result = await paypalRequest(
      "POST",
      `/v1/billing/subscriptions/${subscription_id}/cancel`,
      { reason }
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "suspend_subscription",
  "Suspend a PayPal subscription",
  {
    subscription_id: z.string().describe("Subscription ID"),
    reason: z.string().describe("Suspension reason"),
  },
  async ({ subscription_id, reason }) => {
    const result = await paypalRequest(
      "POST",
      `/v1/billing/subscriptions/${subscription_id}/suspend`,
      { reason }
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ── Payouts ───────────────────────────────────────────────────────────────────

server.tool(
  "create_payout",
  "Create a PayPal payout to one or more recipients",
  {
    sender_batch_id: z.string().describe("Unique sender batch ID"),
    email_subject: z.string().optional().describe("Subject line for payout email"),
    items: z.array(
      z.object({
        recipient_type: z.enum(["EMAIL", "PHONE", "PAYPAL_ID"]).default("EMAIL"),
        amount: z.object({ value: z.string(), currency: z.string() }),
        receiver: z.string().describe("Recipient email, phone, or PayPal ID"),
        note: z.string().optional(),
        sender_item_id: z.string().optional(),
      })
    ).describe("Payout items"),
  },
  async ({ sender_batch_id, email_subject, items }) => {
    const body: any = {
      sender_batch_header: {
        sender_batch_id,
        ...(email_subject ? { email_subject } : {}),
      },
      items,
    };
    const result = await paypalRequest("POST", "/v1/payments/payouts", body);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_payout",
  "Get details of a PayPal payout batch",
  { payout_batch_id: z.string().describe("Payout batch ID") },
  async ({ payout_batch_id }) => {
    const result = await paypalRequest(
      "GET",
      `/v1/payments/payouts/${payout_batch_id}`
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_payout_item_details",
  "Get details of a specific payout item",
  { payout_item_id: z.string().describe("Payout item ID") },
  async ({ payout_item_id }) => {
    const result = await paypalRequest(
      "GET",
      `/v1/payments/payouts-item/${payout_item_id}`
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "cancel_payout_item",
  "Cancel an unclaimed PayPal payout item",
  { payout_item_id: z.string().describe("Payout item ID to cancel") },
  async ({ payout_item_id }) => {
    const result = await paypalRequest(
      "POST",
      `/v1/payments/payouts-item/${payout_item_id}/cancel`
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ── Disputes ──────────────────────────────────────────────────────────────────

server.tool(
  "list_disputes",
  "List PayPal disputes",
  {
    start_time: z.string().optional().describe("Filter disputes from this time (ISO 8601)"),
    dispute_state: z
      .string()
      .optional()
      .describe("Filter by state, e.g. UNDER_REVIEW, WAITING_FOR_BUYER_RESPONSE"),
    page_size: z.number().optional().describe("Results per page (max 50)"),
    next_page_token: z.string().optional().describe("Pagination token"),
  },
  async ({ start_time, dispute_state, page_size, next_page_token }) => {
    const params = new URLSearchParams();
    if (start_time) params.set("start_time", start_time);
    if (dispute_state) params.set("dispute_state", dispute_state);
    if (page_size) params.set("page_size", String(page_size));
    if (next_page_token) params.set("next_page_token", next_page_token);
    const query = params.toString() ? `?${params.toString()}` : "";
    const result = await paypalRequest(
      "GET",
      `/v1/customer/disputes${query}`
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_dispute",
  "Get details of a PayPal dispute",
  { dispute_id: z.string().describe("Dispute ID") },
  async ({ dispute_id }) => {
    const result = await paypalRequest(
      "GET",
      `/v1/customer/disputes/${dispute_id}`
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "accept_dispute_claim",
  "Accept a dispute claim (concede in buyer's favor)",
  {
    dispute_id: z.string().describe("Dispute ID"),
    note: z.string().optional().describe("Optional note about acceptance"),
  },
  async ({ dispute_id, note }) => {
    const body: any = {};
    if (note) body.note = note;
    const result = await paypalRequest(
      "POST",
      `/v1/customer/disputes/${dispute_id}/accept-claim`,
      body
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ── Reporting ─────────────────────────────────────────────────────────────────

server.tool(
  "get_transaction_list",
  "Get a list of PayPal transactions for reporting",
  {
    start_date: z.string().describe("Start date (ISO 8601 format)"),
    end_date: z.string().describe("End date (ISO 8601 format)"),
    transaction_status: z
      .string()
      .optional()
      .describe("Filter by status: S (success), P (pending), V (reversed)"),
    page_size: z.number().optional().describe("Results per page (max 500)"),
    page: z.number().optional().describe("Page number"),
  },
  async ({ start_date, end_date, transaction_status, page_size, page }) => {
    const params = new URLSearchParams({ start_date, end_date });
    if (transaction_status) params.set("transaction_status", transaction_status);
    if (page_size) params.set("page_size", String(page_size));
    if (page) params.set("page", String(page));
    const result = await paypalRequest(
      "GET",
      `/v1/reporting/transactions?${params.toString()}`
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_balance",
  "Get current PayPal account balance",
  {
    currency_code: z.string().optional().describe("Filter by currency code"),
  },
  async ({ currency_code }) => {
    const params = currency_code
      ? new URLSearchParams({ currency_code })
      : null;
    const query = params ? `?${params.toString()}` : "";
    const result = await paypalRequest(
      "GET",
      `/v1/reporting/balances${query}`
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_account_info",
  "Get PayPal account information",
  {},
  async () => {
    const result = await paypalRequest(
      "GET",
      "/v1/identity/oauth2/userinfo?schema=paypalv1.1"
    );
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ── Express + MCP transport ──────────────────────────────────────────────────

const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", server: "paypal-complete", version: "1.0.0" });
});

app.post("/mcp", async (req, res) => {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

app.get("/mcp", async (req, res) => {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  await server.connect(transport);
  await transport.handleRequest(req, res);
});

app.delete("/mcp", async (req, res) => {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  await server.connect(transport);
  await transport.handleRequest(req, res);
});

app.listen(PORT, () => {
  console.log(`paypal-complete MCP server running on port ${PORT}`);
});
