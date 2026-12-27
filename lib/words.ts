import type { Books } from "./types.ts";

// Singular and plural names for the two sides of the books (receivable and payable)
// plus the cost-centre label. Defaults to general business terms ("customer"/"supplier",
// "cost centre"), switches automatically to agency terms ("client"/"influencer", "campaign")
// for existing agency books that have an "Influencers" group and no explicit group override,
// and lets environment variables override any word.

export type Words = {
  isAgency: boolean;
  customer: string;
  customers: string;
  Customer: string;
  Customers: string;
  supplier: string;
  suppliers: string;
  Supplier: string;
  Suppliers: string;
  costCentre: string;
  costCentres: string;
  CostCentre: string;
  CostCentres: string;
};

function cap(word: string): string {
  return word ? word[0].toUpperCase() + word.slice(1) : "";
}

function pluralize(singular: string): string {
  if (!singular) return "";
  if (/(?:s|x|z|ch|sh)$/i.test(singular)) return `${singular}es`;
  if (/[^aeiou]y$/i.test(singular)) return `${singular.slice(0, -1)}ies`;
  return `${singular}s`;
}

export function indefinite(word: string): string {
  return /^[aeiou]/i.test(word.trim()) ? `an ${word}` : `a ${word}`;
}

export function hasInfluencersGroup(books: Pick<Books, "ledgers">): boolean {
  return books.ledgers.some((l) => l.groups.some((g) => g.toLowerCase() === "influencers"));
}

export function usesAgencyDefaults(
  books: Pick<Books, "ledgers">,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const explicitGroup = Boolean(env.SUPPLIER_GROUPS?.trim() || env.INFLUENCER_GROUPS?.trim());
  return !explicitGroup && hasInfluencersGroup(books);
}

export function resolveWords(
  books: Pick<Books, "ledgers">,
  env: Record<string, string | undefined> = process.env,
): Words {
  const isAgency = usesAgencyDefaults(books, env);

  const defaultCustomer = isAgency ? "client" : "customer";
  const defaultCustomers = isAgency ? "clients" : "customers";
  const defaultSupplier = isAgency ? "influencer" : "supplier";
  const defaultSuppliers = isAgency ? "influencers" : "suppliers";
  const defaultCostCentre = isAgency ? "campaign" : "cost centre";
  const defaultCostCentres = isAgency ? "campaigns" : "cost centres";

  const customer = env.CUSTOMER_LABEL?.trim().toLowerCase() || defaultCustomer;
  const customers =
    env.CUSTOMERS_LABEL?.trim().toLowerCase() ||
    (env.CUSTOMER_LABEL?.trim() ? pluralize(customer) : defaultCustomers);

  const supplier = env.SUPPLIER_LABEL?.trim().toLowerCase() || defaultSupplier;
  const suppliers =
    env.SUPPLIERS_LABEL?.trim().toLowerCase() ||
    (env.SUPPLIER_LABEL?.trim() ? pluralize(supplier) : defaultSuppliers);

  const costCentre = env.COST_CENTRE_LABEL?.trim().toLowerCase() || defaultCostCentre;
  const costCentres =
    env.COST_CENTRES_LABEL?.trim().toLowerCase() ||
    (env.COST_CENTRE_LABEL?.trim() ? pluralize(costCentre) : defaultCostCentres);

  return {
    isAgency,
    customer,
    customers,
    Customer: cap(customer),
    Customers: cap(customers),
    supplier,
    suppliers,
    Supplier: cap(supplier),
    Suppliers: cap(suppliers),
    costCentre,
    costCentres,
    CostCentre: cap(costCentre),
    CostCentres: cap(costCentres),
  };
}

export const defaultGeneralWords: Words = resolveWords({ ledgers: [] }, {});
