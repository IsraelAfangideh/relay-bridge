// scripts/demo.js — offline proof that the relay pipeline works.
//
// Seeds two linked participants (one on WhatsApp, one on SMS), simulates an
// inbound message, and prints the review queue. No real credentials needed —
// the default policy holds the message, so nothing is actually sent.
//
//   node scripts/demo.js

import { db, findParticipantByAddress, getPendingMessages } from '../src/db.js';
import { handleInbound } from '../src/relay.js';
import { reviewPolicy } from '../src/moderation.js';

// --- Part 1: the policy in isolation (pure, no network, no DB) ---------------
console.log('Policy decisions on sample messages:\n');
const samples = [
  'Hey, are we still on for tomorrow?',
  'Call me at 555-867-5309.',
  'Email me at jane@example.com',
  'Check this out: https://example.com/photos',
  "Let's just chat on WhatsApp instead",
  'Sounds good, see you then!',
];
console.table(
  samples.map((text) => {
    const d = reviewPolicy({ text, sender: {}, recipient: {} });
    return { message: text, decision: d.hold ? 'HOLD' : 'send', reason: d.reason ?? '' };
  })
);


// Fresh demo data each run.
db.prepare('DELETE FROM messages').run();
db.prepare('DELETE FROM threads').run();
db.prepare('DELETE FROM participants').run();

db.prepare(
  `INSERT INTO participants (channel, real_address, alias, display_name) VALUES (?, ?, ?, ?)`
).run('sms', '+15551110000', 'Blue Falcon', 'Real person A');
db.prepare(
  `INSERT INTO participants (channel, real_address, alias, display_name) VALUES (?, ?, ?, ?)`
).run('whatsapp', '15552220000', 'Red Fox', 'Real person B');

const a = findParticipantByAddress('sms', '+15551110000');
const b = findParticipantByAddress('whatsapp', '15552220000');
db.prepare(`INSERT INTO threads (participant_a, participant_b) VALUES (?, ?)`).run(a.id, b.id);

console.log('Simulating: Blue Falcon (SMS) texts the relay...');
const result = await handleInbound({
  channel: 'sms',
  from: '+15551110000',
  text: 'Hey, are we still on for tomorrow? Call me at 555-867-5309.',
});

console.log('Relay result:', result.held ? 'HELD for review' : 'sent through');
console.log('\nReview queue:');
console.table(
  getPendingMessages().map((m) => ({ id: m.id, from: m.from_id, to: m.to_id, body: m.body, status: m.status }))
);
