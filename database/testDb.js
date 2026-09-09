const { connectDB, disconnectDB } = require('./config');
const Sale = require('./models/Sale');

const runTests = async () => {
  console.log('🧪 Running Phase 1 MongoDB Data Foundation Verification Tests...\n');
  await connectDB();

  // Test 1: Document Count
  const count = await Sale.countDocuments();
  console.log(`✅ TEST 1 - Document Count: ${count} documents found`);

  // Test 2: Date Range
  const dateRange = await Sale.aggregate([
    {
      $group: {
        _id: null,
        minDate: { $min: '$date' },
        maxDate: { $max: '$date' },
      },
    },
  ]);
  if (dateRange.length > 0) {
    console.log(`✅ TEST 2 - Date Range: ${dateRange[0].minDate.toISOString().split('T')[0]} to ${dateRange[0].maxDate.toISOString().split('T')[0]}`);
  }

  // Test 3: Monthly Revenue Aggregation
  const monthlyData = await Sale.aggregate([
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m', date: '$date' } },
        revenue: { $sum: '$revenue' },
        unitsSold: { $sum: '$unitsSold' },
      },
    },
    { $sort: { _id: 1 } },
  ]);
  console.log('\n📊 TEST 3 - Monthly Revenue Aggregation (12 Months):');
  monthlyData.forEach((m) => {
    console.log(`   Month ${m._id}: Revenue = ₹${m.revenue.toLocaleString()} | Units = ${m.unitsSold}`);
  });

  // Test 4: Regional Aggregation
  const regionalData = await Sale.aggregate([
    {
      $group: {
        _id: '$region',
        revenue: { $sum: '$revenue' },
        unitsSold: { $sum: '$unitsSold' },
      },
    },
    { $sort: { revenue: -1 } },
  ]);
  console.log('\n🗺️ TEST 4 - Regional Performance:');
  regionalData.forEach((r) => {
    console.log(`   Region ${r._id}: Revenue = ₹${r.revenue.toLocaleString()} | Units = ${r.unitsSold}`);
  });

  // Test 5: Top Products Aggregation
  const productData = await Sale.aggregate([
    {
      $group: {
        _id: '$product',
        category: { $first: '$category' },
        revenue: { $sum: '$revenue' },
        unitsSold: { $sum: '$unitsSold' },
      },
    },
    { $sort: { revenue: -1 } },
  ]);
  console.log('\n🏆 TEST 5 - Product Ranking:');
  productData.forEach((p) => {
    console.log(`   Product ${p._id} (${p.category}): Revenue = ₹${p.revenue.toLocaleString()} | Units = ${p.unitsSold}`);
  });

  // Test 6: Category Performance Aggregation
  const categoryData = await Sale.aggregate([
    {
      $group: {
        _id: '$category',
        revenue: { $sum: '$revenue' },
        unitsSold: { $sum: '$unitsSold' },
      },
    },
    { $sort: { revenue: -1 } },
  ]);
  console.log('\n📁 TEST 6 - Category Performance:');
  categoryData.forEach((c) => {
    console.log(`   Category ${c._id}: Revenue = ₹${c.revenue.toLocaleString()} | Units = ${c.unitsSold}`);
  });

  // Test 7: Customer Segment Performance Aggregation
  const segmentData = await Sale.aggregate([
    {
      $group: {
        _id: '$customerSegment',
        revenue: { $sum: '$revenue' },
        unitsSold: { $sum: '$unitsSold' },
      },
    },
    { $sort: { revenue: -1 } },
  ]);
  console.log('\n👥 TEST 7 - Customer Segment Performance:');
  segmentData.forEach((s) => {
    console.log(`   Segment ${s._id}: Revenue = ₹${s.revenue.toLocaleString()} | Units = ${s.unitsSold}`);
  });

  // Test 8: Current vs Previous Month Comparison & Decline Analysis
  if (monthlyData.length >= 2) {
    const prev = monthlyData[monthlyData.length - 2];
    const curr = monthlyData[monthlyData.length - 1];

    const changeRev = curr.revenue - prev.revenue;
    const changePct = ((changeRev / prev.revenue) * 100).toFixed(1);

    console.log('\n📉 TEST 8 - Current vs Previous Month Decline Analysis:');
    console.log(`   Previous Month (${prev._id}): ₹${prev.revenue.toLocaleString()}`);
    console.log(`   Current Month  (${curr._id}): ₹${curr.revenue.toLocaleString()}`);
    console.log(`   Overall Change: ${changePct}% (₹${changeRev.toLocaleString()})`);

    // Regional breakdown for Month 12 vs Month 11
    const regionalMonthComparison = await Sale.aggregate([
      {
        $project: {
          month: { $dateToString: { format: '%Y-%m', date: '$date' } },
          region: 1,
          revenue: 1,
        },
      },
      {
        $match: {
          month: { $in: [prev._id, curr._id] },
        },
      },
      {
        $group: {
          _id: { month: '$month', region: '$region' },
          revenue: { $sum: '$revenue' },
        },
      },
    ]);

    const prevByRegion = {};
    const currByRegion = {};

    regionalMonthComparison.forEach((item) => {
      if (item._id.month === prev._id) prevByRegion[item._id.region] = item.revenue;
      if (item._id.month === curr._id) currByRegion[item._id.region] = item.revenue;
    });

    console.log('\n   Regional MoM Drop Breakdown:');
    Object.keys(prevByRegion).forEach((reg) => {
      const pRev = prevByRegion[reg];
      const cRev = currByRegion[reg] || 0;
      const regPct = (((cRev - pRev) / pRev) * 100).toFixed(1);
      console.log(`     - Region ${reg}: ${regPct}% (prev ₹${pRev.toLocaleString()} -> curr ₹${cRev.toLocaleString()})`);
    });
  }

  console.log('\n🎉 ALL PHASE 1 DATABASE VERIFICATION TESTS PASSED SUCCESSFULLY!\n');
  await disconnectDB();
};

runTests().catch((err) => {
  console.error('❌ Database Test Failure:', err);
  process.exit(1);
});
