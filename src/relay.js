// relay.js — the orchestrator.
//
// Inbound message → identify sender → find who they're allowed to reach →
// ask the moderation policy whether to hold → store it → deliver if cleared.
//
// Everything network-specific lives in channels.js; everything storage-specific
// lives in db.js; the *judgement* of what to hold lives in moderation.js.

import {
  findParticipantByAddress,
  findCounterpart,
  insertMessage,
  updateMessage,
  getParticipant,
} from './db.js';
import { send } from './channels.js';
import { reviewPolicy } from './moderation.js';

// What the recipient actually sees. The relay shares one number per channel, so
// we prefix the sender's *alias* — never their real address — to keep threads
// legible without leaking identity.
function formatForDelivery(senderAlias, body) {
  return `${senderAlias}: ${body}`;
}

export async function handleInbound({ channel, from, text }) {
  const sender = findParticipantByAddress(channel, from);
  if (!sender) {
    console.warn(`[relay] message from unknown ${channel} address — ignoring`);
    return { ignored: 'unknown_sender' };
  }

  const link = findCounterpart(sender.id);
  if (!link) {
    console.warn(`[relay] ${sender.alias} has no connected counterpart — ignoring`);
    return { ignored: 'no_thread' };
  }
  const { thread, counterpart } = link;

  // The decision that defines this app: hold for review, or pass straight through?
  const decision = reviewPolicy({ text, sender, recipient: counterpart });

  const message = insertMessage({
    threadId: thread.id,
    fromId: sender.id,
    toId: counterpart.id,
    originalBody: text,
    body: text,
    status: decision.hold ? 'pending' : 'approved',
  });

  if (decision.hold) {
    console.log(`[relay] message #${message.id} HELD for review — ${decision.reason ?? ''}`);
    return { held: true, message };
  }

  await deliverMessage(message.id);
  return { held: false, message };
}

// Send an approved message on to its recipient and record the outcome.
export async function deliverMessage(messageId) {
  const message = updateMessage(messageId, { status: 'approved', reviewed_at: nowIso() });
  const sender = getParticipant(message.from_id);
  const recipient = getParticipant(message.to_id);

  try {
    await send(recipient.channel, recipient.real_address, formatForDelivery(sender.alias, message.body));
    return updateMessage(messageId, { status: 'delivered', delivered_at: nowIso() });
  } catch (err) {
    console.error(`[relay] delivery of #${messageId} failed:`, err.message);
    return updateMessage(messageId, { status: 'failed' });
  }
}

function nowIso() {
  return new Date().toISOString();
}
