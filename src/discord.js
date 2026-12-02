// Minimal Discord webhook client: create/edit one message with an embed and a chart.png attachment.

const CHART_NAME = 'chart.png';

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
    form.append('files[0]', new Blob([png], { type: 'image/png' }), CHART_NAME);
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

function payloadFor(embed) {
  return {
    embeds: [{ ...embed, image: { url: `attachment://${CHART_NAME}` } }],
    // Index 0 refers to files[0] in this request. On PATCH this list is the complete set of
    // attachments the message keeps, so the previous chart.png is dropped, not piled up.
    attachments: [{ id: 0, filename: CHART_NAME }],
    allowed_mentions: { parse: [] },
  };
}

/** POST a new message (wait=true so we get its id back). */
export function createMessage(webhook, embed, png) {
  return send('POST', webhookUrl(webhook, '', { wait: 'true' }), payloadFor(embed), png);
}

/** PATCH an existing webhook message, replacing its embed and chart. */
export function editMessage(webhook, messageId, embed, png) {
  return send('PATCH', webhookUrl(webhook, `/messages/${messageId}`), payloadFor(embed), png);
}
