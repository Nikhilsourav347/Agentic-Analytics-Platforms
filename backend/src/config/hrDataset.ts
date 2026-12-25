import { DatasetConfig, STANDARD_TIME_RANGES, standardIntents } from './dataset.js';

/**
 * Second sample dataset: monthly HR records per department, location and level. It exists to show
 * the platform is not tied to sales: no code mentions these fields. Seed it with `npm run seed:hr`.
 *
 * Only flow metrics (payroll paid, hires, overtime hours) are included because the templates sum
 * values across months; a stock like headcount would need averaging instead.
 */
const dimensions = [
  { name: 'department', type: 'string' as const, role: 'dimension' as const, label: 'department', plural: 'departments', aliases: ['department', 'departments', 'team', 'teams'], values: ['Engineering', 'Sales', 'Operations', 'Support', 'Finance'] },
  { name: 'location', type: 'string' as const, role: 'dimension' as const, label: 'location', plural: 'locations', aliases: ['location', 'locations', 'office', 'offices', 'city', 'cities'], values: ['Bangalore', 'Mumbai', 'Delhi', 'Remote'] },
  { name: 'level', type: 'string' as const, role: 'dimension' as const, label: 'level', plural: 'levels', aliases: ['level', 'levels', 'seniority', 'grade'], values: ['Junior', 'Mid', 'Senior'] },
];

export const hrDataset: DatasetConfig = {
  id: 'hr',
  title: 'HR',
  description: 'Monthly payroll, hiring and overtime by department, location and level.',
  currencySymbol: '₹',
  locale: 'en-IN',
  source: 'builtin',
  primaryCollection: 'hr_monthly',
  collections: {
    hr_monthly: {
      description: 'One document per month, department, location and level.',
      dateField: 'month',
      fields: [
        { name: '_id', type: 'objectId', role: 'id' },
        { name: 'month', type: 'date', role: 'date', description: 'First day of the month' },
        ...dimensions,
        { name: 'payroll', type: 'number', role: 'metric', label: 'Payroll', unit: 'currency', aliases: ['payroll', 'salary', 'salaries', 'pay', 'compensation', 'wage bill'] },
        { name: 'hires', type: 'number', role: 'metric', label: 'Hires', unit: 'count', unitLabel: 'hires', aliases: ['hires', 'hiring', 'new hires', 'recruits', 'joiners'] },
        { name: 'overtimeHours', type: 'number', role: 'metric', label: 'Overtime hours', unit: 'number', unitLabel: 'hours', aliases: ['overtime hours', 'overtime', 'extra hours'] },
      ],
    },
  },
  intents: standardIntents(dimensions, 'month'),
  timeRanges: STANDARD_TIME_RANGES,
  sampleQuestions: [
    'What was total payroll last month?',
    'Show monthly overtime for the last 12 months',
    'Which department has the highest payroll?',
    'Why did hires drop last month?',
    'Forecast payroll for next month',
    'Show overtime hours by location',
  ],
};
