const { OrchestratorAgent } = require('./agents/orchestrator/orchestratorAgent');
const { AnalyticsQueryAgent } = require('./agents/query/analyticsQueryAgent');
const { InsightAgent } = require('./agents/insight/insightAgent');
const { LLMService } = require('./services/llm/llmService');
const { MCPServer } = require('./mcp/server/mcpServer');

async function runReliabilityChaosTests() {
  console.log('==================================================');
  console.log('PHASE 12 — HACKATHON RELIABILITY & CHAOS SUITE');
  console.log('==================================================\n');

  let passed = 0;
  let failed = 0;

  // --------------------------------------------------
  // TEST 1: LLM Offline / Ollama Unavailable Simulation
  // --------------------------------------------------
  console.log('🧪 Test 1: LLM Down / Ollama Offline Simulation...');
  const originalOllamaUrl = process.env.OLLAMA_URL;
  process.env.OLLAMA_URL = 'http://127.0.0.1:9999'; // Dead port

  try {
    const startTime = Date.now();
    const res1 = await OrchestratorAgent.process('Show monthly sales for the last 12 months', 'chaos-session-1');
    const elapsed = Date.now() - startTime;

    if (res1.success && res1.data && res1.data.rows.length > 0 && elapsed < 3000) {
      console.log(`   ✅ PASS: Fallback pipeline executed in ${elapsed}ms querying real MongoDB (${res1.data.rows.length} rows) without stalling.`);
      passed++;
    } else {
      console.error('   ❌ FAIL: LLM failure fallback did not return data or stalled.', res1.error);
      failed++;
    }
  } catch (err) {
    console.error('   ❌ FAIL: Unexpected crash during LLM failure:', err.message);
    failed++;
  }

  // Restore OLLAMA_URL for remaining tests
  process.env.OLLAMA_URL = originalOllamaUrl || 'http://127.0.0.1:11434';

  // --------------------------------------------------
  // TEST 2: LLM Invalid JSON / Prompt Noise Simulation
  // --------------------------------------------------
  console.log('\n🧪 Test 2: LLM Output Malformed / Invalid JSON Simulation...');
  const llmInstance = LLMService.getInstance();
  const originalGenerate = llmInstance.generate;

  // Mock LLM returning conversational non-JSON text
  llmInstance.generate = async () => 'Here is your summary: Sales are going well!';

  try {
    const res2 = await OrchestratorAgent.process('Show sales by region', 'chaos-session-2');
    if (res2.success && res2.data && res2.data.rows.length > 0) {
      console.log(`   ✅ PASS: Invalid JSON caught cleanly, fallback intent created, MongoDB queried (${res2.data.rows.length} rows).`);
      passed++;
    } else {
      console.error('   ❌ FAIL: Invalid JSON handling failed.', res2.error);
      failed++;
    }
  } catch (err) {
    console.error('   ❌ FAIL: Crash during invalid JSON simulation:', err.message);
    failed++;
  }

  // Restore generate method
  llmInstance.generate = originalGenerate;

  // --------------------------------------------------
  // TEST 3: Sales Decline Fallback Query (Ollama Offline)
  // --------------------------------------------------
  console.log('\n🧪 Test 3: Sales Decline Deterministic Fallback (LLM Offline)...');
  process.env.OLLAMA_URL = 'http://127.0.0.1:9999';

  try {
    const res3 = await OrchestratorAgent.process('Why did sales decrease?', 'chaos-session-3');
    if (res3.success && res3.insight && res3.insight.evidence.length > 0 && res3.insight.summary.includes('possible contributing factor')) {
      console.log('   ✅ PASS: Deterministic root cause analysis pipeline queried MongoDB, generated evidence, and enforced non-causal phrasing.');
      passed++;
    } else {
      console.error('   ❌ FAIL: Sales decline fallback did not succeed.', res3.error);
      failed++;
    }
  } catch (err) {
    console.error('   ❌ FAIL: Crash during sales decline fallback:', err.message);
    failed++;
  }

  process.env.OLLAMA_URL = originalOllamaUrl || 'http://127.0.0.1:11434';

  // --------------------------------------------------
  // TEST 4: Query Guardian Security Rejection Attack
  // --------------------------------------------------
  console.log('\n🧪 Test 4: Query Guardian Security Attack ($where Operator)...');
  try {
    // Inject invalid pipeline through Guardian directly
    const guardianResult = await AnalyticsQueryAgent.execute({
      question: 'Hacked query with $where',
      intent: { intent: 'sales_trend' },
      schema: { collections: [{ name: 'sales' }] },
    });

    // Create invalid execution to test validation block
    const mcpServer = MCPServer.getInstance();
    const badQuery = await mcpServer.callTool('execute_query', {
      collection: 'sales',
      pipeline: [{ $where: 'this.revenue > 0' }],
    });

    if (!badQuery.success && badQuery.error.includes('SECURITY_REJECTION')) {
      console.log(`   ✅ PASS: MCP Server blocked prohibited $where operator: "${badQuery.error}".`);
      passed++;
    } else {
      console.error('   ❌ FAIL: Security violation was not blocked as expected.', badQuery);
      failed++;
    }
  } catch (err) {
    console.error('   ❌ FAIL: Security test error:', err.message);
    failed++;
  }

  // --------------------------------------------------
  // TEST 5: Empty Dataset Graceful Handling
  // --------------------------------------------------
  console.log('\n🧪 Test 5: Empty Dataset Handling (Anti-Hallucination)...');
  try {
    const res5 = await InsightAgent.analyze(
      'Show sales for non-existent dimension',
      { intent: 'regional_analysis' },
      [],
      { columns: ['region', 'revenue'], rows: [] }
    );

    if (res5.insight.summary === 'Insufficient evidence.' && res5.insight.confidence === 0.0) {
      console.log('   ✅ PASS: Empty dataset correctly returned "Insufficient evidence." with 0.0 confidence.');
      passed++;
    } else {
      console.error('   ❌ FAIL: Empty dataset produced hallucinated summary.', res5);
      failed++;
    }
  } catch (err) {
    console.error('   ❌ FAIL: Empty dataset error:', err.message);
    failed++;
  }

  console.log('\n==================================================');
  console.log(`RELIABILITY HARDENING SUMMARY: ${passed}/${passed + failed} TESTS PASSED`);
  console.log('==================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runReliabilityChaosTests();
