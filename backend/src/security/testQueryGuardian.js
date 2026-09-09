const { QueryGuardian } = require('./queryGuardian');

function runSecurityTests() {
  console.log('🛡️ Starting Phase 3 Query Guardian Security Verification Suite...\n');
  let passedCount = 0;
  let totalCount = 0;

  function assertCase(name, res, shouldPass, expectedViolationKeyword) {
    totalCount++;
    console.log(`--------------------------------------------------`);
    console.log(`🧪 TEST ${totalCount}: ${name}`);
    console.log(`   Result: valid = ${res.valid}, risk = "${res.risk}"`);
    console.log(`   Violations (${res.violations.length}):`, res.violations);

    if (shouldPass) {
      if (res.valid && res.risk === 'LOW' && res.violations.length === 0) {
        console.log(`✅ PASS: Valid query successfully approved.`);
        passedCount++;
      } else {
        console.error(`❌ FAIL: Valid query was incorrectly rejected!`);
        process.exitCode = 1;
      }
    } else {
      if (!res.valid && res.risk === 'HIGH' && res.violations.length > 0) {
        const matchesKeyword = expectedViolationKeyword
          ? res.violations.some((v) => v.toLowerCase().includes(expectedViolationKeyword.toLowerCase()))
          : true;

        if (matchesKeyword) {
          console.log(`✅ PASS: Dangerous query successfully blocked with violation containing "${expectedViolationKeyword}".`);
          passedCount++;
        } else {
          console.error(`❌ FAIL: Query blocked but missing expected keyword "${expectedViolationKeyword}".`);
          process.exitCode = 1;
        }
      } else {
        console.error(`❌ FAIL: Dangerous query was NOT blocked!`);
        process.exitCode = 1;
      }
    }
  }

  // 1. Valid Aggregation (Monthly Revenue) -> PASS
  const validPipeline = [
    { $match: { region: 'South' } },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m', date: '$date' } },
        totalRevenue: { $sum: '$revenue' },
        units: { $sum: '$unitsSold' },
      },
    },
    { $sort: { totalRevenue: -1 } },
    { $limit: 10 },
  ];
  assertCase('Valid Aggregation ($match, $group, $project, $sort, $limit)', QueryGuardian.validate('sales', validPipeline), true);

  // 2. $out -> BLOCK
  const outPipeline = [
    { $match: { region: 'South' } },
    { $out: 'stolen_sales_data' },
  ];
  assertCase('Forbidden Stage ($out)', QueryGuardian.validate('sales', outPipeline), false, '$out');

  // 3. $function -> BLOCK
  const functionPipeline = [
    {
      $project: {
        customCalc: {
          $function: {
            body: 'function(rev) { return rev * 2; }',
            args: ['$revenue'],
            lang: 'js',
          },
        },
      },
    },
  ];
  assertCase('Forbidden Operator ($function / JS)', QueryGuardian.validate('sales', functionPipeline), false, '$function');

  // 4. $where -> BLOCK
  const wherePipeline = [
    { $match: { $where: 'this.revenue > 1000' } },
  ];
  assertCase('Forbidden Operator ($where / JS)', QueryGuardian.validate('sales', wherePipeline), false, '$where');

  // 5. Unknown Collection -> BLOCK
  const unknownColPipeline = [
    { $match: { region: 'South' } },
  ];
  assertCase('Unknown Collection ("admin_users")', QueryGuardian.validate('admin_users', unknownColPipeline), false, 'Unknown collection');

  // 6. Unknown Field -> BLOCK
  const unknownFieldPipeline = [
    { $match: { malicious_injected_column: 'DROP TABLE' } },
  ];
  assertCase('Unknown Field ("malicious_injected_column")', QueryGuardian.validate('sales', unknownFieldPipeline), false, 'Unknown field');

  // 7. Unrecognized Operator -> BLOCK
  const unrecognizedOpPipeline = [
    { $project: { badRes: { $unrecognized_eval_operator: ['$revenue'] } } },
  ];
  assertCase('Unrecognized Operator ("$unrecognized_eval_operator")', QueryGuardian.validate('sales', unrecognizedOpPipeline), false, 'Unrecognized operator');

  // 8. Huge Limit -> BLOCK
  const hugeLimitPipeline = [
    { $match: { region: 'South' } },
    { $limit: 1000000 },
  ];
  assertCase('Huge Limit Stage ($limit: 1000000)', QueryGuardian.validate('sales', hugeLimitPipeline), false, 'Limit exceeded');

  console.log(`\n==================================================`);
  console.log(`🎉 SECURITY SUITE COMPLETE: ${passedCount}/${totalCount} TESTS PASSED!`);
  console.log(`==================================================\n`);

  if (passedCount !== totalCount) {
    process.exit(1);
  }
}

runSecurityTests();
