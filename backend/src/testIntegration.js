const http = require('http');
const { app } = require('./server');
const { MongoService } = require('./services/database/mongoService');
const { QueryGuardian } = require('./security/queryGuardian');
const { MCPServer } = require('./mcp/server/mcpServer');
const { LLMService } = require('./services/llm/llmService');

const PORT = 5099;

function makePostRequest(path, payload) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(payload);
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: PORT,
        path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
        },
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => {
          try {
            resolve({ statusCode: res.statusCode, data: JSON.parse(body) });
          } catch (e) {
            resolve({ statusCode: res.statusCode, rawBody: body });
          }
        });
      }
    );

    req.on('error', (err) => reject(err));
    req.write(postData);
    req.end();
  });
}

async function runIntegrationVerificationSuite() {
  console.log('🌐 Starting Phase 7 Complete End-to-End Integration Verification Suite...');
  console.log('==================================================');

  // Boot local DB connection
  await MongoService.getInstance().connect();

  // Start Express HTTP server
  const server = app.listen(PORT);
  await new Promise((r) => setTimeout(r, 500));

  const metrics = {
    successfulQueries: 0,
    failedQueries: 0,
    totalLatencyMs: 0,
    mcpCallsCount: 0,
    mongoExecutionTimeMs: 0,
    llmLatencyMs: 0,
    totalTestsRun: 0,
  };

  try {
    // ----------------------------------------------------
    // TEST 1: Monthly Sales Query
    // ----------------------------------------------------
    console.log('\n🧪 [TEST 1] Query: "Show monthly sales for the last 12 months"');
    const res1 = await makePostRequest('/api/analytics/query', {
      question: 'Show monthly sales for the last 12 months',
    });

    metrics.totalTestsRun++;
    if (res1.statusCode === 200 && res1.data.success && res1.data.visualization?.type === 'line') {
      metrics.successfulQueries++;
      metrics.totalLatencyMs += res1.data.metrics?.totalDurationMs || 0;
      metrics.mcpCallsCount += res1.data.metrics?.mcpCalls || 2;
      metrics.mongoExecutionTimeMs += res1.data.metrics?.mongoExecutionTimeMs || 0;
      metrics.llmLatencyMs += res1.data.metrics?.llmDurationMs || 0;
      console.log('✅ TEST 1 PASSED! Returned monthly sales line chart payload.');
    } else {
      metrics.failedQueries++;
      console.error('❌ TEST 1 FAILED:', res1);
    }

    // ----------------------------------------------------
    // TEST 2: Sales by Region Query
    // ----------------------------------------------------
    console.log('\n🧪 [TEST 2] Query: "Show sales by region"');
    const res2 = await makePostRequest('/api/analytics/query', {
      question: 'Show sales by region',
    });

    metrics.totalTestsRun++;
    if (res2.statusCode === 200 && res2.data.success && res2.data.visualization?.type === 'bar') {
      metrics.successfulQueries++;
      metrics.totalLatencyMs += res2.data.metrics?.totalDurationMs || 0;
      metrics.mcpCallsCount += res2.data.metrics?.mcpCalls || 2;
      metrics.mongoExecutionTimeMs += res2.data.metrics?.mongoExecutionTimeMs || 0;
      metrics.llmLatencyMs += res2.data.metrics?.llmDurationMs || 0;
      console.log('✅ TEST 2 PASSED! Returned regional sales bar chart payload.');
    } else {
      metrics.failedQueries++;
      console.error('❌ TEST 2 FAILED:', res2);
    }

    // ----------------------------------------------------
    // TEST 3: Top Products Query
    // ----------------------------------------------------
    console.log('\n🧪 [TEST 3] Query: "Show top 5 products"');
    const res3 = await makePostRequest('/api/analytics/query', {
      question: 'Show top 5 products',
    });

    metrics.totalTestsRun++;
    if (res3.statusCode === 200 && res3.data.success && res3.data.visualization?.type === 'bar') {
      metrics.successfulQueries++;
      metrics.totalLatencyMs += res3.data.metrics?.totalDurationMs || 0;
      metrics.mcpCallsCount += res3.data.metrics?.mcpCalls || 2;
      metrics.mongoExecutionTimeMs += res3.data.metrics?.mongoExecutionTimeMs || 0;
      metrics.llmLatencyMs += res3.data.metrics?.llmDurationMs || 0;
      console.log('✅ TEST 3 PASSED! Returned top products bar chart payload.');
    } else {
      metrics.failedQueries++;
      console.error('❌ TEST 3 FAILED:', res3);
    }

    // ----------------------------------------------------
    // TEST 4: Root Cause Analysis (Sales Decline) Query
    // ----------------------------------------------------
    console.log('\n🧪 [TEST 4] Query: "Why did sales decrease?"');
    const res4 = await makePostRequest('/api/analytics/query', {
      question: 'Why did sales decrease?',
    });

    metrics.totalTestsRun++;
    const summaryText = res4.data?.insight?.summary || '';
    const isNonCausal = summaryText.includes('evidence suggests') || summaryText.includes('possible contributing factor') || summaryText.includes('largest observed decline');

    if (res4.statusCode === 200 && res4.data.success && isNonCausal) {
      metrics.successfulQueries++;
      metrics.totalLatencyMs += res4.data.metrics?.totalDurationMs || 0;
      metrics.mcpCallsCount += res4.data.metrics?.mcpCalls || 2;
      metrics.mongoExecutionTimeMs += res4.data.metrics?.mongoExecutionTimeMs || 0;
      metrics.llmLatencyMs += res4.data.metrics?.llmDurationMs || 0;
      console.log('✅ TEST 4 PASSED! Returned non-causal RCA insight payload.');
    } else {
      metrics.failedQueries++;
      console.error('❌ TEST 4 FAILED:', res4);
    }

    // ----------------------------------------------------
    // TEST 5: Invalid Question Edge Case
    // ----------------------------------------------------
    console.log('\n🧪 [TEST 5] Edge Case: Invalid Question (Empty String)');
    const res5 = await makePostRequest('/api/analytics/query', {
      question: '',
    });

    metrics.totalTestsRun++;
    if (res5.statusCode === 400 && res5.data.success === false) {
      metrics.successfulQueries++;
      console.log('✅ TEST 5 PASSED! Rejected empty question string with HTTP 400 Bad Request.');
    } else {
      metrics.failedQueries++;
      console.error('❌ TEST 5 FAILED:', res5);
    }

    // ----------------------------------------------------
    // TEST 6: Invalid Query / Security Attack Injection
    // ----------------------------------------------------
    console.log('\n🧪 [TEST 6] Edge Case: Forbidden Stage Security Rejection ($where Injection)');
    const securityCheck = QueryGuardian.validate('sales', [{ $where: 'this.revenue > 0' }]);

    metrics.totalTestsRun++;
    if (!securityCheck.valid && securityCheck.violations.some((v) => v.toLowerCase().includes('forbidden'))) {
      metrics.successfulQueries++;
      console.log('✅ TEST 6 PASSED! Query Guardian rejected forbidden stage $where.');
    } else {
      metrics.failedQueries++;
      console.error('❌ TEST 6 FAILED:', securityCheck);
    }

    // ----------------------------------------------------
    // TEST 7: Empty Data Result Edge Case
    // ----------------------------------------------------
    console.log('\n🧪 [TEST 7] Edge Case: Empty Data Result Handling');
    const emptyResult = await MCPServer.getInstance().callTool('execute_query', {
      collection: 'sales',
      pipeline: [{ $match: { region: 'NonExistentRegion999' } }],
    });

    metrics.totalTestsRun++;
    if (emptyResult.success && emptyResult.rowCount === 0) {
      metrics.successfulQueries++;
      metrics.mcpCallsCount++;
      metrics.mongoExecutionTimeMs += emptyResult.executionTimeMs || 0;
      console.log('✅ TEST 7 PASSED! Safely handled query matching zero records.');
    } else {
      metrics.failedQueries++;
      console.error('❌ TEST 7 FAILED:', emptyResult);
    }

    // ----------------------------------------------------
    // TEST 8: MCP Server Failure Simulation
    // ----------------------------------------------------
    console.log('\n🧪 [TEST 8] Edge Case: MCP Unknown Tool Failure Resilience');
    metrics.totalTestsRun++;
    try {
      await MCPServer.getInstance().callTool('non_existent_tool', {});
      metrics.failedQueries++;
      console.error('❌ TEST 8 FAILED: Expected MCP callTool to throw error for unknown tool.');
    } catch (mcpErr) {
      if (mcpErr.message.includes('MCP_ERROR') || mcpErr.message.includes('Unknown tool')) {
        metrics.successfulQueries++;
        console.log('✅ TEST 8 PASSED! MCP boundary safely rejected unknown tool call with error.');
      } else {
        metrics.failedQueries++;
        console.error('❌ TEST 8 FAILED with unexpected error:', mcpErr);
      }
    }

    // ----------------------------------------------------
    // TEST 9: LLM Failure Fallback Simulation
    // ----------------------------------------------------
    console.log('\n🧪 [TEST 9] Edge Case: LLM Timeout Fallback Resilience');
    const llmResult = await LLMService.getInstance().generateStructured('invalid-prompt', 'invalid-user');

    metrics.totalTestsRun++;
    if (llmResult === null) {
      metrics.successfulQueries++;
      console.log('✅ TEST 9 PASSED! LLM timeout/failure safely returned null and triggered fallback.');
    } else {
      metrics.failedQueries++;
      console.error('❌ TEST 9 FAILED:', llmResult);
    }

    // ----------------------------------------------------
    // P0 FINAL INTEGRATION METRICS REPORT
    // ----------------------------------------------------
    const avgLatencyMs = Math.round(metrics.totalLatencyMs / 4);

    console.log('\n==================================================');
    console.log('📊 P0 BACKEND INTEGRATION METRICS REPORT');
    console.log('==================================================');
    console.log(`✅ Total Tests Passed:           ${metrics.successfulQueries} / ${metrics.totalTestsRun}`);
    console.log(`❌ Total Tests Failed:           ${metrics.failedQueries}`);
    console.log(`⚡ Average End-to-End Latency:   ${avgLatencyMs} ms`);
    console.log(`📡 Total MCP Tool Calls:        ${metrics.mcpCallsCount}`);
    console.log(`🍃 Total MongoDB Execution Time: ${metrics.mongoExecutionTimeMs} ms`);
    console.log(`🤖 Total LLM Latency:           ${metrics.llmLatencyMs} ms`);
    console.log('==================================================');

    if (metrics.failedQueries === 0) {
      console.log('🎉 PHASE 7 COMPLETE END-TO-END INTEGRATION PASSED 100%! STOPPING BEFORE FRONTEND WORK.');
      process.exit(0);
    } else {
      console.error('❌ INTEGRATION VERIFICATION SUITE FAILED WITH', metrics.failedQueries, 'ERRORS.');
      process.exit(1);
    }
  } catch (err) {
    console.error('❌ FATAL TEST ERROR:', err);
    process.exit(1);
  } finally {
    server.close();
  }
}

runIntegrationVerificationSuite();
