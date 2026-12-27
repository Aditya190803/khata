// General Tally business support, agency auto-detection, overrides, and redirects. Run: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildReport, partyDetail } from "../lib/analytics.ts";
import { resolveBookConfig } from "../lib/config.ts";
import { buildCostCentreReport } from "../lib/cost-centres.ts";
import { redirectWithQuery } from "../lib/redirect.ts";
import { indefinite, resolveWords } from "../lib/words.ts";

const sampleAgency = { ...JSON.parse(readFileSync("tests/fixtures/agency.json", "utf8")), isSample: true };
const generalFixture = { ...JSON.parse(readFileSync("tests/fixtures/general-business.json", "utf8")), isSample: false };

test("general business books default to Sundry Creditors and customer/supplier/cost centre words", () => {
  const report = buildReport(generalFixture, undefined, {});
  assert.equal(report.words.isAgency, false);
  assert.equal(report.words.customer, "customer");
  assert.equal(report.words.customers, "customers");
  assert.equal(report.words.supplier, "supplier");
  assert.equal(report.words.suppliers, "suppliers");
  assert.equal(report.words.costCentre, "cost centre");
  assert.equal(report.words.costCentres, "cost centres");

  // Totals must agree with Tally's closing balances (zero mismatched ledgers).
  assert.deepEqual(report.mismatched, []);

  // Customers: Navrang Builders (75k open after 100k sales - 10k credit note - 15k receipt),
  // Kaveri Retail (-15k advance), Apex Trading Co (30k net receivable after 60k sale & 30k purchase).
  assert.equal(report.totals.toReceive, 105000);
  assert.equal(report.totals.advancesFromCustomers, 15000);

  // Credit note reduces customer net invoiced (100k - 10k + 60k = 150k).
  assert.equal(report.totals.invoicedFY, 150000);

  // Suppliers under Sundry Creditors + subgroup Raw Material Suppliers:
  // Bharat Steel Mills (55k open after 80k purchase - 10k debit note - 5k TDS - 10k payment),
  // Shakti Logistics (-12k advance).
  assert.equal(report.totals.toPay, 55000);
  assert.equal(report.totals.advancesToSuppliers, 12000);
  // Debit note reduces net supplier billed (80k - 10k = 70k).
  assert.equal(report.totals.supplierBilledFY, 70000);

  // Dual-role party (Sales + Purchase on Apex Trading Co) reconciles cleanly to closing balance.
  const apex = partyDetail(generalFixture, "Apex Trading Co", {});
  assert.ok(apex);
  assert.equal(apex.row.outstanding, 30000);
  assert.equal(apex.lines[0].balance, 30000);

  // Cost centre report uses general words ("cost centre").
  const cc = buildCostCentreReport(generalFixture, {});
  assert.equal(cc.words.costCentre, "cost centre");
  assert.equal(cc.rows.length, 1);
  assert.equal(cc.rows[0].name, "Pune Warehouse");
  assert.equal(cc.rows[0].revenue, 100000);
  assert.equal(cc.rows[0].cost, 80000);
  assert.equal(cc.rows[0].profit, 20000);
});

test("dual-group ledger in both CUSTOMER_GROUPS and SUPPLIER_GROUPS classifies by net balance without double-counting", () => {
  const env = {
    CUSTOMER_GROUPS: "Sundry Debtors,Trading Partners",
    SUPPLIER_GROUPS: "Sundry Creditors,Trading Partners",
  };
  const r = buildReport(generalFixture, undefined, env);
  // Apex Trading Co has closing_balance = -30000 (debit = owes us) -> customer only, not duplicated in suppliers.
  assert.ok(r.customers.some((c) => c.name === "Apex Trading Co"));
  assert.ok(!r.suppliers.some((s) => s.name === "Apex Trading Co"));
  assert.deepEqual(r.mismatched, []);
  assert.equal(r.totals.toReceive, 105000);
  assert.equal(r.totals.toPay, 55000);

  // Flipping Apex Trading Co to net credit (+20000) moves it to supplier side cleanly.
  const flipped = structuredClone(generalFixture);
  const apexLedger = flipped.ledgers.find((l) => l.name === "Apex Trading Co");
  apexLedger.closing_balance = 20000;
  flipped.vouchers.push({
    guid: "gb-flip",
    date: "2026-12-01",
    type: "Purchase",
    base_type: "Purchase",
    number: "PUR/299",
    entries: [
      { ledger: "Apex Trading Co", amount: 50000 },
      { ledger: "Steel Purchases", amount: -50000 },
    ],
  });
  const r2 = buildReport(flipped, undefined, env);
  assert.ok(!r2.customers.some((c) => c.name === "Apex Trading Co"));
  assert.ok(r2.suppliers.some((s) => s.name === "Apex Trading Co"));
  assert.deepEqual(r2.mismatched, []);
  assert.equal(r2.totals.toPay, 75000);
});

test("existing agency books (with Influencers group) auto-detect unchanged when no env overrides are set", () => {
  const report = buildReport(sampleAgency, undefined, {});
  assert.equal(report.words.isAgency, true);
  assert.equal(report.words.customer, "client");
  assert.equal(report.words.customers, "clients");
  assert.equal(report.words.supplier, "influencer");
  assert.equal(report.words.suppliers, "influencers");
  assert.equal(report.words.costCentre, "campaign");
  assert.equal(report.words.costCentres, "campaigns");

  // Only Influencers are counted, NOT ordinary Sundry Creditors (Studio Lightbox Rentals, CloudNine Hosting).
  assert.equal(report.suppliers.length, 12);
  assert.ok(!report.suppliers.some((s) => s.name === "Studio Lightbox Rentals"));
  assert.ok(!report.suppliers.some((s) => s.name === "CloudNine Hosting"));
  assert.deepEqual(report.mismatched, []);
});

test("explicit group, credit-day, and word env overrides always win (with legacy fallbacks)", () => {
  // Explicit SUPPLIER_GROUPS=Sundry Creditors overrides agency auto-detection on sample books.
  const allCreditors = buildReport(sampleAgency, undefined, { SUPPLIER_GROUPS: "Sundry Creditors" });
  assert.equal(allCreditors.words.isAgency, false);
  assert.equal(allCreditors.words.suppliers, "suppliers");
  assert.ok(allCreditors.suppliers.some((s) => s.name === "Studio Lightbox Rentals"));

  // Legacy INFLUENCER_GROUPS and CLIENT_GROUPS still work as fallbacks.
  const legacyCfg = resolveBookConfig(generalFixture, {
    CLIENT_GROUPS: "Retail Debtors",
    INFLUENCER_GROUPS: "Raw Material Suppliers",
    CLIENT_CREDIT_DAYS: "45",
    INFLUENCER_CREDIT_DAYS: "21",
  });
  assert.deepEqual(legacyCfg.customerGroups, ["Retail Debtors"]);
  assert.deepEqual(legacyCfg.supplierGroups, ["Raw Material Suppliers"]);
  assert.equal(legacyCfg.defaultCustomerCreditDays, 45);
  assert.equal(legacyCfg.defaultSupplierCreditDays, 21);

  // New SUPPLIER_* / CUSTOMER_* settings win over legacy INFLUENCER_* / CLIENT_* when both are set.
  const newWins = resolveBookConfig(generalFixture, {
    CUSTOMER_GROUPS: "Sundry Debtors",
    CLIENT_GROUPS: "Retail Debtors",
    SUPPLIER_GROUPS: "Sundry Creditors",
    INFLUENCER_GROUPS: "Raw Material Suppliers",
    CUSTOMER_CREDIT_DAYS: "60",
    CLIENT_CREDIT_DAYS: "45",
    SUPPLIER_CREDIT_DAYS: "7",
    INFLUENCER_CREDIT_DAYS: "21",
  });
  assert.deepEqual(newWins.customerGroups, ["Sundry Debtors"]);
  assert.deepEqual(newWins.supplierGroups, ["Sundry Creditors"]);
  assert.equal(newWins.defaultCustomerCreditDays, 60);
  assert.equal(newWins.defaultSupplierCreditDays, 7);

  // Word overrides always win, even on agency books.
  const customWords = resolveWords(sampleAgency, {
    CUSTOMER_LABEL: "distributor",
    SUPPLIER_LABEL: "factory",
    COST_CENTRE_LABEL: "branch",
  });
  assert.equal(customWords.customer, "distributor");
  assert.equal(customWords.customers, "distributors");
  assert.equal(customWords.supplier, "factory");
  assert.equal(customWords.suppliers, "factories");
  assert.equal(customWords.costCentre, "branch");
  assert.equal(customWords.costCentres, "branches");

  assert.equal(indefinite("influencer"), "an influencer");
  assert.equal(indefinite("supplier"), "a supplier");
  assert.equal(indefinite("cost centre"), "a cost centre");
});

test("redirectWithQuery preserves single and repeated query params", () => {
  assert.equal(redirectWithQuery("/customers", {}), "/customers");
  assert.equal(redirectWithQuery("/customers", { q: "acme", filter: "late" }), "/customers?q=acme&filter=late");
  assert.equal(redirectWithQuery("/suppliers", { tag: ["a", "b"] }), "/suppliers?tag=a&tag=b");
});
