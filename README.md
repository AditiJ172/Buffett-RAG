# Buffett RAG System - Setup Instructions

## Prerequisites
- Node.js 20.9.0 or higher
- PostgreSQL with pgvector extension
- OpenAI API account

## Quick Setup

### 1. Clone Repository
```bash
git clone <your-repo-url>
cd buffett-rag
npm install
```

### 2. Database Setup
Start PostgreSQL with pgvector:
```bash
docker run -d --name pgvector-db -p 5432:5432 \
  -e POSTGRES_PASSWORD=password \
  pgvector/pgvector:pg16
```

Create database:
```bash
psql -h localhost -U postgres -W
# password: password
CREATE DATABASE mastra_rag;
\c mastra_rag
CREATE EXTENSION IF NOT EXISTS vector;
```

### 3. Environment Configuration
Create `.env` file in project root:
```
OPENAI_API_KEY=your_openai_api_key_here
DATABASE_URL=postgresql://postgres:password@localhost:5432/mastra_rag
PORT=4111
```

**Get OpenAI API Key:**
1. Visit https://platform.openai.com/api-keys
2. Create new secret key
3. Replace `your_openai_api_key_here` with your key

### 4. Data Ingestion
Add PDF files to `data/letters/` directory, then run:
```bash
npx ts-node scripts/ingest.ts
```

### 5. Start Server
```bash
npx ts-node src/server.ts
```

### 6. Test the System

**Web Interface:** Visit http://localhost:4111

**API Testing with cURL:**
```bash
curl -X POST http://localhost:4111/api/agents/buffettAgent/chat \
  -H "Content-Type: application/json" \
  -d '{"messages": [{"role":"user","content":"What does Buffett think about cryptocurrency?"}]}'
```

**Health Check:**
```bash
curl http://localhost:4111/health
```

## Project Structure
```
buffett-rag/
├── data/letters/              # PDF files go here
├── scripts/
│   └── ingest.ts             # PDF ingestion script
├── src/
│   ├── server.ts             # Main server
│   └── mastra/tools/
│       └── vectorSearch.ts   # Vector search functionality
├── public/
│   └── index.html           # Web interface
├── package.json
├── tsconfig.json
└── .env                     # Environment variables (create this)
```

## Sample Questions to Test
- "What does Warren Buffett think about cryptocurrency?"
- "How does Buffett evaluate companies?"
- "What are Buffett's thoughts on diversification?"
- "What does Buffett say about market timing?"

## Troubleshooting

### Common Issues
1. **API Key Error**: Ensure valid OpenAI API key in `.env`
2. **Database Connection**: Verify PostgreSQL is running and accessible
3. **No Data**: Run ingestion script after adding PDF files to `data/letters/`
4. **Port Conflicts**: Change PORT in `.env` if 4111 is occupied

### Dependencies
If you encounter module issues, ensure all dependencies are installed:
```bash
npm install cors @types/cors
```

## Technical Details
- **Backend**: Node.js with TypeScript, Express.js
- **Database**: PostgreSQL with pgvector for vector similarity search
- **AI**: OpenAI GPT-4o for generation, text-embedding-3-small for embeddings
- **Frontend**: Vanilla JavaScript with React CDN

## Cost Considerations
- OpenAI API usage: ~$0.10 per query (embedding + generation)
- Embedding generation: ~$0.0001 per 1K tokens
- GPT-4o: ~$0.005-0.015 per 1K tokens

## Architecture Overview
1. **PDF Ingestion**: Extract text, chunk, generate embeddings, store in PostgreSQL
2. **Query Processing**: Convert user query to embedding vector
3. **Retrieval**: Find semantically similar document chunks using cosine similarity
4. **Generation**: Use retrieved context + query to generate response with GPT-4o
5. **Response**: Stream or return complete response to user