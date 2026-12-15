// The JSON shape agent/tally_sync.py pushes to /api/tally/sync.

export type Ledger = {
  name: string;
  group: string;
  /** Tally's sign: negative = debit (they owe us), positive = credit (we owe them). */
  closing_balance: number;
};

export type Voucher = {
  guid: string;
  alter_id?: string;
  date: string | null; // YYYY-MM-DD
  type: string; // Tally voucher type name, e.g. "Sales", "Receipt", "Payment"
  number: string;
  party: string;
  amount: number;
  narration?: string;
};

export type Bill = {
  kind: "receivable" | "payable";
  party: string;
  ref: string;
  date: string | null;
  due_date: string | null;
  pending: number;
  overdue_days?: number;
};

export type SyncPayload = {
  company: string;
  synced_at: string;
  period?: { from: string; to: string };
  ledgers: Ledger[];
  vouchers: Voucher[];
  /** Open bills from Tally's Bills Receivable / Bills Payable. Optional: worked out from vouchers if missing. */
  bills?: Bill[];
};

export type Books = {
  company: string;
  syncedAt: string;
  isSample: boolean;
  ledgers: Ledger[];
  vouchers: Voucher[];
  bills: Bill[] | null;
};
