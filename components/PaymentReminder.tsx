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
        Change the wording if you like. Nothing is sent until you send it yourself.
        {!validPhone && !validEmail && " Tally has no phone or email for them, so you pick the contact."}
      </p>

      <div className="reminder">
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
            rows={initialBody.split("\n").length + 1}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>

        <div className="actions">
          <a className="button small" href={whatsappHref(body, phone)} target="_blank" rel="noopener noreferrer">
            <MessageCircle size={15} /> Open in WhatsApp
          </a>
          <a className="button quiet" href={mailtoHref(subject, body, email)}>
            <Mail size={15} /> Open in email
          </a>
          <button type="button" className="button quiet" onClick={copy} aria-live="polite">
            <Copy size={15} /> {copied ? "Copied" : "Copy message"}
          </button>
        </div>
      </div>
    </section>
  );
}
