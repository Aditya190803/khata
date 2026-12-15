// How the dashboard reads the agency's books. Every value can be overridden
// with an environment variable, because each CA names things a little differently.

const list = (value: string | undefined, fallback: string[]) =>
  value ? value.split(",").map((s) => s.trim()).filter(Boolean) : fallback;

export const config = {
  /** Ledger groups that hold brands / clients. */
  clientGroups: list(process.env.CLIENT_GROUPS, ["Sundry Debtors"]),
  /** Ledger groups that hold influencers. Ask the CA to make one under Sundry Creditors. */
  influencerGroups: list(process.env.INFLUENCER_GROUPS, ["Influencers"]),
  /** Ledger groups for bank and cash. */
  bankGroups: list(process.env.BANK_GROUPS, ["Bank Accounts", "Cash-in-Hand"]),
  /** Used only when bills are worked out from vouchers. */
  defaultClientCreditDays: Number(process.env.CLIENT_CREDIT_DAYS ?? 30),
  defaultInfluencerCreditDays: Number(process.env.INFLUENCER_CREDIT_DAYS ?? 15),
  /** Where synced data is kept. */
  dataDir: process.env.DATA_DIR ?? "data",
};

// Voucher types are matched by name, so "Sales GST" or "Receipt (Bank)" still count.
export const voucherKinds = {
  invoice: /sales/i,
  receipt: /receipt/i,
  creditNote: /credit\s*note/i,
  bill: /purchase|journal/i,
  payment: /payment/i,
  debitNote: /debit\s*note/i,
};
