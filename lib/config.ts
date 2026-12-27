import type { Books } from "./types.ts";
import { usesAgencyDefaults } from "./words.ts";

// How the dashboard reads the business's books. Every value can be overridden
// with an environment variable, because each CA names things a little differently.

const list = (value: string | undefined, fallback: string[]) => {
  const parsed = value
    ? value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  return parsed.length > 0 ? parsed : fallback;
};

const positiveInt = (value: string | undefined, fallback: number) => {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export type ResolvedBookConfig = {
  customerGroups: string[];
  supplierGroups: string[];
  bankGroups: string[];
  defaultCustomerCreditDays: number;
  defaultSupplierCreditDays: number;
  dataDir: string;
};

/**
 * Resolve group and credit-day settings for a given set of books.
 * - Explicit SUPPLIER_GROUPS / CUSTOMER_GROUPS win over legacy INFLUENCER_GROUPS / CLIENT_GROUPS.
 * - When no payable group env var is set and the books contain an "Influencers" group,
 *   count only "Influencers" so existing agency setups work unchanged.
 * - Otherwise default to Tally's standard "Sundry Debtors" and "Sundry Creditors".
 */
export function resolveBookConfig(
  books: Pick<Books, "ledgers">,
  env: Record<string, string | undefined> = process.env,
): ResolvedBookConfig {
  const customerRaw = env.CUSTOMER_GROUPS?.trim() || env.CLIENT_GROUPS?.trim();
  const supplierRaw = env.SUPPLIER_GROUPS?.trim() || env.INFLUENCER_GROUPS?.trim();
  const defaultSupplierGroups = usesAgencyDefaults(books, env) ? ["Influencers"] : ["Sundry Creditors"];

  return {
    customerGroups: list(customerRaw, ["Sundry Debtors"]),
    supplierGroups: list(supplierRaw, defaultSupplierGroups),
    bankGroups: list(env.BANK_GROUPS, ["Bank Accounts", "Cash-in-Hand"]),
    defaultCustomerCreditDays: positiveInt(env.CUSTOMER_CREDIT_DAYS ?? env.CLIENT_CREDIT_DAYS, 30),
    defaultSupplierCreditDays: positiveInt(env.SUPPLIER_CREDIT_DAYS ?? env.INFLUENCER_CREDIT_DAYS, 15),
    dataDir: env.DATA_DIR ?? "data",
  };
}

export const config = {
  /** Ledger groups that hold customers / clients. */
  clientGroups: list(process.env.CUSTOMER_GROUPS ?? process.env.CLIENT_GROUPS, ["Sundry Debtors"]),
  /** Ledger groups that hold suppliers / influencers. */
  supplierGroups: list(process.env.SUPPLIER_GROUPS ?? process.env.INFLUENCER_GROUPS, ["Sundry Creditors"]),
  /** Ledger groups for bank and cash. */
  bankGroups: list(process.env.BANK_GROUPS, ["Bank Accounts", "Cash-in-Hand"]),
  /** Used only when bills are worked out from vouchers. */
  defaultClientCreditDays: positiveInt(process.env.CUSTOMER_CREDIT_DAYS ?? process.env.CLIENT_CREDIT_DAYS, 30),
  defaultSupplierCreditDays: positiveInt(process.env.SUPPLIER_CREDIT_DAYS ?? process.env.INFLUENCER_CREDIT_DAYS, 15),
  /** Where synced data is kept. */
  dataDir: process.env.DATA_DIR ?? "data",
};
