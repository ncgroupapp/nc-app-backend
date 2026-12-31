/**
 * Purchase orders found in the connected mailboxes, waiting for someone to confirm them.
 * Nothing here is an order yet: confirming one creates it in purchase_orders.
 */
export const CREATE_PURCHASE_ORDER_INBOX_TABLES_SQL = `
  CREATE TABLE IF NOT EXISTS "purchase_order_inbox" (
    "id" SERIAL PRIMARY KEY,
    "status" character varying(20) NOT NULL DEFAULT 'pendiente',
    "receivedAt" TIMESTAMP WITH TIME ZONE NOT NULL,
    "fromName" character varying(255),
    "fromEmail" character varying(255),
    "subject" character varying(998),
    "readable" boolean NOT NULL,
    "parsed" jsonb NOT NULL,
    "fileName" character varying(255) NOT NULL,
    "fileSize" integer NOT NULL,
    "fileHash" character varying(32) NOT NULL UNIQUE,
    "fileData" bytea NOT NULL,
    "purchaseOrderId" integer NULL REFERENCES "purchase_orders"("id") ON DELETE SET NULL,
    "createdAt" TIMESTAMP NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS "IDX_purchase_order_inbox_status" ON "purchase_order_inbox" ("status");
  CREATE TABLE IF NOT EXISTS "purchase_order_inbox_mails" (
    "mailAccountId" integer NOT NULL,
    "gmailMessageId" character varying(100) NOT NULL,
    "done" boolean NOT NULL DEFAULT false,
    "attempts" integer NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
    PRIMARY KEY ("mailAccountId", "gmailMessageId")
  );
`;
