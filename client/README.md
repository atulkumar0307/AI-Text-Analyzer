# AI Text Analyzer – Client

A React + Vite interface for testing the AI Text Analyzer API: structured text analysis with Gemini, Claude and OpenAI, plus live streaming of Gemini responses.

## Features

- **One tab per endpoint:** Gemini, Gemini Stream, Claude and OpenAI.
- **Readable results:** summary, skills, years of experience and recommended role, with the raw JSON available underneath.
- **Usage details:** input, output and total tokens, and the estimated cost for Gemini.
- **Request details:** HTTP status, response time, and the `RateLimit` / `Retry-After` headers, so you can see a 429 once the limit is reached.
- **Live streaming:**
  - Text appears as it arrives.
  - Shows time to first chunk, chunk count and total time.
  - Reports whether the stream ended with `[DONE]` or with an `event: error`.
  - A **Stop** button cancels the request.
  - The raw SSE events can be expanded.
- **Health badge:** checks whether the API is reachable (`GET /`); click it to check again.
- **Request log:** a table of every request with its endpoint, status and duration.
- **Sample prompts** and **Ctrl+Enter** to send.

## Tech Stack

| Technology | Purpose |
|---|---|
| React 19 | UI |
| Vite 7 | Dev server, proxy and build |
| Fetch API + `ReadableStream` | JSON requests and SSE stream parsing |
| Plain CSS | Styling |

No other runtime dependencies.

## Getting Started

### Prerequisites

- Node.js 20 or later
- The API running and reachable (by default at `http://localhost:5000`)

### Install and run

```bash
npm install
npm run dev
```

Open http://localhost:5173.

### Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the dev server with the API proxy |
| `npm run build` | Build to `dist/` |
| `npm run preview` | Serve the built `dist/` locally |

## Configuration

The client calls the API through a relative path, `/api/*`. The Vite dev server forwards these calls to the API and strips the `/api` prefix:

```text
/api/ask-gemini  →  http://localhost:5000/ask-gemini
```

This means the browser never makes a cross-origin request, so the API doesn't need CORS headers.

To use an API at a different address, set `BACKEND_URL` before starting the dev server:

```bash
# bash
BACKEND_URL=http://localhost:8080 npm run dev
```

```powershell
# PowerShell
$env:BACKEND_URL="http://localhost:8080"; npm run dev
```

> **Note:** The proxy exists only in the dev server (`npm run dev`). A build served from `dist/` must sit behind a reverse proxy that forwards `/api`, or the API must send CORS headers.

## How Streaming Works

The stream endpoint is a `POST`, and the browser's `EventSource` only supports `GET`. So the client reads the stream with `fetch` and parses the Server-Sent Events itself (`callStream` in `src/api.js`):

1. Send the `POST` request with the prompt.
2. If the response isn't `text/event-stream`, show it as a JSON error. This happens when the request fails before streaming starts.
3. Read the body with a `ReadableStream` reader, and split it into events on blank lines.
4. Append `data: {"text": ...}` events to the output, show `event: error` events as errors, and mark the stream as complete on `data: [DONE]`.

Clicking **Stop** aborts the request with an `AbortController`, which closes the connection to the API.

## Project Structure

```text
client/
├── index.html         # HTML entry
├── vite.config.js     # React plugin and /api proxy
├── package.json
└── src/
    ├── main.jsx       # React root
    ├── App.jsx        # Tabs, request form, result views, request log
    ├── api.js         # Endpoint list, fetch helpers, SSE parser
    └── styles.css     # Dark theme styles
```

### Adding an endpoint

Add an entry to `ENDPOINTS` in `src/api.js`:

```js
{ id: "my-endpoint", label: "My Endpoint", method: "POST", path: "/my-endpoint", kind: "json", note: "Short description" }
```

Use `kind: "json"` for request–response endpoints and `kind: "stream"` for SSE endpoints. The new tab appears automatically.
