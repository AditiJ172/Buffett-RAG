// test-search.ts
import { semanticSearch } from "./src/mastra/tools/vectorSearch";

async function test() {
  console.log("🧪 Testing semantic search...");
  
  try {
    console.log("\n1. Testing crypto query...");
    const results1 = await semanticSearch("What does Buffett think about cryptocurrency?", 3);
    console.log("Results:", results1.length);
    results1.forEach((r, i) => {
      console.log(`${i+1}. ${r.doc_name} - Distance: ${r.distance}`);
      console.log(`   Content preview: ${r.content.substring(0, 200)}...`);
    });

    console.log("\n2. Testing investment philosophy query...");
    const results2 = await semanticSearch("What are Buffett's investment principles?", 3);
    console.log("Results:", results2.length);
    results2.forEach((r, i) => {
      console.log(`${i+1}. ${r.doc_name} - Distance: ${r.distance}`);
      console.log(`   Content preview: ${r.content.substring(0, 200)}...`);
    });

    console.log("\n✅ Search test completed successfully!");
    
  } catch (error) {
    console.error("❌ Error during search test:", error);
  }
}

test();