const { OrchestratorAgent } = require('./orchestratorAgent');
const mongoose = require('mongoose');

async function runOrchestratorTests() {
  console.log('👑 Starting Phase 5 Orchestrator Agent Workflow Verification Tests...\n');

  const testQuestion = 'Show sales by region.';
  console.log(`==================================================`);
  console.log(`🧪 TESTING FULL WORKFLOW FOR QUESTION: "${testQuestion}"`);
  console.log(`==================================================\n`);

  try {
    const response = await OrchestratorAgent.process(testQuestion);

    console.log('📌 Full Orchestrator Response Payload:\n', JSON.stringify(response, null, 2));

    // Assertions
    if (!response.success) {
      throw new Error(`Orchestrator processing failed with error: ${response.error}`);
    }

    if (!response.schema || !response.schema.collections) {
      throw new Error('❌ Schema missing from Orchestrator response.');
    }
    console.log('✅ 1. MCP Schema Discovery confirmed:', response.schema.collections[0].name);

    if (!response.intent || !response.intent.intent) {
      throw new Error('❌ Intent plan missing from Orchestrator response.');
    }
    console.log('✅ 2. Intent Classification confirmed:', response.intent);

    if (!response.query || !response.query.pipeline) {
      throw new Error('❌ Query pipeline missing from Orchestrator response.');
    }
    console.log('✅ 3. Analytics Query Agent pipeline confirmed:', response.query.pipeline);

    if (!response.data || !response.data.rows || response.data.rows.length === 0) {
      throw new Error('❌ Data rows missing from Orchestrator response.');
    }
    console.log('✅ 4. MCP Data Execution confirmed:', response.data.rows.length, 'rows returned.');

    if (!response.insight || !response.insight.summary) {
      throw new Error('❌ Insight summary missing from Orchestrator response.');
    }
    console.log('✅ 5. Insight Agent synthesis confirmed:', response.insight.summary);

    if (!response.visualization || !response.visualization.type) {
      throw new Error('❌ Visualization configuration missing from Orchestrator response.');
    }
    console.log('✅ 6. Visualization configuration confirmed:', response.visualization);

    if (!response.trace || response.trace.length === 0) {
      throw new Error('❌ Agent execution trace missing from Orchestrator response.');
    }
    console.log('✅ 7. Agent execution trace confirmed with', response.trace.length, 'steps.');

    console.log('\n==================================================');
    console.log('🎉 ALL PHASE 5 ORCHESTRATOR VERIFICATION TESTS PASSED!');
    console.log('==================================================\n');
  } catch (err) {
    console.error('❌ Orchestrator Test Failed:', err);
    process.exitCode = 1;
  }

  await mongoose.disconnect();
}

runOrchestratorTests().catch((err) => {
  console.error('❌ Orchestrator Test Runner Error:', err);
  process.exit(1);
});
