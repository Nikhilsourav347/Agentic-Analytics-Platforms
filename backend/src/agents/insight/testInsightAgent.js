const { OrchestratorAgent } = require('../orchestrator/orchestratorAgent');
const mongoose = require('mongoose');

async function runInsightAgentTests() {
  console.log('📊 Starting Phase 6 Insight + Visualization Agent Verification Suite...\n');

  const demoQuestions = [
    {
      question: 'Show monthly sales for the last 12 months.',
      expectedViz: 'line',
      expectedKeyword: 'Revenue',
    },
    {
      question: 'Show sales by region.',
      expectedViz: 'bar',
      expectedKeyword: 'Region',
    },
    {
      question: 'Show top 5 products.',
      expectedViz: 'bar',
      expectedKeyword: 'Product',
    },
    {
      question: 'Why did sales decrease?',
      expectedViz: 'line', // or bar/line
      expectedRcaKeywords: ['largest observed decline', 'possible contributing factor', 'evidence suggests'],
    },
  ];

  let passedCount = 0;

  for (let i = 0; i < demoQuestions.length; i++) {
    const item = demoQuestions[i];
    console.log(`==================================================`);
    console.log(`🧪 DEMO QUESTION ${i + 1}: "${item.question}"`);
    console.log(`==================================================`);

    try {
      const response = await OrchestratorAgent.process(item.question);

      console.log('📌 Visualization Output:', JSON.stringify(response.visualization, null, 2));
      console.log('📌 Insight Output:', JSON.stringify(response.insight, null, 2));

      if (!response.success || !response.visualization || !response.insight) {
        throw new Error('❌ Response missing visualization or insight object.');
      }

      // 1. Chart type verification
      if (item.expectedViz && response.visualization.type !== item.expectedViz) {
        console.warn(`⚠️ Chart type notice: expected "${item.expectedViz}", got "${response.visualization.type}".`);
      }

      // 2. RCA Non-Causal wording check
      if (item.expectedRcaKeywords) {
        const summaryLower = response.insight.summary.toLowerCase();
        const hasRcaKeyword = item.expectedRcaKeywords.some((kw) => summaryLower.includes(kw.toLowerCase()));
        if (!hasRcaKeyword) {
          throw new Error(`❌ RCA summary missing mandatory non-causal phrases (${item.expectedRcaKeywords.join(', ')}).`);
        }
        console.log('✅ Non-Causal RCA phrasing verified in summary!');
      }

      // 3. Evidence items check
      if (!response.insight.evidence || response.insight.evidence.length === 0) {
        throw new Error('❌ Insight evidence array is empty.');
      }

      console.log(`✅ DEMO QUESTION ${i + 1} PASSED!\n`);
      passedCount++;
    } catch (err) {
      console.error(`❌ DEMO QUESTION ${i + 1} FAILED:`, err.message);
      process.exitCode = 1;
    }
  }

  console.log(`==================================================`);
  console.log(`🎉 INSIGHT + VISUALIZATION AGENT VERIFICATION COMPLETE: ${passedCount}/${demoQuestions.length} PASSED!`);
  console.log(`==================================================\n`);

  await mongoose.disconnect();
}

runInsightAgentTests().catch((err) => {
  console.error('❌ Insight Verification Suite Error:', err);
  process.exit(1);
});
