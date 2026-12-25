/**
 * Seeds the HR sample dataset (collection "hr_monthly"): one record per month, department,
 * location and level for Oct 2025 - Sep 2026. Only replaces hr_monthly; sales data is untouched.
 *
 * Built-in story for demos (latest month, 2026-09):
 * - Engineering overtime jumps ~60% (a release crunch).
 * - Hiring freezes in Sales, so hires drop sharply.
 * - Bangalore payroll rises after a pay revision.
 * Values use a fixed pseudo-random sequence, so every seed produces the same numbers.
 */
const mongoose = require('mongoose');
const { connectDB, disconnectDB } = require('./config');

const departments = { Engineering: 40, Sales: 25, Operations: 18, Support: 15, Finance: 8 };
const locations = { Bangalore: 0.4, Mumbai: 0.25, Delhi: 0.2, Remote: 0.15 };
const levels = { Junior: { share: 0.45, pay: 55000 }, Mid: { share: 0.35, pay: 95000 }, Senior: { share: 0.2, pay: 170000 } };
const months = ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];

let seed = 42;
const random = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

const seedHr = async () => {
  await connectDB();
  const collection = mongoose.connection.db.collection('hr_monthly');
  await collection.deleteMany({});

  const docs = [];
  months.forEach((month, index) => {
    const latest = index === months.length - 1;
    const growth = 1 + index * 0.012; // steady headcount growth
    for (const [department, baseHeadcount] of Object.entries(departments)) {
      for (const [location, locShare] of Object.entries(locations)) {
        for (const [level, { share, pay }] of Object.entries(levels)) {
          const headcount = Math.max(1, Math.round(baseHeadcount * locShare * share * growth * 3));
          let payRate = pay * (0.95 + random() * 0.1);
          if (latest && location === 'Bangalore') payRate *= 1.12;
          let hires = Math.round(headcount * 0.15 * (0.6 + random() * 0.8));
          if (latest && department === 'Sales') hires = Math.round(hires * 0.2);
          let overtime = headcount * (6 + random() * 6);
          if (department === 'Engineering' && latest) overtime *= 1.6;
          docs.push({
            month: new Date(`${month}-01T00:00:00.000Z`),
            department,
            location,
            level,
            payroll: Math.round(headcount * payRate),
            hires,
            overtimeHours: Math.round(overtime),
          });
        }
      }
    }
  });

  await collection.insertMany(docs);
  await collection.createIndex({ month: 1 });
  console.log(`✅ HR sample data seeded: ${docs.length} records in "hr_monthly".`);
  await disconnectDB();
};

if (require.main === module) {
  seedHr().catch((err) => {
    console.error('❌ HR seeding failed:', err);
    process.exit(1);
  });
}

module.exports = { seedHr };
