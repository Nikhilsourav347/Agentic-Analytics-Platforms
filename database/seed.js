const { connectDB, disconnectDB } = require('./config');
const Sale = require('./models/Sale');

const seedDatabase = async () => {
  console.log('🌱 Starting MongoDB Data Seeding...');
  await connectDB();

  // Clear existing sales collection
  await Sale.deleteMany({});
  console.log('🧹 Existing sales records cleared.');

  const regions = ['North', 'South', 'East', 'West'];
  const products = ['Product A', 'Product B', 'Product C', 'Product D'];
  const categories = {
    'Product A': 'Electronics',
    'Product B': 'Software',
    'Product C': 'Services',
    'Product D': 'Electronics',
  };
  const segments = ['Retail', 'Enterprise', 'SMB'];

  // 12 Months: Oct 2025 - Sep 2026
  const months = [
    '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03',
    '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09',
  ];

  const salesDocs = [];

  months.forEach((monthStr, monthIdx) => {
    const daysInMonth = 28;
    const isPreviousMonth = monthIdx === 10; // 2026-08
    const isCurrentMonth = monthIdx === 11;  // 2026-09

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${monthStr}-${day < 10 ? '0' + day : day}`;
      const dateObj = new Date(dateStr);

      for (const region of regions) {
        for (const product of products) {
          const category = categories[product];
          // Use list positions, not name lengths: every product name has the same length, which
          // made this always pick the same segment as the insert filter below (only "Retail").
          const segment = segments[(day + products.indexOf(product) + 2 * regions.indexOf(region)) % segments.length];

          let weight = 1.0;

          // Introduce intentional pattern drop in month 12
          if (isCurrentMonth) {
            if (region === 'South') weight *= 0.69;      // -31% drop
            else if (region === 'North') weight *= 0.95;
            else weight *= 1.02;

            if (product === 'Product A') weight *= 0.68; // -32% drop
            else if (product === 'Product B') weight *= 0.96;

            if (segment === 'Retail') weight *= 0.79;    // -21% drop
          } else if (isPreviousMonth) {
            if (region === 'South') weight *= 1.15;
            if (product === 'Product A') weight *= 1.20;
          }

          const basePrice = product === 'Product A' ? 1200 : (product === 'Product B' ? 800 : 500);
          const units = Math.max(1, Math.round((Math.random() * 5 + 2) * weight));
          const rev = Math.round(units * basePrice * (0.9 + Math.random() * 0.2));

          // Insert subset to create ~350 realistic transactions across 12 months
          if ((day + region.length) % 3 === 0) {
            salesDocs.push({
              date: dateObj,
              region,
              product,
              category,
              revenue: rev,
              unitsSold: units,
              customerSegment: segment,
            });
          }
        }
      }
    }
  });

  const inserted = await Sale.insertMany(salesDocs);
  console.log(`✅ MongoDB Data Foundation Seeded Successfully!`);
  console.log(`📊 Total Documents Inserted: ${inserted.length}`);

  await disconnectDB();
};

if (require.main === module) {
  seedDatabase().catch((err) => {
    console.error('❌ Seeding Failed:', err);
    process.exit(1);
  });
}

module.exports = seedDatabase;
