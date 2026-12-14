// All requests go through the Vite proxy: /api/* -> http://localhost:5000/*
const BASE = "/api";

export const ENDPOINTS = [
  { id: "gemini", label: "Gemini", method: "POST", path: "/ask-gemini", kind: "json", note: "Retry + rate limit (10/min) + cost estimate" },
  { id: "gemini-stream", label: "Gemini Stream", method: "POST", path: "/ask-gemini-stream", kind: "stream", note: "Server-Sent Events, free-form text" },
  { id: "claude", label: "Claude", method: "POST", path: "/ask-claude", kind: "json", note: "Structured output (json_schema)" },
  { id: "openai", label: "OpenAI", method: "POST", path: "/ask-openai", kind: "json", note: "Responses API, strict json_schema" },
];

async function readBody(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function pickHeaders(res) {
  const out = {};
  for (const name of ["ratelimit", "ratelimit-policy", "retry-after", "content-type"]) {
    const v = res.headers.get(name);
    if (v) out[name] = v;
  }
  return out;
}

export async function healthCheck() {
  const started = performance.now();
  const res = await fetch(`${BASE}/`);
  return {
    status: res.status,
    ms: Math.round(performance.now() - started),
    body: await readBody(res),
  };
}

export async function callJson(path, prompt, signal) {
  const started = performance.now();
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt }),
    signal,
  });
  const body = await readBody(res);
  return {
    status: res.status,
    ok: res.ok,
    ms: Math.round(performance.now() - started),
    headers: pickHeaders(res),
    body,
  };
}

/**
 * POSTs to the SSE endpoint and parses the event stream by hand
 * (EventSource only supports GET).
 *
 * Callbacks:
 *   onOpen({status, headers})        – response headers received
 *   onText(chunk)                    – each `data: {"text": ...}` event
 *   onEvent({event, data})           – every raw event (for the log)
 *   onServerError(message)           – `event: error` from the server
 * Resolves with {status, ok, body?, done} when the stream ends.
 */
export async function callStream(path, prompt, { signal, onOpen, onText, onEvent, onServerError }) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt }),
    signal,
  });

  const headers = pickHeaders(res);
  onOpen?.({ status: res.status, headers });

  // Errors before streaming starts come back as plain JSON
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("text/event-stream")) {
    return { status: res.status, ok: res.ok, body: await readBody(res), done: false };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let done = false;

  const handleEvent = (raw) => {
    let event = "message";
    const dataLines = [];
    for (const line of raw.split(/\r?\n/)) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
    }
    const data = dataLines.join("\n");
    if (!data) return;
    onEvent?.({ event, data });

    if (data === "[DONE]") {
      done = true;
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(data);
    } catch {
      return;
    }
    if (event === "error") onServerError?.(parsed.error || data);
    else if (parsed.text) onText?.(parsed.text);
  };

  while (true) {
    const { value, done: streamDone } = await reader.read();
    if (streamDone) break;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop();
    events.forEach(handleEvent);
  }
  buffer += decoder.decode();
  if (buffer.trim()) handleEvent(buffer);

  return { status: res.status, ok: res.ok, done };
}
