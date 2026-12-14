import { useEffect, useRef, useState } from "react";
import { ENDPOINTS, callJson, callStream, healthCheck } from "./api.js";

const SAMPLES = [
  "I am a backend developer with 2 years of experience working with Node.js, Express.js, MongoDB and REST APIs.",
  "Senior data scientist, 7+ years. Python, PyTorch, SQL, Spark, A/B testing. Led a team of 4 building recommendation systems for an e-commerce platform.",
  "Recent graduate in computer science. Built a React portfolio site and a small Flask app during internships. Interested in frontend work.",
];

const STREAM_SAMPLE = "Explain in a few short paragraphs what Server-Sent Events are and when to use them over WebSockets.";

export default function App() {
  const [health, setHealth] = useState({ state: "checking" });
  const [active, setActive] = useState("gemini");
  const [prompt, setPrompt] = useState(SAMPLES[0]);
  const [running, setRunning] = useState(false);
  const [response, setResponse] = useState(null); // for json endpoints
  const [stream, setStream] = useState(null); // for stream endpoint
  const [history, setHistory] = useState([]);
  const abortRef = useRef(null);

  const endpoint = ENDPOINTS.find((e) => e.id === active);

  const runHealth = async () => {
    setHealth({ state: "checking" });
    try {
      const r = await healthCheck();
      setHealth({ state: r.status === 200 ? "up" : "down", ...r });
    } catch (err) {
      setHealth({ state: "down", error: err.message });
    }
  };

  useEffect(() => {
    runHealth();
  }, []);

  const log = (entry) =>
    setHistory((h) => [{ id: crypto.randomUUID(), at: new Date(), ...entry }, ...h].slice(0, 50));

  const stop = () => abortRef.current?.abort();

  const send = async () => {
    if (running) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);

    try {
      if (endpoint.kind === "stream") await runStream(controller.signal);
      else await runJson(controller.signal);
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const runJson = async (signal) => {
    setResponse({ loading: true });
    try {
      const r = await callJson(endpoint.path, prompt, signal);
      setResponse(r);
      log({ endpoint: endpoint.path, status: r.status, ms: r.ms, ok: r.ok });
    } catch (err) {
      const aborted = err.name === "AbortError";
      setResponse({ error: aborted ? "Request cancelled" : err.message });
      log({ endpoint: endpoint.path, status: aborted ? "cancelled" : "network error", ok: false });
    }
  };

  const runStream = async (signal) => {
    const started = performance.now();
    let firstChunkAt = null;
    let chunks = 0;
    setStream({ text: "", events: [], status: null, phase: "connecting" });

    try {
      const r = await callStream(endpoint.path, prompt, {
        signal,
        onOpen: ({ status, headers }) => setStream((s) => ({ ...s, status, headers, phase: "streaming" })),
        onText: (t) => {
          chunks++;
          if (firstChunkAt === null) firstChunkAt = Math.round(performance.now() - started);
          setStream((s) => ({ ...s, text: s.text + t, chunks, ttfb: firstChunkAt }));
        },
        onEvent: (ev) => setStream((s) => ({ ...s, events: [...s.events, ev] })),
        onServerError: (msg) => setStream((s) => ({ ...s, serverError: msg })),
      });
      const ms = Math.round(performance.now() - started);
      setStream((s) => ({
        ...s,
        ms,
        body: r.body,
        phase: r.body !== undefined ? "error" : r.done ? "done" : s.serverError ? "error" : "ended",
      }));
      log({ endpoint: endpoint.path, status: r.status, ms, ok: r.ok && r.done });
    } catch (err) {
      const aborted = err.name === "AbortError";
      const ms = Math.round(performance.now() - started);
      setStream((s) => ({ ...s, ms, phase: aborted ? "cancelled" : "error", clientError: aborted ? null : err.message }));
      log({ endpoint: endpoint.path, status: aborted ? "cancelled" : "network error", ms, ok: false });
    }
  };

  const onKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") send();
  };

  const selectTab = (id) => {
    setActive(id);
    const ep = ENDPOINTS.find((e) => e.id === id);
    if (ep?.kind === "stream" && SAMPLES.includes(prompt)) setPrompt(STREAM_SAMPLE);
    if (ep?.kind !== "stream" && prompt === STREAM_SAMPLE) setPrompt(SAMPLES[0]);
  };

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <h1>AI Text Analyzer</h1>
        </div>
        <button className={`health ${health.state}`} onClick={runHealth} title="GET /">
          <span className="dot" />
          {health.state === "checking" && "Checking…"}
          {health.state === "up" && `Backend up · ${health.ms} ms`}
          {health.state === "down" && "Backend unreachable"}
        </button>
      </header>

      <nav className="tabs">
        {ENDPOINTS.map((e) => (
          <button key={e.id} className={active === e.id ? "tab active" : "tab"} onClick={() => selectTab(e.id)} disabled={running}>
            {e.label}
            {e.kind === "stream" && <span className="badge">SSE</span>}
          </button>
        ))}
      </nav>

      <main className="grid">
        <section className="panel">
          <div className="endpoint-line">
            <span className="method">{endpoint.method}</span>
            <code>{endpoint.path}</code>
          </div>
          <p className="muted small">{endpoint.note}</p>

          <label className="label" htmlFor="prompt">prompt</label>
          <textarea id="prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={onKeyDown} rows={9} />

          <div className="samples">
            <span className="muted small">Samples:</span>
            {(endpoint.kind === "stream" ? [STREAM_SAMPLE] : SAMPLES).map((s, i) => (
              <button key={i} className="chip-btn" onClick={() => setPrompt(s)} disabled={running}>
                #{i + 1}
              </button>
            ))}
            <button className="chip-btn" onClick={() => setPrompt("")} disabled={running}>empty</button>
          </div>

          <details className="req-preview">
            <summary>Request body</summary>
            <pre>{JSON.stringify({ prompt }, null, 2)}</pre>
          </details>

          <div className="actions">
            <button className="primary" onClick={send} disabled={running}>
              {running ? "Sending…" : "Send"} <kbd>Ctrl+Enter</kbd>
            </button>
            {running && (
              <button className="danger" onClick={stop}>
                Stop
              </button>
            )}
          </div>
        </section>

        <section className="panel">
          {endpoint.kind === "stream" ? (
            <StreamView data={stream} running={running} />
          ) : (
            <JsonView data={response} />
          )}
        </section>
      </main>

      <History items={history} onClear={() => setHistory([])} />
    </div>
  );
}

function StatusPill({ status, ok }) {
  if (status === undefined || status === null) return null;
  const cls = typeof status !== "number" ? "warn" : ok ?? status < 400 ? "ok" : status === 429 ? "warn" : "bad";
  return <span className={`pill ${cls}`}>{status}</span>;
}

function Meta({ items }) {
  return (
    <div className="meta">
      {items.filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => (
        <div key={k}>
          <span className="muted small">{k}</span>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  );
}

function JsonView({ data }) {
  if (!data) return <Empty text="Send a request to see the response." />;
  if (data.loading) return <Empty text="Waiting for response…" spinner />;
  if (data.error) return <div className="error-box">{data.error}</div>;

  const { status, ms, headers, body, ok } = data;
  return (
    <div className="response">
      <div className="resp-head">
        <StatusPill status={status} ok={ok} />
        <span className="muted small">{ms} ms</span>
        {headers?.ratelimit && <span className="muted small" title={headers["ratelimit-policy"]}>RateLimit: {headers.ratelimit}</span>}
        {headers?.["retry-after"] && <span className="muted small">Retry-After: {headers["retry-after"]}s</span>}
      </div>
      <ResultBody body={body} />
      <details>
        <summary>Raw response</summary>
        <pre>{typeof body === "string" ? body : JSON.stringify(body, null, 2)}</pre>
      </details>
    </div>
  );
}

function ResultBody({ body }) {
  if (body?.success && body.result) {
    const r = body.result;
    const u = body.usage || {};
    // Gemini returns {inputTokens,...}; Claude {input_tokens,...}; OpenAI {input_tokens, total_tokens,...}
    const input = u.inputTokens ?? u.input_tokens;
    const output = u.outputTokens ?? u.output_tokens;
    const total = u.totalTokens ?? u.total_tokens ?? (input != null && output != null ? input + output : undefined);
    return (
      <div className="result">
        <p className="summary">{r.summary}</p>
        <Meta
          items={[
            ["Recommended role", r.recommended_role],
            ["Experience", r.experience_years === null ? "unknown" : `${r.experience_years} yrs`],
          ]}
        />
        <div className="skills">
          {r.skills.length ? r.skills.map((s) => <span key={s} className="chip">{s}</span>) : <span className="muted small">No skills found</span>}
        </div>
        <Meta
          items={[
            ["Input tokens", input],
            ["Output tokens", output],
            ["Total tokens", total],
            ["Est. cost", u.estimatedCost !== undefined ? `$${u.estimatedCost}` : undefined],
          ]}
        />
      </div>
    );
  }
  if (body && typeof body === "object" && body.success === false) {
    return (
      <div className="error-box">
        {body.error}
        {body.details && <pre>{JSON.stringify(body.details, null, 2)}</pre>}
      </div>
    );
  }
  return null;
}

function StreamView({ data, running }) {
  const outRef = useRef(null);
  useEffect(() => {
    if (outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight;
  }, [data?.text]);

  if (!data) return <Empty text="Send a prompt to watch the response stream in." />;

  const phaseLabel = {
    connecting: "Connecting…",
    streaming: "Streaming",
    done: "Done ([DONE] received)",
    ended: "Stream closed without [DONE]",
    cancelled: "Cancelled by client",
    error: "Error",
  }[data.phase];

  return (
    <div className="response">
      <div className="resp-head">
        <StatusPill status={data.status} />
        <span className={`phase ${data.phase}`}>
          {running && <span className="spinner" />} {phaseLabel}
        </span>
      </div>
      <Meta
        items={[
          ["Time to first chunk", data.ttfb !== undefined ? `${data.ttfb} ms` : undefined],
          ["Chunks", data.chunks],
          ["Characters", data.text.length || undefined],
          ["Total time", data.ms !== undefined ? `${data.ms} ms` : undefined],
        ]}
      />
      {data.serverError && <div className="error-box">Server event: {data.serverError}</div>}
      {data.clientError && <div className="error-box">{data.clientError}</div>}
      {data.body !== undefined && <ResultBody body={data.body} />}
      <div className="stream-out" ref={outRef}>
        {data.text}
        {data.phase === "streaming" && <span className="caret" />}
      </div>
      <details>
        <summary>Raw SSE events ({data.events.length})</summary>
        <pre>
          {data.events.map((e, i) => (e.event !== "message" ? `event: ${e.event}\n` : "") + `data: ${e.data}`).join("\n\n")}
        </pre>
      </details>
    </div>
  );
}

function History({ items, onClear }) {
  if (!items.length) return null;
  return (
    <section className="panel history">
      <div className="history-head">
        <h2>Request log</h2>
        <button className="chip-btn" onClick={onClear}>Clear</button>
      </div>
      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>Endpoint</th>
            <th>Status</th>
            <th>Duration</th>
          </tr>
        </thead>
        <tbody>
          {items.map((h) => (
            <tr key={h.id}>
              <td>{h.at.toLocaleTimeString()}</td>
              <td><code>{h.endpoint}</code></td>
              <td><StatusPill status={h.status} ok={h.ok} /></td>
              <td>{h.ms !== undefined ? `${h.ms} ms` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Empty({ text, spinner }) {
  return (
    <div className="empty">
      {spinner && <span className="spinner" />}
      {text}
    </div>
  );
}
