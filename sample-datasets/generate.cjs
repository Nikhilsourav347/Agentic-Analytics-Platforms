const { writeFileSync } = require('node:fs');
const { join } = require('node:path');

function random(seed) {
  return (min, max) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return min + Math.floor(seed / 2 ** 32 * (max - min + 1));
  };
}
const month = (m) => new Date(Date.UTC(2025, 9 + m, 1)).toISOString().slice(0, 7);
const day = (m, d) => month(m) + '-' + String(d).padStart(2, '0');
const products = ['Desk Hub', 'Travel Dock', 'Studio Display', 'Team License', 'Secure Backup', 'Setup Package'];
const categories = ['Hardware', 'Hardware', 'Hardware', 'Software', 'Software', 'Services'];
const departments = ['Engineering', 'Operations', 'Sales', 'Finance', 'Support'];
const locations = ['Bengaluru', 'Hyderabad', 'Pune', 'Chennai'];
const regions = ['South', 'West', 'North', 'East'];
const season = [1.05, 1.18, 1.32, 0.86, 0.9, 1.12, 0.94, 1, 0.88, 1.06, 1.14, 1.01];
const rows = (monthly, build) => Array.from({ length: 12 * monthly }, (_, i) => build(Math.floor(i / monthly), i % monthly));

function save(file, fields, records) {
  writeFileSync(join(__dirname, file + '.csv'), [fields, ...records].map((row) => row.join(',')).join('\n') + '\n');
}

const sales = random(701);
save('sales', ['date', 'product', 'category', 'region', 'customerSegment', 'unitsSold', 'revenue'], rows(80, (m, i) => {
  const p = sales(0, products.length - 1), r = i % 4, s = sales(0, 2);
  const drop = m === 11 ? (r === 0 ? 0.28 : 0.66) : 1;
  const units = i % 37 === 0 ? 0 : Math.round(sales(3, 46) * season[m] * (1 + m / 34) * (1 + (3 - r) / 9) * drop);
  const revenue = units * ([1240, 850, 3780, 560, 480, 1600][p] + sales(-75, 100)) * (s + 2);
  return [day(m, sales(1, 28)), products[p], categories[p], regions[r], ['Retail', 'SMB', 'Enterprise'][s], units, revenue];
}));

const hr = random(1924);
save('hr_monthly', ['month', 'department', 'location', 'level', 'payroll', 'hires', 'overtimeHours'], rows(80, (m, i) => {
  const d = i % 5, l = Math.floor(i / 5) % 4, level = Math.floor(i / 20);
  const payroll = Math.round(hr(80, 155) * 1000 * (1 + level * 0.65) * (1 + m / 46) * (1 + (4 - d) / 8));
  const hires = hr(0, d === 0 ? 7 : 4);
  const overtime = i % 17 === 0 ? 0 : Math.round(hr(4, 44) * season[m] * (d === 1 ? 2.1 : 1) + (m === 4 && d === 4 ? 150 : 0));
  return [month(m), departments[d], locations[l], ['Associate', 'Mid', 'Senior', 'Lead'][level], payroll, hires, overtime];
}));

const inventory = random(329);
save('inventory', ['date', 'product', 'category', 'warehouse', 'stockReceived', 'stockDispatched', 'damagedUnits'], rows(72, (m, i) => {
  const p = inventory(0, products.length - 1), w = i % 4;
  const received = i % 23 === 0 ? 0 : Math.round(inventory(12, 145) * season[m] * (1 + w / 4));
  const dispatched = Math.round(inventory(0, 135) * (1 + m / 22) * (1 + w / 6));
  const damaged = i % 5 === 0 ? 0 : inventory(0, 5) + (m === 6 && w === 2 && i % 7 === 0 ? 52 : 0);
  return [day(m, inventory(1, 28)), products[p], categories[p], ['Harbor', 'Airport', 'Central', 'Riverside'][w], received, dispatched, damaged];
}));

const expenses = random(4431);
save('expenses', ['date', 'department', 'expenseCategory', 'location', 'amount'], rows(75, (m, i) => {
  const d = i % 5, c = expenses(0, 4);
  const rates = [180, 375, 245, 720, 110];
  const amount = i % 41 === 0 ? 0 : Math.round(rates[c] * expenses(4, 34) * season[m] * (1 - m / 54) * (1 + d / 5)) +
    (m === 9 && i === 44 ? 98000 : 0);
  return [day(m, expenses(1, 28)), departments[d], ['Travel', 'Software', 'Supplies', 'Facilities', 'Training'][c], locations[i % 4], amount];
}));
