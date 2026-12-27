// The JSON shape agent/tally_sync.py pushes to /api/tally/sync.

export type Ledger = {
  name: string;
  /** The ledger's group, then each parent group up to the top. */
  groups: string[];
  /** Tally's sign: negative = debit (they owe us), positive = credit (we owe them). */
  opening_balance: number;
  closing_balance: number;
  /** Optional contact details read from Tally ledger master when present. */
  phone?: string;
  email?: string;
};

export type CostAllocation = {
  name: string;
  amount: number;
};

export type VoucherEntry = {
  ledger: string;
  amount: number;
  /** Optional Tally cost centre allocations on this ledger line. */
  cost_centres?: CostAllocation[];
};

export type Voucher = {
  guid: string;
  date: string; // YYYY-MM-DD
  type: string; // the agency's own name for it, e.g. "Tax Invoice"
  base_type: string; // Tally's built-in type behind it, e.g. "Sales"
  number: string;
  narration?: string;
  /** Every ledger the voucher touches. Same sign as ledger balances. */
  entries: VoucherEntry[];
};

export type Bill = {
  kind: "receivable" | "payable";
  party: string;
  ref: string;
  date: string | null;
  due_date: string | null;
  /** Positive when owed the usual way round, negative for an advance. */
  pending: number;
};

/** A complete picture of the period. Each push replaces the one before it. */
export type SyncPayload = {
  format: 2;
  company: string;
  synced_at: string; // with a UTC offset
  period: { from: string; to: string };
  ledgers: Ledger[];
  vouchers: Voucher[];
  /** Optional previous-year vouchers for year-on-year comparisons. Kept separate from vouchers. */
  prior_vouchers?: Voucher[];
  /** Open bills from Tally's Bills Receivable / Bills Payable, or null if they couldn't be read. */
  bills: Bill[] | null;
};

export type Books = SyncPayload & { isSample: boolean };
