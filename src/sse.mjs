// Server-sent events (text/event-stream): a stream that may never end, so it is recorded and compared as a
// list of events, not as a body.
export const isSse = (contentType) => /^text\/event-stream\b/i.test(contentType ?? '');

// Feed text chunks; get { event, data, id, retry } back per event (comments and keep-alives dropped).
export class SseReader {
  constructor(onEvent) {
    this.buf = '';
    this.onEvent = onEvent;
  }
  push(chunk) {
    this.buf += chunk;
    const blocks = this.buf.split(/\r\n\r\n|\n\n|\r\r/);
    this.buf = blocks.pop();
    for (const block of blocks) {
      const ev = {};
      const data = [];
      for (const line of block.split(/\r\n|\n|\r/)) {
        if (!line || line.startsWith(':')) continue;
        const i = line.indexOf(':');
        const field = i < 0 ? line : line.slice(0, i);
        const value = i < 0 ? '' : line.slice(i + 1).replace(/^ /, '');
        if (field === 'data') data.push(value);
        else if (field === 'event' || field === 'id' || field === 'retry') ev[field] = value;
      }
      if (!data.length && !ev.event && ev.id == null) continue;
      this.onEvent({ ...(ev.event ? { event: ev.event } : {}), data: data.join('\n'), ...(ev.id != null ? { id: ev.id } : {}), ...(ev.retry != null ? { retry: ev.retry } : {}) });
    }
  }
}

// Read events from a fetch Response until `want` arrived, the stream ended, or no event came for `idleMs`.
export async function readEvents(res, { want = Infinity, idleMs = 2000, onEvent = () => {}, abort } = {}) {
  const events = [];
  const started = Date.now();
  const reader = new SseReader((e) => {
    const ev = { t: Date.now() - started, ...e };
    events.push(ev);
    onEvent(ev);
  });
  const it = res.body.getReader();
  const decoder = new TextDecoder();
  try {
    while (events.length < want) {
      let timer;
      const idle = new Promise((r) => (timer = setTimeout(() => r({ idle: true }), idleMs)));
      // An aborted stream (client left, recording stopped) ends the list; it is not an error.
      const next = await Promise.race([it.read().catch(() => ({ done: true })), idle]);
      clearTimeout(timer);
      if (next.idle || next.done) break;
      reader.push(decoder.decode(next.value, { stream: true }));
    }
  } finally {
    abort?.();
    it.cancel().catch(() => {});
  }
  return events;
}
