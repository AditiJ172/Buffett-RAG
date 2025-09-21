// src/tools/vectorSearch.ts
import dotenv from "dotenv";
import fetch from "node-fetch";
import { Client } from "pg";

dotenv.config();

const DB_URL = process.env.DATABASE_URL!;
const OPENAI_KEY = process.env.OPENAI_API_KEY!;
const EMBEDDING_MODEL = "text-embedding-3-small";

export async function getEmbedding(text: string): Promise<number[]> {
  try {
    const res = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { 
        "Content-Type": "application/json", 
        Authorization: `Bearer ${OPENAI_KEY}` 
      },
      body: JSON.stringify({ model: EMBEDDING_MODEL, input: text }),
    });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`OpenAI API error: ${res.status} ${res.statusText} - ${errorText}`);
    }

    const j: any = await res.json();
    return j.data[0].embedding as number[];
  } catch (error: any) {
    console.error("Error getting embedding:", error.message);
    throw error;
  }
}

export async function semanticSearch(query: string, topK = 4) {
  console.log(`🔍 Searching for: "${query}" (top ${topK} results)`);
  
  try {
    // Get embedding for the query
    const qemb = await getEmbedding(query);
    console.log(`✅ Query embedding generated (${qemb.length} dimensions)`);

    // Convert embedding to pgvector format
    const vectorString = '[' + qemb.join(',') + ']';
    
    const pg = new Client({ connectionString: DB_URL });
    await pg.connect();
    console.log(`✅ Connected to database`);

    // Use cosine distance operator <-> for similarity search
    const res = await pg.query(
      `SELECT doc_name, chunk_id, content, metadata, 
              (embedding <-> $1::vector) as distance
       FROM documents
       ORDER BY embedding <-> $1::vector
       LIMIT $2`,
      [vectorString, topK]
    );

    await pg.end();
    
    console.log(`✅ Found ${res.rows.length} similar chunks`);
    res.rows.forEach((row, i) => {
      console.log(`   ${i + 1}. ${row.doc_name} (chunk ${row.chunk_id}) - distance: ${row.distance}`);
    });

    return res.rows;
  } catch (error: any) {
    console.error("Error in semantic search:", error.message);
    throw error;
  }
}