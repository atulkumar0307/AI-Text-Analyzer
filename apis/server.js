const express = require("express");
const app = express();
const { z } = require("zod");
const rateLimit = require("express-rate-limit");
require("dotenv").config();

const aiLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    limit: 10,           // 10 requests per window
    message: {
        success: false,
        error: "Too many requests. Please try again later."
    },
    standardHeaders: "draft-8",
    legacyHeaders: false
});

const analysisSchema = z.object({
    summary: z.string(),
    skills: z.array(z.string()),
    experience_years: z.number().nullable(),
    recommended_role: z.string()
});

app.use(express.json());

app.get("/", (req, res)=>{
    res.json({
        success: true,
        message: "AI text analyzer is running"
    });
});

const sleep = (ms) =>
    new Promise(resolve => setTimeout(resolve, ms));

async function fetchWithRetry(url, options, maxRetries = 3) {
    const retryableStatuses = [429, 500, 502, 503, 504];

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            const response = await fetch(url, options);

            // Don't retry permanent errors
            if (!retryableStatuses.includes(response.status)) {
                return response;
            }

            // Return the final response if retries are exhausted
            if (attempt === maxRetries) {
                return response;
            }

            await response.body?.cancel();

        } catch (error) {
            // Never retry an intentional abort
            if (error.name === "AbortError") {
                throw error;
            }

            // Retry network errors only
            if (!(error instanceof TypeError) || attempt === maxRetries) {
                throw error;
            }
        }

        const delay = 1000 * (2 ** attempt) + Math.random() * 300;

        console.log(`Retrying request. Attempt ${attempt + 1}...`);
        await sleep(delay);
    }
}

app.post("/ask-gemini", aiLimiter, async(req, res)=>{
    try{
        const {prompt} = req.body;

        const response = await fetchWithRetry(
            `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL}:generateContent`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": process.env.GEMINI_API_KEY
                },
                body: JSON.stringify({
                    systemInstruction: {
                        parts: [
                            {
                                text: "You are an experienced technical recruiter. Analyze candidate information objectively."
                            }
                        ]
                    },
                    contents: [
                        {
                            role: "user",
                            parts: [{
                                text: `Analyze the following text and return a JSON object with exactly these field names:
                                        {
                                            "summary": "string",
                                            "skills": ["string"],
                                            "experience_years": 2,
                                            "recommended_role": "string"
                                        }

                                        Rules:
                                        - Use exactly these four field names.
                                        - Do not rename any field.
                                        - experience_years must be a number or null.
                                        - skills must always be an array of strings.
                                        - Do not include additional fields.

                                        Text: ${prompt}`
                            }]
                        }
                    ],
                    generationConfig: {
                        responseMimeType: "application/json",
                        temperature: 0.2
                    }
                }),
            }
        );

        if (!response.ok) {
            const data = await response.json();

            return res.status(response.status).json({
                success: false,
                error: data.error?.message || "Gemini API failed"
            });
        }

        const data = await response.json();

        const aiResponse = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!aiResponse) {
            return res.status(502).json({
                success: false,
                error: "AI returned an empty response"
            });
        }

        let parsedData;
        try{
            parsedData = JSON.parse(aiResponse);
        }catch(error){
                return res.status(502).json({
                success: false,
                error: "AI returned invalid JSON"
            });
        }

        const validatedResponse = analysisSchema.safeParse(parsedData);
        if(!validatedResponse.success){
            return res.status(502).json({
                success: false,
                error: "AI returned invalid structured data",
                details: validatedResponse.error.issues
            })
        }

        const inputTokens = data.usageMetadata?.promptTokenCount || 0;
        const outputTokens = data.usageMetadata?.candidatesTokenCount || 0;

        const inputPrice = Number(process.env.GEMINI_INPUT_PRICE_PER_MILLION);
        const outputPrice = Number(process.env.GEMINI_OUTPUT_PRICE_PER_MILLION);

        const estimatedCost = Number(
                                        (
                                            (inputTokens * inputPrice + outputTokens * outputPrice) / 1_000_000
                                        ).toFixed(10)
                                    );

        console.log({
            provider: "gemini",
            model: process.env.GEMINI_MODEL,
            inputTokens,
            outputTokens,
            totalTokens: inputTokens + outputTokens,
            estimatedCost,
            timestamp: new Date().toISOString()
        });

        res.json({
            success: true,
            result: validatedResponse.data,
            usage: {
                inputTokens,
                outputTokens,
                totalTokens: inputTokens + outputTokens,
                estimatedCost
            }
        })

    }catch(error){
        res.status(500).json({
            success: false,
            error: error.message
        })
    }
});

app.post("/ask-gemini-stream", async (req, res) => {
    try {
        const { prompt } = req.body;
        if (!prompt) {
            return res.status(400).json({
                success: false,
                error: "Prompt is required"
            });
        }

        const controller = new AbortController();
        res.on("close", () => {
            if (!res.writableEnded) {
                console.log("Client disconnected");
                controller.abort();
            }
        });

        // 1. Call Gemini streaming API
        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL}:streamGenerateContent?alt=sse`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": process.env.GEMINI_API_KEY
                },
                body: JSON.stringify({
                    contents: [
                        {
                            role: "user",
                            parts: [{
                                text: prompt
                            }]
                        }
                    ]
                }),
                signal: controller.signal
            }
        );

        // 2. Handle API errors before starting our stream
        if (!response.ok) {
            const errorData = await response.json();

            return res.status(response.status).json({
                success: false,
                error: errorData.error?.message || "Gemini API failed"
            });
        }

        // 3. Set SSE headers for our client
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");
        res.flushHeaders();

        // 4. Read Gemini's response stream
        const reader = response.body.getReader();
        const decoder = new TextDecoder();

        let buffer = "";
        try{
            while (true) {
                const { done, value } = await reader.read();

                if (done) break;

                if (res.destroyed) {
                    console.log("Client disconnected");
                    return;
                }

                buffer += decoder.decode(value, { stream: true });

                // Separate complete SSE events
                const events = buffer.split(/\r?\n\r?\n/);

                // Keep incomplete event for the next read
                buffer = events.pop();

                for (const event of events) {
                    const data = event
                        .split(/\r?\n/)
                        .filter(line => line.startsWith("data:"))
                        .map(line => line.slice(5).trim())
                        .join("\n");

                    if (!data || data === "[DONE]") continue;

                    const chunkData = JSON.parse(data);

                    const generatedText =
                        chunkData.candidates?.[0]?.content?.parts
                            ?.map(part => part.text || "")
                            .join("") || "";

                    if (generatedText) {
                        // 5. Forward generated text to the client
                        res.write(`data: ${JSON.stringify({
                            text: generatedText
                        })}\n\n`);
                    }
                }
            }
        } catch (error) {
            if (error.name === "AbortError" || res.destroyed) {
                console.log("Stream cancelled or client disconnected");
                return;
            }

            console.error("Stream reading failed:", error);

            if (!res.destroyed && !res.writableEnded) {
                res.write(`event: error\ndata: ${JSON.stringify({
                    error: "Stream interrupted"
                })}\n\n`);

                res.end();
            }

            return;
        }


        // Process any remaining buffered event
        buffer += decoder.decode();

        if (buffer.trim()) {
            const data = buffer
                .split(/\r?\n/)
                .filter(line => line.startsWith("data:"))
                .map(line => line.slice(5).trim())
                .join("\n");

            if (data && data !== "[DONE]") {
                try {
                    const chunkData = JSON.parse(data);

                    const generatedText =
                        chunkData.candidates?.[0]?.content?.parts
                            ?.map(part => part.text || "")
                            .join("") || "";

                    if (generatedText && !res.destroyed) {
                        res.write(`data: ${JSON.stringify({
                            text: generatedText
                        })}\n\n`);
                    }

                } catch (error) {
                    console.error("Invalid final SSE event:", error);
                }
            }
        }

        // 6. Tell the client the stream is finished
       if (!res.destroyed && !res.writableEnded) {
            res.write("data: [DONE]\n\n");
            res.end();
        }

   } catch (error) {
        if (error.name === "AbortError" || res.destroyed) {
            console.log("Stream cancelled or client disconnected");
            return;
        }

        console.error("Gemini streaming error:", error);

        if (res.headersSent && !res.writableEnded) {
            res.write(`event: error\ndata: ${JSON.stringify({
                error: "Streaming failed"
            })}\n\n`);

            res.end();
        } else if (!res.headersSent && !res.destroyed) {
            res.status(500).json({
                success: false,
                error: error.message
            });
        }
    }
});

app.post("/ask-claude", async (req, res) => {
    try {
        const { prompt } = req.body;

        const response = await fetch(
            "https://api.anthropic.com/v1/messages",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "x-api-key": process.env.ANTHROPIC_API_KEY,
                    "anthropic-version": "2023-06-01"
                },
                body: JSON.stringify({
                    model: process.env.CLAUDE_MODEL,
                    max_tokens: 1024,
                    messages: [
                        {
                            role: "user",
                            content: `Analyze this text and extract its information: ${prompt}`
                        }
                    ],
                    output_config: {
                        format: {
                            type: "json_schema",
                            schema: {
                                type: "object",
                                properties: {
                                    summary: { type: "string" },
                                    skills: {
                                        type: "array",
                                        items: { type: "string" }
                                    },
                                    experience_years: {
                                        type: ["number", "null"]
                                    },
                                    recommended_role: { type: "string" }
                                },
                                required: [
                                    "summary",
                                    "skills",
                                    "experience_years",
                                    "recommended_role"
                                ],
                                additionalProperties: false
                            }
                        }
                    }
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            return res.status(response.status).json({
                success: false,
                error: data.error?.message || "Claude API failed"
            });
        }

        const aiResponse = data.content?.find(
            item => item.type === "text"
        )?.text;

        if (!aiResponse) {
            return res.status(502).json({
                success: false,
                error: "Claude returned an empty response"
            });
        }

        let parsedData;

        try {
            parsedData = JSON.parse(aiResponse);
        } catch (error) {
            return res.status(502).json({
                success: false,
                error: "Claude returned invalid JSON"
            });
        }

        const validatedResponse = analysisSchema.safeParse(parsedData);

        if (!validatedResponse.success) {
            return res.status(502).json({
                success: false,
                error: "Claude returned invalid structured data",
                details: validatedResponse.error.issues
            });
        }

        res.json({
            success: true,
            result: validatedResponse.data,
            usage: data.usage
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

app.post("/ask-openai", async (req, res) => {
    try {
        const { prompt } = req.body;

        const response = await fetch(
            "https://api.openai.com/v1/responses",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`
                },
                body: JSON.stringify({
                    model: process.env.OPENAI_MODEL,
                    input: [
                        {
                            role: "user",
                            content: `Analyze this text and extract its information: ${prompt}`
                        }
                    ],
                    text: {
                        format: {
                            type: "json_schema",
                            name: "text_analysis",
                            strict: true,
                            schema: {
                                type: "object",
                                properties: {
                                    summary: { type: "string" },
                                    skills: {
                                        type: "array",
                                        items: { type: "string" }
                                    },
                                    experience_years: {
                                        type: ["number", "null"]
                                    },
                                    recommended_role: { type: "string" }
                                },
                                required: [
                                    "summary",
                                    "skills",
                                    "experience_years",
                                    "recommended_role"
                                ],
                                additionalProperties: false
                            }
                        }
                    }
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            return res.status(response.status).json({
                success: false,
                error: data.error?.message || "OpenAI API failed"
            });
        }

        const aiResponse = data.output
            ?.flatMap(item => item.content || [])
            .find(item => item.type === "output_text")?.text;

        if (!aiResponse) {
            return res.status(502).json({
                success: false,
                error: "OpenAI returned an empty response"
            });
        }

        let parsedData;

        try {
            parsedData = JSON.parse(aiResponse);
        } catch (error) {
            return res.status(502).json({
                success: false,
                error: "OpenAI returned invalid JSON"
            });
        }

        const validatedResponse = analysisSchema.safeParse(parsedData);

        if (!validatedResponse.success) {
            return res.status(502).json({
                success: false,
                error: "OpenAI returned invalid structured data",
                details: validatedResponse.error.issues
            });
        }

        res.json({
            success: true,
            result: validatedResponse.data,
            usage: data.usage
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

const PORT = 5000;

app.listen(PORT, ()=>{
    console.log(`Server is running on PORT: ${PORT}`);
});