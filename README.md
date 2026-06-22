# Relay Bridge

A number-masking message relay with a **human review hold**. Two people on
different channels (WhatsApp ↔ SMS) can message each other through aliases —
and every message can be parked for proofreading before it's delivered.

```
Sender (real #) → webhook → identity map → HOLD queue → you proofread → deliver (aliased)
```

## Why a middle layer

- **Privacy** — neither party sees the other's real number; they see an alias.
- **Routing** — one system decides who is allowed to reach whom.
- **Proofreading** — messages can be held, edited, approved, or rejected before sending.

## Layout

| File | Responsibility |
|------|----------------|
| `src/db.js` | SQLite schema + queries (participants, threads, messages) |
| `src/channels.js` | Adapters for WhatsApp Cloud API and Twilio SMS |
| `src/relay.js` | Orchestration: identify → decide → store → deliver |
| `src/moderation.js` | **The hold-vs-send policy (yours to design)** |
| `src/server.js` | Webhook + admin review endpoints |
| `scripts/demo.js` | Offline pipeline test — no credentials needed |

## Run it

```bash
npm install
node scripts/demo.js          # offline proof the relay works
cp .env.example .env          # then fill in WhatsApp + Twilio creds
npm run dev                   # start the webhook + admin server
```

## Reviewing held messages

```bash
curl localhost:3000/admin/queue
curl -X POST localhost:3000/admin/messages/1/approve -H 'content-type: application/json' -d '{"body":"edited text"}'
curl -X POST localhost:3000/admin/messages/1/reject
```

## Platform reality

- **WhatsApp** uses the official Business Cloud API (requires a Meta business account).
- **SMS** uses Twilio. iMessage and Google Voice have no stable API and are intentionally not used.
- One relay number per channel is shared, so the sender's **alias is prefixed** to each
  delivered message. Per-alias phone numbers would need a number pool (a later upgrade).
```
