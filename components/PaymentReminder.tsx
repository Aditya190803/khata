"use client";

import { useState } from "react";
import { Copy } from "runeicons-react/icons/Copy";
import { Mail } from "runeicons-react/icons/Mail";
import { MessageCircle } from "runeicons-react/icons/MessageCircle";
import { mailtoHref, normalizeWhatsAppPhone, sanitizeEmail, whatsappHref } from "@/lib/reminders";

export function PaymentReminder({
  initialSubject,
  initialBody,
  phone,
  email,
}: {
  initialSubject: string;
  initialBody: string;
  phone?: string;
  email?: string;
}) {
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);
  const [copied, setCopied] = useState(false);

  const validPhone = normalizeWhatsAppPhone(phone);
  const validEmail = sanitizeEmail(email);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable without HTTPS; the text box can still be copied manually.
    }
  };

  return (
    <section className="block no-print">
      <h2>Payment reminder</h2>
      <p className="sub">
        Edit the message if needed, then copy it or open WhatsApp or email. Nothing is sent automatically.
        {!validPhone && !validEmail && " No phone or email in Tally; choose the contact when the app opens."}
      </p>

      <div style={{ display: "grid", gap: "12px", marginTop: "12px", maxWidth: "68ch" }}>
        <div className="field">
          <label htmlFor="reminder-subject">Email subject</label>
          <input
            id="reminder-subject"
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="reminder-body">Message</label>
          <textarea
            id="reminder-body"
            rows={10}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            style={{
              width: "100%",
              padding: "10px 12px",
              border: "1px solid var(--field)",
              borderRadius: "var(--radius)",
              background: "var(--surface)",
              color: "var(--ink)",
              font: "inherit",
            }}
          />
        </div>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <button type="button" className="button" onClick={copy} aria-live="polite">
            <Copy size={15} /> {copied ? "Copied" : "Copy"}
          </button>
          <a
            className="button"
            href={whatsappHref(body, phone)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={15} /> Open in WhatsApp
          </a>
          <a className="button" href={mailtoHref(subject, body, email)}>
            <Mail size={15} /> Open in email
          </a>
        </div>
      </div>
    </section>
  );
}
