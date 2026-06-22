// server.js — the public surface.
//
// Two kinds of routes:
//   /webhooks/*  — where WhatsApp and Twilio POST incoming messages
//   /admin/*     — where you (the human) review the hold queue
//
// Keep the admin routes behind real auth before this ever faces the internet;
// for local development they're open.

import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  parseWhatsAppWebhook,
  parseTwilioWebhook,
} from './channels.js';
import { handleInbound, deliverMessage } from './relay.js';
import { getPendingMessages, getMessage, updateMessage } from './db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: false })); // Twilio posts form-encoded

// Serve the review dashboard (public/admin.html) at /admin.html.
app.use(express.static(join(__dirname, '..', 'public')));

// --- Inbound webhooks ---------------------------------------------------------

// WhatsApp requires a one-time GET verification handshake when you register the webhook.
app.get('/webhooks/whatsapp', (req, res) => {
  if (req.query['hub.verify_token'] === process.env.WHATSAPP_VERIFY_TOKEN) {
    return res.send(req.query['hub.challenge']);
  }
  res.sendStatus(403);
});

app.post('/webhooks/whatsapp', async (req, res) => {
  const inbound = parseWhatsAppWebhook(req.body);
  if (inbound) await handleInbound(inbound);
  res.sendStatus(200); // always 200 quickly, or Meta retries and disables the webhook
});

app.post('/webhooks/sms', async (req, res) => {
  const inbound = parseTwilioWebhook(req.body);
  if (inbound) await handleInbound(inbound);
  res.type('text/xml').send('<Response></Response>'); // empty TwiML = "no auto-reply"
});

// --- Admin review API ---------------------------------------------------------

app.get('/admin/queue', (_req, res) => {
  res.json(getPendingMessages());
});

// Approve as-is, or with an edited body the reviewer typed in.
app.post('/admin/messages/:id/approve', async (req, res) => {
  const message = getMessage(Number(req.params.id));
  if (!message || message.status !== 'pending') return res.sendStatus(404);
  if (typeof req.body.body === 'string') updateMessage(message.id, { body: req.body.body });
  const delivered = await deliverMessage(message.id);
  res.json(delivered);
});

app.post('/admin/messages/:id/reject', (req, res) => {
  const message = getMessage(Number(req.params.id));
  if (!message || message.status !== 'pending') return res.sendStatus(404);
  res.json(updateMessage(message.id, { status: 'rejected', reviewed_at: new Date().toISOString() }));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`[relay] listening on http://localhost:${PORT}`));
