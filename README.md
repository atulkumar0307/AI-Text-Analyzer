# AI Text Analyzer

An AI-powered text analyzer that turns unstructured text, such as a candidate's description of their experience, into structured JSON. It uses Google Gemini, Anthropic Claude and OpenAI.

The project has two parts:

| Folder | What it is | Docs |
|---|---|---|
| [`apis/`](apis/) | Node.js + Express backend that calls the LLM providers, validates their output and streams responses | [apis/Readme.md](apis/Readme.md) |
| [`client/`](client/) | React + Vite frontend for testing every endpoint, including the stream | [client/README.md](client/README.md) |

## How It Fits Together

```text
Browser (React, :5173)
   │  /api/*
   ▼
Vite dev proxy ── strips /api ──► Express API (:5000) ──► Gemini / Claude / OpenAI
```

The client calls relative `/api/*` paths, and the Vite dev server forwards them to the Express API. This way the browser makes no cross-origin requests, and the API needs no CORS setup.

## Output Format

Every analysis endpoint returns the same structure:

```json
{
  "summary": "string",
  "skills": ["string"],
  "experience_years": 2,
  "recommended_role": "string"
}
```

`experience_years` is `null` when the experience can't be determined. The streaming endpoint returns free-form text instead.

## Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/` | Health check |
| POST | `/ask-gemini` | Analyze with Gemini; includes retries, a rate limit of 10 requests per minute and cost estimation |
| POST | `/ask-gemini-stream` | Stream a Gemini response over Server-Sent Events |
| POST | `/ask-claude` | Analyze with Claude |
| POST | `/ask-openai` | Analyze with OpenAI |

All `POST` endpoints take this body: `{ "prompt": "your text" }`.

## Quick Start

**Prerequisites:** Node.js 20 or later, and API keys for the providers you want to use.

### 1. Backend

```bash
cd apis
npm install
cp .env.example .env      # then fill in your API keys and model names
node server.js            # http://localhost:5000
```

See [apis/Readme.md](apis/Readme.md) for every environment variable.

### 2. Frontend

In a second terminal:

```bash
cd client
npm install
npm run dev               # http://localhost:5173
```

Open http://localhost:5173. The badge in the top-right corner turns green when the client can reach the API.

## Project Structure

```text
Text-Analyzer/
├── apis/                # Backend
│   ├── server.js
│   ├── .env.example
│   ├── package.json
│   └── Readme.md
├── client/              # Frontend
│   ├── src/
│   ├── vite.config.js
│   ├── package.json
│   └── README.md
└── README.md            # This file
```

## Tech Stack

| Layer | Technologies |
|---|---|
| Backend | Node.js, Express 5, Zod, express-rate-limit, dotenv, native Fetch |
| Frontend | React 19, Vite 7, Fetch API + `ReadableStream` |
| AI providers | Google Gemini, Anthropic Claude, OpenAI |

## Security

Never commit `apis/.env` or expose your API keys. The keys stay on the backend; the client never sees them.
