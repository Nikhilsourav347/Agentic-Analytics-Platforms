import { InsightAgent } from './src/agents/insight/insightAgent.js';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

async function run() {
  console.log("Testing InsightAgent...");
  
  const question = "Why did sales decrease in South region?";
  const intent = { intent: 'decline_analysis', entities: [] };
  const pipeline: any[] = [];
  const data = {
    columns: ['_id', 'revenue', 'unitsSold'],
    rows: [
      { _id: 'North', revenue: 50000, unitsSold: 500 },
      { _id: 'South', revenue: 10000, unitsSold: 100 },
      { _id: 'East', revenue: 30000, unitsSold: 300 },
      { _id: 'West', revenue: 40000, unitsSold: 400 }
    ]
  };
  
  try {
    const result = await InsightAgent.analyze(question, intent, pipeline, data);
    console.log("\n--- InsightResult ---");
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error("Error running InsightAgent:", error);
  }
}

run();
