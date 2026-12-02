// Minimal Discord webhook client: create/edit/delete messages that are either one PNG or plain text.

function webhookUrl(base, suffix = '', query = {}) {
  const u = new URL(base);
  u.pathname = u.pathname.replace(/\/+$/, '') + suffix;
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  return u;
}

export class DiscordError extends Error {
  constructor(status, body) {
    super(`Discord HTTP ${status}: ${body.slice(0, 300)}`);
    this.status = status;
  }
}

async function send(method, url, payload, png, filename) {
  for (let attempt = 0; ; attempt++) {
    let body;
    let headers;
    if (png) {
      // Rebuild the form each attempt; a FormData body can't be re-sent.
      body = new FormData();
      body.append('payload_json', JSON.stringify(payload));
      body.append('files[0]', new Blob([png], { type: 'image/png' }), filename);
    } else {
      body = JSON.stringify(payload);
      headers = { 'Content-Type': 'application/json' };
    }
    const res = await fetch(url, { method, body, headers, signal: AbortSignal.timeout(30_000) });
    if (res.status === 429 && attempt < 2) {
      const body = await res.json().catch(() => ({}));
      const wait = Math.ceil((body.retry_after ?? 2) * 1000);
      console.warn(`Discord rate limited, retrying in ${wait} ms`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    const text = await res.text();
    if (!res.ok) throw new DiscordError(res.status, text);
    return JSON.parse(text);
  }
}

// A message is either { png, filename } (image only, no text or embed) or { text } (no embeds,
// link previews suppressed). `embeds: []` also strips embeds left by older versions on edit.
// For images, attachments index 0 refers to files[0] in this request; on PATCH that list is the
// complete set the message keeps, so the previous image is dropped rather than piled up.
function payload(m) {
  if (m.png) return { embeds: [], attachments: [{ id: 0, filename: m.filename }], allowed_mentions: { parse: [] } };
  return { content: m.text, embeds: [], attachments: [], flags: 4 /* SUPPRESS_EMBEDS */, allowed_mentions: { parse: [] } };
}

/** POST a new message (wait=true so we get its id back). */
export function createMessage(webhook, m) {
  return send('POST', webhookUrl(webhook, '', { wait: 'true' }), payload(m), m.png, m.filename);
}

/** PATCH an existing webhook message, replacing its image or text. */
export function editMessage(webhook, messageId, m) {
  return send('PATCH', webhookUrl(webhook, `/messages/${messageId}`), payload(m), m.png, m.filename);
}

/** DELETE a message this webhook posted. Returns false if it was already gone. */
export async function deleteMessage(webhook, messageId) {
  const res = await fetch(webhookUrl(webhook, `/messages/${messageId}`), {
    method: 'DELETE',
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 404) return false;
  if (!res.ok) throw new DiscordError(res.status, await res.text());
  return true;
}
