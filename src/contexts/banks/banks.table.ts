/** Bank accounts, the shared list of categories/concepts, and movements (done or still pending). */
export const CREATE_BANKS_TABLES_SQL = `
  CREATE TABLE IF NOT EXISTS bank_accounts (
    id serial PRIMARY KEY,
    code varchar(30) NOT NULL UNIQUE,
    name varchar(100) NOT NULL,
    kind varchar(10) NOT NULL,
    currency varchar(3) NOT NULL,
    "openingBalance" numeric(14,2) NOT NULL DEFAULT 0,
    "openingDate" date NOT NULL,
    share numeric(5,2),
    position int NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS bank_categories (
    id serial PRIMARY KEY,
    name varchar(60) NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS "UQ_bank_categories_name" ON bank_categories (lower(name));
  CREATE TABLE IF NOT EXISTS bank_concepts (
    id serial PRIMARY KEY,
    "categoryId" int NOT NULL REFERENCES bank_categories(id),
    name varchar(60) NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS "UQ_bank_concepts_name" ON bank_concepts ("categoryId", lower(name));
  CREATE TABLE IF NOT EXISTS bank_movements (
    id serial PRIMARY KEY,
    "accountId" int NOT NULL REFERENCES bank_accounts(id),
    "conceptId" int NOT NULL REFERENCES bank_concepts(id),
    status varchar(10) NOT NULL,
    direction varchar(7) NOT NULL,
    date date,
    "dueDate" date,
    operation varchar(60),
    detail varchar(200),
    voucher varchar(60),
    amount numeric(14,2) NOT NULL CHECK (amount > 0),
    "amountUyu" numeric(14,2),
    "exchangeRate" numeric(10,4),
    "parentId" int REFERENCES bank_movements(id) ON DELETE CASCADE,
    "collectionId" int,
    profit numeric(14,2),
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    CHECK (status <> 'realizado' OR date IS NOT NULL),
    CHECK (status <> 'pendiente' OR "dueDate" IS NOT NULL)
  );
  CREATE INDEX IF NOT EXISTS "IDX_bank_movements_account" ON bank_movements ("accountId", status, date);
  CREATE INDEX IF NOT EXISTS "IDX_bank_movements_parent" ON bank_movements ("parentId");
  CREATE UNIQUE INDEX IF NOT EXISTS "UQ_bank_movements_collection" ON bank_movements ("collectionId");
`;

/** "share" is the % of every company payment or collection that goes to a personal account.
 * Opening balances given by the owner on 2026-12-30; later changes are made from the app. */
const OPENING_DATE = "2026-12-30";
export const BANK_ACCOUNTS_SEED: Array<
  [
    code: string,
    name: string,
    kind: string,
    currency: string,
    balance: number,
    date: string,
    share: number | null,
  ]
> = [
  [
    "nc-usd",
    "CUENTA USD - NC GROUP SAS",
    "empresa",
    "USD",
    6306,
    OPENING_DATE,
    null,
  ],
  [
    "nc-uyu",
    "CUENTA PESOS - NC GROUP SAS",
    "empresa",
    "UYU",
    7644,
    OPENING_DATE,
    null,
  ],
  [
    "nicolas-cornalino",
    "CUENTA NICOLAS CORNALINO",
    "personal",
    "USD",
    6202.96,
    OPENING_DATE,
    33,
  ],
  [
    "gaston-mariottini",
    "CUENTA GASTON MARIOTTINI",
    "personal",
    "USD",
    25.5,
    OPENING_DATE,
    23,
  ],
  [
    "nicolas-mariottini",
    "CUENTA NICOLAS MARIOTTINI",
    "personal",
    "USD",
    -54.58,
    OPENING_DATE,
    19,
  ],
];

export const BANK_CATEGORIES_SEED: Array<
  [category: string, concepts: string[]]
> = [
  [
    "Importaciones",
    ["Despachante", "Tributos de aduana", "Flete internacional"],
  ],
  ["Proveedores", ["Compra de mercadería", "Anticipo"]],
  ["Impuestos", ["DGI", "BPS"]],
  ["Gastos bancarios", ["Comisión", "Mantenimiento de cuenta"]],
  ["Vehículos", ["Combustible", "Peajes", "Reparaciones"]],
  ["Oficina y servicios", ["Alquiler", "Internet y teléfono", "Contador"]],
  ["Retiros de socios", ["Retiro"]],
  ["Cobros", ["Cobro a cliente"]],
  ["Transferencias", ["Entre cuentas"]],
];
