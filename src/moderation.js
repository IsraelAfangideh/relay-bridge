// moderation.js — THE decision that makes this app yours.
//
// Every inbound message passes through reviewPolicy() before it can be delivered.
// Return { hold: true } to park it in the review queue for a human to proofread,
// or { hold: false } to let it fly straight through.
//
// This is a business-logic decision with no single right answer — which is
// exactly why it's yours to make. A few directions you might take it:
//
//   • Hold EVERYTHING (safest, most work):        return { hold: true };
//   • Hold nothing (pure relay, no proofreading):  return { hold: false };
//   • Hold only messages that look risky — links, phone numbers, money talk,
//     profanity, unusually long messages, first contact in a thread, etc.
//   • Hold based on WHO is sending (e.g. trust some participants, review others).
//
// Trade-off to weigh: holding everything guarantees nothing embarrassing goes
// out, but adds latency and manual work to every single message. Holding
// selectively keeps the system fast but means you must define "risky" well —
// and anything you don't catch goes out unreviewed.

/**
 * Decide whether an inbound message should be held for human review.
 *
 * @param {object}  args
 * @param {string}  args.text       - the raw message body the sender wrote
 * @param {object}  args.sender     - participant row: { id, channel, alias, ... }
 * @param {object}  args.recipient  - participant row for who it's headed to
 * @returns {{ hold: boolean, reason?: string }}
 */
export function reviewPolicy({ text, sender, recipient }) {
  // Identity-leak patterns. If any matches, the message could expose a real
  // contact detail and undo the masking — so we hold it for a human.
  const LEAK_RULES = [
    { test: /\b(?:\+?\d[\s.-]?){7,}\b/, reason: 'looks like a phone number' },
    { test: /[^\s@]+@[^\s@]+\.[^\s@]+/, reason: 'looks like an email address' },
    { test: /\b(?:https?:\/\/|www\.)\S+/i, reason: 'contains a link' },
    { test: /\b(whatsapp|signal|telegram|insta(gram)?|snap(chat)?)\b/i, reason: 'mentions another platform' },
  ];

  for (const rule of LEAK_RULES) {
    if (rule.test.test(text)) return { hold: true, reason: rule.reason };
  }

  // Nothing risky detected — ordinary chatter passes straight through.
  return { hold: false };
}
