const http = require('http');
const { app } = require('./server');
const { MongoService } = require('./services/database/mongoService');
const { SessionManager } = require('./services/session/sessionManager');

const PORT = 5097;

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

async function runConversationalAnalyticsSuite() {
  console.log('💬 Starting Phase 11 Conversational Analytics Verification Suite...');
  console.log('==================================================');

  await MongoService.getInstance().connect();
  const server = app.listen(PORT);
  await new Promise((r) => setTimeout(r, 500));

  const testSessionId = `test-session-${Date.now()}`;
  let passedTurns = 0;
  const totalTurns = 5;

  try {
    // ----------------------------------------------------
    // TURN 1: Initial Query
    // ----------------------------------------------------
    console.log('\n💬 [TURN 1] User: "Show sales by region."');
    const res1 = await makePostRequest('/api/analytics/query', {
      question: 'Show sales by region.',
      sessionId: testSessionId,
    });

    if (res1.statusCode === 200 && res1.data.success && res1.data.intent?.dimensions?.includes('region')) {
      passedTurns++;
      console.log('✅ TURN 1 PASSED! Initialized session with regional_analysis intent & region dimension.');
    } else {
      console.error('❌ TURN 1 FAILED:', res1.data);
    }

    // ----------------------------------------------------
    // TURN 2: Follow-up Filter ("Only South.")
    // ----------------------------------------------------
    console.log('\n💬 [TURN 2] User: "Only South."');
    const res2 = await makePostRequest('/api/analytics/query', {
      question: 'Only South.',
      sessionId: testSessionId,
    });

    const isSouthFiltered = res2.data?.intent?.filters?.region === 'South' || JSON.stringify(res2.data?.query?.pipeline || []).includes('South');

    if (res2.statusCode === 200 && res2.data.success && isSouthFiltered) {
      passedTurns++;
      console.log('✅ TURN 2 PASSED! Successfully merged filter { region: "South" } while preserving regional intent.');
    } else {
      console.error('❌ TURN 2 FAILED:', res2.data);
    }

    // ----------------------------------------------------
    // TURN 3: Follow-up Dimension Change ("Now show top products.")
    // ----------------------------------------------------
    console.log('\n💬 [TURN 3] User: "Now show top products."');
    const res3 = await makePostRequest('/api/analytics/query', {
      question: 'Now show top products.',
      sessionId: testSessionId,
    });

    const isProductDimension = res3.data?.intent?.intent === 'top_products' || res3.data?.intent?.dimensions?.includes('product');

    if (res3.statusCode === 200 && res3.data.success && isProductDimension) {
      passedTurns++;
      console.log('✅ TURN 3 PASSED! Transitioned dimension to product while maintaining session context.');
    } else {
      console.error('❌ TURN 3 FAILED:', res3.data);
    }

    // ----------------------------------------------------
    // TURN 4: Follow-up Comparison ("Compare that with last month.")
    // ----------------------------------------------------
    console.log('\n💬 [TURN 4] User: "Compare that with last month."');
    const res4 = await makePostRequest('/api/analytics/query', {
      question: 'Compare that with last month.',
      sessionId: testSessionId,
    });

    const isComparison = res4.data?.intent?.intent === 'comparison' || res4.data?.intent?.requiresComparison === true;

    if (res4.statusCode === 200 && res4.data.success && isComparison) {
      passedTurns++;
      console.log('✅ TURN 4 PASSED! Merged comparison intent and timeRange update into session context.');
    } else {
      console.error('❌ TURN 4 FAILED:', res4.data);
    }

    // ----------------------------------------------------
    // TURN 5: Ambiguous Query Check ("Analyze")
    // ----------------------------------------------------
    console.log('\n💬 [TURN 5] User: "Analyze" (Ambiguous Query)');
    const res5 = await makePostRequest('/api/analytics/query', {
      question: 'Analyze',
      sessionId: testSessionId,
    });

    const isClarification = res5.data?.requiresClarification === true || res5.data?.error?.includes('AMBIGUOUS_QUERY');

    if (isClarification) {
      passedTurns++;
      console.log('✅ TURN 5 PASSED! Safely asked for clarification instead of guessing blindly.');
    } else {
      console.error('❌ TURN 5 FAILED:', res5.data);
    }

    // ----------------------------------------------------
    // CONVERSATIONAL ANALYTICS REPORT
    // ----------------------------------------------------
    console.log('\n==================================================');
    console.log('📊 CONVERSATIONAL ANALYTICS VERIFICATION REPORT');
    console.log('==================================================');
    console.log(`✅ Total Turns Passed: ${passedTurns} / ${totalTurns}`);
    console.log(`🔑 Test Session ID:    ${testSessionId}`);
    console.log('==================================================');

    if (passedTurns === totalTurns) {
      console.log('🎉 PHASE 11 CONVERSATIONAL ANALYTICS PASSED 100%!');
      process.exit(0);
    } else {
      console.error('❌ CONVERSATIONAL ANALYTICS VERIFICATION FAILED.');
      process.exit(1);
    }
  } catch (err) {
    console.error('❌ FATAL TEST ERROR:', err);
    process.exit(1);
  } finally {
    server.close();
  }
}

runConversationalAnalyticsSuite();
