// src/server.ts
import express from "express";
import bodyParser from "body-parser";
import cors from "cors";
import dotenv from "dotenv";
import fetch from "node-fetch";
import path from "path";
import { semanticSearch } from "./mastra/tools/vectorSearch";


dotenv.config();

const OPENAI_KEY = process.env.OPENAI_API_KEY!;
const PORT = process.env.PORT || 4111;

const app = express();

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(process.cwd(), 'public'))); // Add this line


// Routes (these also come AFTER app is created)
app.get('/', (req, res) => {  // ← Add here
  res.sendFile(path.join(process.cwd(), 'public', 'index.html'));
});

// Health check endpoint
app.get("/health", (req, res) => {
  res.json({ status: "ok", message: "Buffett RAG Server is running!" });
});

// Streaming chat endpoint
app.post("/api/agents/buffettAgent/stream", async (req, res) => {
  try {
    const { messages, temperature = 0.0, topP = 1 } = req.body;
    
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Messages array is required" });
    }

    const userMsg = messages[messages.length - 1].content;
    console.log(`\n🎯 New query: "${userMsg}"`);

    // 1) Retrieve top documents using semantic search
    console.log("📚 Retrieving relevant documents...");
    const docs = await semanticSearch(userMsg, 4);
    
    const retrievedText = docs.map((d: any, i: number) => {
      const metadata = typeof d.metadata === 'string' ? JSON.parse(d.metadata) : d.metadata;
      return `Source ${i+1}: ${d.doc_name} (Chunk ${d.chunk_id + 1})\n${d.content.trim()}\n`;
    }).join("\n---\n");

    console.log(`📖 Retrieved ${docs.length} document chunks`);

    // 2) Build system prompt for Warren Buffett analysis
    const systemPrompt = `You are a financial analyst and expert on Warren Buffett's investment philosophy and business insights. 

You have access to Warren Buffett's annual shareholder letters from Berkshire Hathaway. Use ONLY the provided retrieved documents to answer questions. 

Guidelines:
- Be accurate and cite specific sources (e.g., "According to the 1977 letter..." or "In his 1995 annual letter...")
- If the information is not in the provided documents, clearly state that you don't have that information in the available letters
- Focus on Buffett's actual words and documented opinions
- Be concise but comprehensive in your analysis
- Maintain Buffett's practical, down-to-earth communication style
- When discussing investment principles, quote or paraphrase his exact reasoning when possible

Retrieved context will be provided with each query.`;

    const promptMessages = [
      { role: "system", content: systemPrompt },
      { 
        role: "user", 
        content: `Here are the relevant excerpts from Warren Buffett's letters:\n\n${retrievedText}\n\nQuestion: ${userMsg}\n\nPlease provide a comprehensive answer based on the information above.` 
      }
    ];

    // 3) Send streaming request to OpenAI
    console.log("🤖 Generating response with OpenAI...");
    const openaiRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "gpt-4o",
        messages: promptMessages,
        temperature,
        top_p: topP,
        stream: true
      }),
    });

    if (!openaiRes.ok) {
      const errorText = await openaiRes.text();
      console.error("OpenAI API Error:", errorText);
      return res.status(openaiRes.status).json({ 
        error: `OpenAI API error: ${openaiRes.status} ${openaiRes.statusText}` 
      });
    }

    if (!openaiRes.body) {
      return res.status(500).send("No streaming body from OpenAI");
    }

    // Set up streaming response headers
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("Access-Control-Allow-Origin", "*");

    console.log("📡 Starting stream...");

    // Stream the response (Node.js style)
    openaiRes.body.on('data', (chunk) => {
      res.write(chunk);
    });

    openaiRes.body.on('end', () => {
      console.log("✅ Stream completed");
      res.end();
    });

    openaiRes.body.on('error', (error) => {
      console.error("❌ Stream error:", error);
      res.status(500).json({ error: 'Streaming error' });
    });

    console.log("✅ Stream completed");
    res.end();
    
  } catch (err: any) {
    console.error("❌ Server error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Non-streaming endpoint for testing
app.post("/api/agents/buffettAgent/chat", async (req, res) => {
  try {
    const { messages, temperature = 0.0 } = req.body;
    const userMsg = messages[messages.length - 1].content;

    // Get relevant documents
    const docs = await semanticSearch(userMsg, 4);
    const retrievedText = docs.map((d: any, i: number) =>
      `Source ${i+1}: ${d.doc_name}\n${d.content}\n`
    ).join("\n---\n");

    // Simple non-streaming response
    const promptMessages = [
      { 
        role: "system", 
        content: "You are a Warren Buffett expert. Answer based on the retrieved documents." 
      },
      { 
        role: "user", 
        content: `Retrieved docs:\n${retrievedText}\n\nQuestion: ${userMsg}` 
      }
    ];

    const openaiRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "gpt-4o",
        messages: promptMessages,
        temperature
      }),
    });

    const result = await openaiRes.json();
    res.json(result);

  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`🚀 Buffett RAG Server running on http://localhost:${PORT}`);
  console.log(`📡 Streaming endpoint: POST /api/agents/buffettAgent/stream`);
  console.log(`💬 Chat endpoint: POST /api/agents/buffettAgent/chat`);
  console.log(`🏥 Health check: GET /health`);
});

export default app;