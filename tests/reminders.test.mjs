// Payment reminder draft, WhatsApp and mailto link helpers. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildReminder,
  mailtoHref,
  normalizeWhatsAppPhone,
  sanitizeEmail,
  whatsappHref,
} from "../lib/reminders.ts";

test("buildReminder lists late bills and total clearly", () => {
  const draft = buildReminder({
    company: "Saffron Street Media LLP",
    party: "Doodh Daily Foods LLP",
    bills: [
      { ref: "SSM/26-27/0012", date: "2026-08-10", due_date: "2026-09-09", pending: 150000, overdueDays: 97 },
      { ref: "SSM/26-27/0045", date: "2026-10-05", due_date: "2026-11-04", pending: 75000, overdueDays: 41 },
    ],
    totalOverdue: 225000,
  });

  assert.ok(draft.subject.includes("2 overdue invoices"));
  assert.ok(draft.subject.includes("2,25,000"));
  assert.ok(draft.body.includes("SSM/26-27/0012"));
  assert.ok(draft.body.includes("SSM/26-27/0045"));
  assert.ok(draft.body.includes("Total overdue: ₹2,25,000"));
  assert.ok(draft.body.includes("Saffron Street Media LLP"));
});

test("WhatsApp and mailto links use optional contact details safely and fall back cleanly", () => {
  assert.equal(normalizeWhatsAppPhone("98765 43210"), "919876543210");
  assert.equal(normalizeWhatsAppPhone("+91-98765-43210"), "919876543210");
  assert.equal(normalizeWhatsAppPhone("12345"), null);
  assert.equal(normalizeWhatsAppPhone(undefined), null);

  const waWithPhone = whatsappHref("Hello", "+91 98765 43210");
  assert.equal(waWithPhone, "https://wa.me/919876543210?text=Hello");

  const waWithoutPhone = whatsappHref("Hello", undefined);
  assert.equal(waWithoutPhone, "https://wa.me/?text=Hello");

  assert.equal(sanitizeEmail("accounts@example.com"), "accounts@example.com");
  assert.equal(sanitizeEmail("bad\nBcc:evil@example.com"), null);
  assert.equal(sanitizeEmail("not-an-email"), null);

  assert.equal(
    mailtoHref("Sub", "Body", "accounts@example.com"),
    "mailto:accounts%40example.com?subject=Sub&body=Body",
  );
  assert.equal(mailtoHref("Sub", "Body", undefined), "mailto:?subject=Sub&body=Body");
});

test("a leading 0 is dropped and landlines are left out of WhatsApp", () => {
  assert.equal(normalizeWhatsAppPhone("098200 00000"), "919820000000");
  assert.equal(normalizeWhatsAppPhone("022-2555 0100"), null);
});
