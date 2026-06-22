// channels.js — adapters that hide the differences between networks.
//
// The relay core only ever calls `send(channel, toAddress, text)`. Whether that
// becomes a WhatsApp Cloud API call or a Twilio SMS call is decided here. Adding
// a third channel later (Telegram, etc.) means adding one entry to this file and
// nothing else changes.

const {
  WHATSAPP_TOKEN,
  WHATSAPP_PHONE_ID,
  TWILIO_ACCOUNT_SID,
  TWILIO_AUTH_TOKEN,
  TWILIO_FROM_NUMBER,
} = process.env;

// --- WhatsApp Business Cloud API ---------------------------------------------
async function sendWhatsApp(toAddress, text) {
  const res = await fetch(
    `https://graph.facebook.com/v20.0/${WHATSAPP_PHONE_ID}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: toAddress,
        type: 'text',
        text: { body: text },
      }),
    }
  );
  if (!res.ok) throw new Error(`WhatsApp send failed: ${res.status} ${await res.text()}`);
  return res.json();
}

// --- Twilio SMS ---------------------------------------------------------------
async function sendSms(toAddress, text) {
  const creds = Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString('base64');
  const form = new URLSearchParams({ To: toAddress, From: TWILIO_FROM_NUMBER, Body: text });
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${creds}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form,
    }
  );
  if (!res.ok) throw new Error(`SMS send failed: ${res.status} ${await res.text()}`);
  return res.json();
}

const SENDERS = { whatsapp: sendWhatsApp, sms: sendSms };

export async function send(channel, toAddress, text) {
  const sender = SENDERS[channel];
  if (!sender) throw new Error(`Unknown channel: ${channel}`);
  return sender(toAddress, text);
}

// --- Inbound parsing ----------------------------------------------------------
// Each provider POSTs a different webhook shape. These normalize them into the
// single shape the relay understands: { channel, from, text }.

export function parseWhatsAppWebhook(payload) {
  const msg = payload?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
  if (!msg || msg.type !== 'text') return null;
  return { channel: 'whatsapp', from: msg.from, text: msg.text.body };
}

export function parseTwilioWebhook(body) {
  if (!body?.From || !body?.Body) return null;
  return { channel: 'sms', from: body.From, text: body.Body };
}
