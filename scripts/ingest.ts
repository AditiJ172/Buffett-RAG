// scripts/ingest.ts
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import fetch from "node-fetch";
import { Client } from "pg";

dotenv.config();

const DATA_DIR = "C:\\Users\\Admin\\buffett-rag\\data\\letters";
const DB_URL = process.env.DATABASE_URL!;
const OPENAI_KEY = process.env.OPENAI_API_KEY!;
const EMBEDDING_MODEL = "text-embedding-3-small";
const EMBEDDING_DIM = 1536;

// We'll import pdf-text-extract dynamically to avoid module issues
let pdfExtract: any = null;

function chunkText(text: string, chunkSize = 1800, overlap = 200) {
  const chunks: string[] = [];
  let i = 0;
  while (i < text.length) {
    chunks.push(text.slice(i, i + chunkSize));
    i += chunkSize - overlap;
  }
  return chunks;
}

async function getEmbedding(text: string) {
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
    console.error("Error getting embedding:", error);
    throw error;
  }
}

async function loadPdfExtract() {
  if (!pdfExtract) {
    try {
      pdfExtract = (await import("pdf-text-extract")).default;
      console.log("✅ pdf-text-extract loaded successfully");
    } catch (error: any) {
      console.error("❌ Failed to load pdf-text-extract:", error.message);
      console.log("Please install it with: npm install pdf-text-extract");
      return false;
    }
  }
  return true;
}

async function parsePDFSafely(filePath: string): Promise<string> {
  console.log(`🔍 Attempting to parse PDF: ${path.basename(filePath)}`);
  
  // Load pdf-text-extract dynamically
  if (!(await loadPdfExtract())) {
    return "";
  }
  
  return new Promise((resolve) => {
    try {
      if (!fs.existsSync(filePath)) {
        throw new Error(`File does not exist: ${filePath}`);
      }
      
      const stats = fs.statSync(filePath);
      console.log(`📊 File size: ${stats.size} bytes`);
      
      if (stats.size === 0) {
        throw new Error("File is empty");
      }
      
      if (stats.size > 50 * 1024 * 1024) {
        throw new Error("File is too large (>50MB)");
      }
      
      console.log(`📖 Attempting to extract text...`);
      
      pdfExtract(filePath, (err: Error | null, pages?: string[]) => {
        if (err) {
          console.error(`❌ Error parsing PDF ${path.basename(filePath)}:`, err.message);
          resolve("");
          return;
        }
        
        if (!pages || pages.length === 0) {
          console.warn(`⚠️ No pages extracted from ${path.basename(filePath)}`);
          resolve("");
          return;
        }
        
        const text = pages.join(" ").replace(/\s+/g, " ").trim();
        console.log(`✅ PDF parsed successfully`);
        console.log(`📄 Pages: ${pages.length}, Text length: ${text.length}`);
        
        resolve(text);
      });
      
    } catch (error: any) {
      console.error(`❌ Error parsing PDF ${path.basename(filePath)}:`, error.message);
      resolve("");
    }
  });
}

async function main() {
  if (!DB_URL) {
    console.error("❌ DATABASE_URL environment variable is required");
    process.exit(1);
  }
  if (!OPENAI_KEY) {
    console.error("❌ OPENAI_API_KEY environment variable is required");
    process.exit(1);
  }

  console.log("🚀 Starting PDF ingestion process...");
  
  const pg = new Client({ connectionString: DB_URL });
  
  try {
    await pg.connect();
    console.log("✅ Connected to database");

    try {
      await pg.query(`CREATE EXTENSION IF NOT EXISTS vector;`);
    } catch (extError: any) {
      console.warn("⚠️ Could not create vector extension (might already exist):", extError.message);
    }

    await pg.query(`
      CREATE TABLE IF NOT EXISTS documents (
        id SERIAL PRIMARY KEY,
        doc_name TEXT,
        chunk_id INT,
        content TEXT,
        metadata JSONB,
        embedding vector(${EMBEDDING_DIM})
      );
    `);
    console.log("✅ Database table ready");

    console.log("📁 Looking for PDFs in:", DATA_DIR);

    if (!fs.existsSync(DATA_DIR)) {
      console.error("❌ DATA_DIR does not exist:", DATA_DIR);
      console.log("Please ensure the directory exists and contains PDF files");
      console.log("Expected structure:");
      console.log("buffett-rag/");
      console.log("├─ data/");
      console.log("│  └─ letters/  ← PDF files go here");
      console.log("└─ scripts/");
      process.exit(1);
    }

    const allFiles = fs.readdirSync(DATA_DIR);
    console.log("📄 All files in directory:", allFiles);

    const pdfFiles = allFiles.filter(f => f.toLowerCase().endsWith(".pdf"));
    console.log("🎯 Found PDF files:", pdfFiles);

    if (pdfFiles.length === 0) {
      console.error("❌ No PDF files found in the directory");
      console.log("Please add PDF files to:", DATA_DIR);
      process.exit(1);
    }

    const filesToProcess = pdfFiles; // Process all files
    console.log("🧪 Processing files (test mode - first file only):", filesToProcess);

    let processedFiles = 0;
    let totalChunks = 0;

    for (const file of filesToProcess) {
      const filePath = path.join(DATA_DIR, file);
      console.log(`\n🔄 Processing: ${file}`);
      
      try {
        const text = await parsePDFSafely(filePath);
        
        if (!text || text.length === 0) {
          console.warn(`⚠️ No text extracted from ${file}, skipping...`);
          continue;
        }
        
        if (text.length < 100) {
          console.warn(`⚠️ Very little text extracted from ${file} (${text.length} chars), might be an image-based PDF`);
        }
        
        console.log(`📝 Extracted text length: ${text.length} characters`);
        console.log(`📝 Sample text: "${text.substring(0, 200)}..."`);
        
        const chunks = chunkText(text, 1800, 200);
        console.log(`📦 Created ${chunks.length} chunks`);

        for (let i = 0; i < chunks.length; i++) {
          const chunk = chunks[i].trim();
          
          if (!chunk || chunk.length < 50) {
            console.warn(`⚠️ Skipping short/empty chunk ${i} in ${file}`);
            continue;
          }
          
          console.log(`🔮 Getting embedding for ${file} chunk ${i+1}/${chunks.length}...`);
          
          try {
            const emb = await getEmbedding(chunk);
            
            // Convert embedding array to the format pgvector expects
            const vectorString = '[' + emb.join(',') + ']';
            
            await pg.query(
              `INSERT INTO documents (doc_name, chunk_id, content, metadata, embedding)
               VALUES ($1, $2, $3, $4, $5)`,
              [file, i, chunk, JSON.stringify({ 
                source: file, 
                chunk_length: chunk.length,
                total_chunks: chunks.length,
                file_size: fs.statSync(filePath).size
              }), vectorString]
            );
            
            console.log(`✅ Inserted ${file} chunk ${i+1}/${chunks.length}`);
            totalChunks++;
            
            await new Promise(resolve => setTimeout(resolve, 100));
            
          } catch (embError: any) {
            console.error(`❌ Failed to process chunk ${i} for ${file}:`, embError.message);
            continue;
          }
        }
        
        processedFiles++;
        console.log(`🎉 Successfully processed: ${file} (${chunks.length} chunks)`);
        
      } catch (error: any) {
        console.error(`❌ Error processing file ${file}:`, error.message);
        continue;
      }
    }

    console.log(`\n📊 FINAL SUMMARY:`);
    console.log(`✅ Files processed: ${processedFiles}/${filesToProcess.length}`);
    console.log(`📦 Total chunks inserted: ${totalChunks}`);
    
    if (processedFiles === 0) {
      console.error("❌ No files were successfully processed!");
      console.log("\n🔧 TROUBLESHOOTING STEPS:");
      console.log("1. Check if PDF files are corrupted by opening them manually");
      console.log("2. Try: npm uninstall pdf-parse && npm install pdf-parse@1.1.1");
      console.log("3. Make sure your PDFs contain actual text (not just images)");
      process.exit(1);
    }

    console.log("🎉 Ingestion completed successfully!");
    
  } catch (error: any) {
    console.error("💥 Fatal error during ingestion:", error);
    process.exit(1);
  } finally {
    await pg.end();
    console.log("🔌 Database connection closed");
  }
}

process.on('unhandledRejection', (reason, promise) => {
  console.error('💥 Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

main().catch((e: any) => { 
  console.error("💥 Main function error:", e); 
  process.exit(1); 
});