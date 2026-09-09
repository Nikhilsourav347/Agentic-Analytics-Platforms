const { AnalyticsQueryAgent } = require('./analyticsQueryAgent');
const mongoose = require('mongoose');

async function runAgentTests() {
  console.log('🤖 Starting Phase 4 AnalyticsQueryAgent Verification Tests...\n');

  const testQuestions = [
    'Show monthly sales for the last 12 months.',
    'Show sales by region.',
    'Show top 5 products.',
    'Show sales by category.',
    'Compare this month with last month.',
  ];

  let passedCount = 0;

  for (let i = 0; i < testQuestions.length; i++) {
    const q = testQuestions[i];
    console.log(`==================================================`);
    console.log(`🧪 QUESTION ${i + 1}: "${q}"`);
    console.log(`==================================================`);

    try {
      const result = await AnalyticsQueryAgent.execute({ question: q });

      console.log('📌 Response Overview:', {
        success: result.success,
        collection: result.collection,
        explanation: result.explanation,
        rowCount: result.data?.rows?.length,
        columns: result.data?.columns,
      });

      console.log('🔍 Pipeline Stage Count:', result.pipeline?.length);
      console.log('📄 Generated Pipeline:', JSON.stringify(result.pipeline, null, 2));

      if (result.data?.rows && result.data.rows.length > 0) {
        console.log('📊 Sample First Row:', result.data.rows[0]);
      }

      if (!result.success || !result.data?.rows || result.data.rows.length === 0) {
        throw new Error(`Test failed for question "${q}": empty data or failure status returned.`);
      }

      console.log(`✅ QUESTION ${i + 1} PASSED!\n`);
      passedCount++;
    } catch (err) {
      console.error(`❌ QUESTION ${i + 1} FAILED:`, err.message);
      process.exitCode = 1;
    }
  }

  console.log(`==================================================`);
  console.log(`🎉 ANALYTICS QUERY AGENT VERIFICATION COMPLETE: ${passedCount}/${testQuestions.length} PASSED!`);
  console.log(`==================================================\n`);

  await mongoose.disconnect();
}

runAgentTests().catch((err) => {
  console.error('❌ Agent Test Execution Error:', err);
  process.exit(1);
});
