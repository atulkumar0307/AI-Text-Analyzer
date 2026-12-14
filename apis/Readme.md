# AI Text Analyzer API

An AI-powered text analysis backend built with **Node.js, Express.js, and Large Language Models (LLMs)**. It analyzes unstructured text and converts it into structured JSON using AI APIs.

The application integrates Google Gemini, Anthropic Claude, and OpenAI, with support for structured output validation, response streaming, retry handling, rate limiting, token usage tracking, and estimated API cost calculation.

## Features

- **Multi-LLM Integration:** Supports Google Gemini, Anthropic Claude, and OpenAI through their APIs.
- **Text Analysis:** Extracts summaries, skills, experience years, and recommended professional roles from unstructured text.
- **Structured JSON Output:** Uses provider-supported structured output capabilities to generate consistent JSON responses.
- **Schema Validation:** Uses Zod to validate AI-generated responses before returning them to clients.
- **Streaming Responses:** Implements Server-Sent Events (SSE) to deliver Gemini responses progressively.
- **Retry Mechanism:** Implements retry handling for retryable HTTP errors and network failures in the Gemini endpoint.
- **Rate Limiting:** Limits Gemini analysis requests to 10 requests per minute.
- **Token Usage Tracking:** Retrieves input and output token usage from provider responses.
- **Cost Calculation:** Estimates Gemini API costs using configurable input and output token pricing.
- **Cost Logging:** Logs provider, model, token usage, estimated cost, and timestamp for each successful Gemini analysis request.
- **System Instructions:** Uses system-level instructions to guide AI behavior.
- **Temperature Configuration:** Controls response randomness for more consistent analysis.

## Tech Stack

| Technology | Purpose |
|---|---|
| Node.js | JavaScript runtime |
| Express.js | Backend framework |
| JavaScript (CommonJS) | Application development |
| Google Gemini API | AI text analysis and streaming |
| Anthropic Claude API | AI text analysis |
| OpenAI API | AI text analysis |
| Zod | Response schema validation |
| express-rate-limit | API rate limiting |
| dotenv | Environment variable management |
| Native Fetch API | HTTP requests to AI providers |

## Architecture Overview

The application follows a straightforward request-response architecture:

1. Client sends unstructured text through an API request.
2. Express receives the request and forwards the text to the selected LLM provider.
3. The LLM analyzes the input and generates structured JSON.
4. The backend parses and validates the generated response using Zod.
5. Token usage and estimated cost are calculated where implemented.
6. The validated result is returned to the client.

## API Endpoints

Base URL:

`http://localhost:5000`

| Method | Endpoint | Description |
|---|---|---|
| GET | `/` | API health check |
| POST | `/ask-gemini` | Analyze text using Google Gemini |
| POST | `/ask-gemini-stream` | Stream Gemini responses using SSE |
| POST | `/ask-claude` | Analyze text using Anthropic Claude |
| POST | `/ask-openai` | Analyze text using OpenAI |

### Example Request

**POST** `/ask-gemini`

Content-Type: `application/json`

```json
{
  "prompt": "I am a backend developer with 2 years of experience working with Node.js, Express.js, MongoDB and REST APIs."
}
```

### Example Response

```json
{
  "success": true,
  "result": {
    "summary": "Backend developer with 2 years of experience specializing in server-side technologies.",
    "skills": [
      "Node.js",
      "Express",
      "MongoDB"
    ],
    "experience_years": 2,
    "recommended_role": "Backend Developer"
  },
  "usage": {
    "inputTokens": 164,
    "outputTokens": 71,
    "totalTokens": 235,
    "estimatedCost": 0.0002267
  }
}
```

### Output Structure

All analysis endpoints use the following application-level output structure:

```json
{
  "summary": "string",
  "skills": ["string"],
  "experience_years": 2,
  "recommended_role": "string"
}
```

`experience_years` can also be `null` when the experience cannot be determined.

## Streaming

The `/ask-gemini-stream` endpoint uses Server-Sent Events (SSE) to forward generated text progressively instead of waiting for the complete response.

It also handles client disconnections, stream cancellation, and interrupted responses.

## Retry and Rate Limiting

The Gemini non-streaming endpoint implements retry handling for:

- HTTP 429
- HTTP 500
- HTTP 502
- HTTP 503
- HTTP 504
- Retryable network failures

The retry mechanism uses exponential backoff with a small random delay.

Rate limiting is configured for the Gemini non-streaming endpoint:

- Window: 1 minute
- Maximum requests: 10 per window

## Token Usage and Cost Tracking

The Gemini endpoint retrieves token usage from the API response:

- Input tokens
- Output tokens
- Total tokens

Estimated cost is calculated using configurable per-million-token pricing.

```text
Estimated Cost =
(
  Input Tokens × Input Price +
  Output Tokens × Output Price
) / 1,000,000
```

Usage and cost information is returned in the API response and logged in the server terminal.

## Project Setup

### 1. Clone the repository

```bash
git clone <your-repository-url>
cd ai-text-analyzer-v3
```

### 2. Install dependencies

```bash
npm install express dotenv zod express-rate-limit
```

### 3. Configure environment variables

Create a `.env` file in the root directory:

```env
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=your_gemini_model
GEMINI_INPUT_PRICE_PER_MILLION=your_input_price
GEMINI_OUTPUT_PRICE_PER_MILLION=your_output_price

ANTHROPIC_API_KEY=your_anthropic_api_key
CLAUDE_MODEL=your_claude_model

OPENAI_API_KEY=your_openai_api_key
OPENAI_MODEL=your_openai_model
```

Replace the placeholders with your actual API credentials, supported model identifiers, and applicable Gemini pricing.

**Important:** Never commit your `.env` file or expose API keys publicly.

### 4. Start the server

```bash
node server.js
```

The server runs on:

```text
http://localhost:5000
```

## Testing

You can test the API endpoints using Postman or another HTTP client.

Test the following:

- JSON response generation from all three LLM providers.
- Structured output validation.
- Gemini streaming responses.
- Retry handling for retryable failures.
- Rate limiting.
- Token usage and estimated cost calculation.
- Per-request cost logging.

## Learning Outcomes

This project demonstrates practical backend engineering concepts involved in integrating LLMs into Node.js applications:

- Direct integration with multiple LLM APIs.
- Prompt engineering and system instructions.
- Structured AI output generation.
- Runtime data validation.
- Asynchronous API communication.
- Server-Sent Events and streaming.
- Retry strategies and exponential backoff.
- API rate limiting.
- Token consumption and AI API cost estimation.
