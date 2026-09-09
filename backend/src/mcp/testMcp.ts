import { MCPServer } from './server/mcpServer.js';
import mongoose from 'mongoose';

async function runMcpTests() {
  console.log('🧪 Starting Phase 2 MCP Server Verification Tests...\n');
  const mcp = MCPServer.getInstance();

  // Test 1: get_schema() dynamic inspection
  console.log('🔍 TEST 1: Calling get_schema()...');
  const schemaResponse = await mcp.callTool('get_schema');
  console.log('📋 Dynamic Schema Response:\n', JSON.stringify(schemaResponse, null, 2));

  if (!schemaResponse.collections || !Array.isArray(schemaResponse.collections)) {
    throw new Error('❌ TEST 1 FAILED: get_schema() response missing "collections" array.');
  }

  const salesCollection = schemaResponse.collections.find((c: any) => c.name === 'sales');
  if (!salesCollection) {
    throw new Error('❌ TEST 1 FAILED: "sales" collection not found in dynamic schema output.');
  }

  const fieldNames = salesCollection.fields.map((f: any) => f.name);
  console.log('✅ TEST 1 PASSED: "sales" collection dynamically detected with fields:', fieldNames);

  // Test 2: execute_query() monthly revenue aggregation
  console.log('\n📊 TEST 2: Executing monthly revenue aggregation query via execute_query()...');
  const monthlyRevenuePipeline = [
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m', date: '$date' } },
        revenue: { $sum: '$revenue' },
        unitsSold: { $sum: '$unitsSold' },
      },
    },
    { $sort: { _id: 1 } },
  ];

  const queryResponse = await mcp.callTool('execute_query', {
    collection: 'sales',
    pipeline: monthlyRevenuePipeline,
  });

  console.log('📈 Query Response Summary:', {
    success: queryResponse.success,
    rowCount: queryResponse.rowCount,
    firstRow: queryResponse.data?.[0],
    lastRow: queryResponse.data?.[queryResponse.data?.length - 1],
  });

  if (!queryResponse.success || !queryResponse.data || queryResponse.data.length === 0) {
    throw new Error('❌ TEST 2 FAILED: execute_query failed or returned empty data.');
  }

  console.log('✅ TEST 2 PASSED: Monthly revenue aggregation returned', queryResponse.rowCount, 'months of data.');

  // Test 3: Security enforcement ($out rejection)
  console.log('\n🛡️ TEST 3: Testing security rejection for forbidden stage ($out)...');
  const maliciousOutResponse = await mcp.callTool('execute_query', {
    collection: 'sales',
    pipeline: [{ $out: 'unauthorized_table' }],
  });

  console.log('🛡️ Security Rejection Result:', maliciousOutResponse);
  if (maliciousOutResponse.success === true) {
    throw new Error('❌ TEST 3 FAILED: Forbidden $out stage was NOT blocked by QueryGuardian!');
  }
  console.log('✅ TEST 3 PASSED: Forbidden $out stage successfully blocked by QueryGuardian.');

  // Test 4: Security enforcement (arbitrary JS execution rejection)
  console.log('\n🛡️ TEST 4: Testing security rejection for arbitrary JS ($where)...');
  const maliciousJsResponse = await mcp.callTool('execute_query', {
    collection: 'sales',
    pipeline: [{ $match: { $where: 'function() { return true; }' } }],
  });

  console.log('🛡️ Security Rejection Result:', maliciousJsResponse);
  if (maliciousJsResponse.success === true) {
    throw new Error('❌ TEST 4 FAILED: Arbitrary JS execution was NOT blocked by QueryGuardian!');
  }
  console.log('✅ TEST 4 PASSED: Arbitrary JavaScript execution successfully blocked by QueryGuardian.');

  console.log('\n🎉 ALL PHASE 2 MCP SERVER VERIFICATION TESTS PASSED SUCCESSFULLY!\n');
  await mongoose.disconnect();
}

runMcpTests().catch((err) => {
  console.error('❌ MCP Verification Tests Failed:', err);
  process.exit(1);
});
