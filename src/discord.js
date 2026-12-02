// Minimal Discord webhook client: create/edit one message whose only content is a PNG attachment.

const FILE_NAME = 'jamwatch.png';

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

async function send(method, url, payload, png) {
  for (let attempt = 0; ; attempt++) {
    // Rebuild the form each attempt; a FormData body can't be re-sent.
    const form = new FormData();
    form.append('payload_json', JSON.stringify(payload));
    form.append('files[0]', new Blob([png], { type: 'image/png' }), FILE_NAME);
    const res = await fetch(url, { method, body: form, signal: AbortSignal.timeout(30_000) });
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

// No content, no embed: just the image. `embeds: []` also strips the embed from messages
// posted by the previous (embed-based) version when they get edited.
const PAYLOAD = {
  embeds: [],
  // Index 0 refers to files[0] in this request. On PATCH this list is the complete set of
  // attachments the message keeps, so the previous image is dropped rather than piled up.
  attachments: [{ id: 0, filename: FILE_NAME }],
  allowed_mentions: { parse: [] },
};

/** POST a new message (wait=true so we get its id back). */
export function createMessage(webhook, png) {
  return send('POST', webhookUrl(webhook, '', { wait: 'true' }), PAYLOAD, png);
}

/** PATCH an existing webhook message, replacing its image. */
export function editMessage(webhook, messageId, png) {
  return send('PATCH', webhookUrl(webhook, `/messages/${messageId}`), PAYLOAD, png);
}
