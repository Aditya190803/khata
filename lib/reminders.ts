import { days, rupees, shortDate } from "./format.ts";

export type ReminderBill = {
  ref: string;
  date: string | null;
  due_date: string | null;
  pending: number;
  overdueDays: number;
};

export type ReminderDraft = {
  subject: string;
  body: string;
};

export function buildReminder({
  company,
  party,
  bills,
  totalOverdue,
}: {
  company: string;
  party: string;
  bills: ReminderBill[];
  totalOverdue: number;
}): ReminderDraft {
  const count = bills.length;
  const noun = count === 1 ? "invoice" : "invoices";
  const total = totalOverdue > 0 ? totalOverdue : bills.reduce((s, b) => s + b.pending, 0);
  const subject = `Payment reminder: ${count} overdue ${noun} (${rupees(total)}), ${company}`;

  const billLines = bills.map((b) => {
    const duePart = b.due_date ? `due ${shortDate(b.due_date)}, ${days(b.overdueDays)} late` : `${days(b.overdueDays)} late`;
    return `- ${b.ref || "Invoice"} (${duePart}): ${rupees(b.pending)}`;
  });

  const body = [
    `Hello ${party},`,
    "",
    `This is a polite reminder regarding the following overdue ${noun} with ${company}:`,
    "",
    ...billLines,
    "",
    `Total overdue: ${rupees(total)}`,
    "",
    "Please let us know when payment is scheduled, or share the payment reference if already settled.",
    "",
    "Thank you,",
    company,
  ].join("\n");

  return { subject, body };
}

/**
 * Normalize a phone number to international digits for wa.me links.
 * 10-digit Indian mobile numbers get country code 91; invalid/short numbers return null
 * so the user picks the contact inside WhatsApp.
 */
export function normalizeWhatsAppPhone(raw: string | undefined | null): string | null {
  if (!raw) return null;
  // Indian numbers are often written with a leading 0. Landlines have no WhatsApp.
  const digits = raw.replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10) return /^[6-9]/.test(digits) ? `91${digits}` : null;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

export function whatsappHref(body: string, phone?: string | null): string {
  const digits = normalizeWhatsAppPhone(phone);
  const base = digits ? `https://wa.me/${digits}` : "https://wa.me/";
  return `${base}?text=${encodeURIComponent(body)}`;
}

export function sanitizeEmail(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\s\r\n,<>]/.test(trimmed) || !trimmed.includes("@")) return null;
  return trimmed;
}

export function mailtoHref(subject: string, body: string, email?: string | null): string {
  const clean = sanitizeEmail(email);
  const target = clean ? encodeURIComponent(clean) : "";
  return `mailto:${target}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
