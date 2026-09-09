export interface FallbackIntent {
  intent: string;
  metric: string;
  dimensions: string[];
  filters: Record<string, any>;
  timeRange: string;
  pipeline: any[];
  explanation: string;
}

export class FallbackHandler {
  public static getFallbackPlan(question: string): FallbackIntent {
    const q = question.toLowerCase();

    if (q.includes('decline') || q.includes('decrease') || q.includes('drop') || q.includes('why') || q.includes('root cause')) {
      return {
        intent: 'root_cause_analysis',
        metric: 'revenue',
        dimensions: ['month'],
        filters: {},
        timeRange: 'last_12_months',
        explanation: 'Group sales by month for the last 12 months to analyze revenue drops and empirical evidence breakdown.',
        pipeline: [
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m', date: '$date' } },
              revenue: { $sum: '$revenue' },
              unitsSold: { $sum: '$unitsSold' },
            },
          },
          { $sort: { _id: 1 } },
          { $limit: 12 },
        ],
      };
    }

    if (q.includes('monthly') || q.includes('12 months') || (q.includes('sales') && q.includes('month') && !q.includes('compare'))) {
      return {
        intent: 'monthly_sales_trend',
        metric: 'revenue',
        dimensions: ['month'],
        filters: {},
        timeRange: 'last_12_months',
        explanation: 'Group sales by month for the last 12 months and calculate total revenue and units sold.',
        pipeline: [
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m', date: '$date' } },
              revenue: { $sum: '$revenue' },
              unitsSold: { $sum: '$unitsSold' },
            },
          },
          { $sort: { _id: 1 } },
          { $limit: 12 },
        ],
      };
    }

    if (q.includes('region')) {
      return {
        intent: 'revenue_by_region',
        metric: 'revenue',
        dimensions: ['region'],
        filters: {},
        timeRange: 'all_time',
        explanation: 'Group sales by region and calculate total revenue and units sold.',
        pipeline: [
          {
            $group: {
              _id: '$region',
              revenue: { $sum: '$revenue' },
              unitsSold: { $sum: '$unitsSold' },
            },
          },
          { $sort: { revenue: -1 } },
        ],
      };
    }

    if (q.includes('top 5') || q.includes('top products') || q.includes('product')) {
      return {
        intent: 'top_products_ranking',
        metric: 'revenue',
        dimensions: ['product'],
        filters: {},
        timeRange: 'all_time',
        explanation: 'Group sales by product, rank by revenue in descending order, and limit to top 5.',
        pipeline: [
          {
            $group: {
              _id: '$product',
              category: { $first: '$category' },
              revenue: { $sum: '$revenue' },
              unitsSold: { $sum: '$unitsSold' },
            },
          },
          { $sort: { revenue: -1 } },
          { $limit: 5 },
        ],
      };
    }

    if (q.includes('category')) {
      return {
        intent: 'sales_by_category',
        metric: 'revenue',
        dimensions: ['category'],
        filters: {},
        timeRange: 'all_time',
        explanation: 'Group sales by category and aggregate total revenue and units sold.',
        pipeline: [
          {
            $group: {
              _id: '$category',
              revenue: { $sum: '$revenue' },
              unitsSold: { $sum: '$unitsSold' },
            },
          },
          { $sort: { revenue: -1 } },
        ],
      };
    }

    if (q.includes('compare') || q.includes('this month') || q.includes('last month')) {
      return {
        intent: 'current_vs_previous_month',
        metric: 'revenue',
        dimensions: ['month'],
        filters: {},
        timeRange: 'last_2_months',
        explanation: 'Group sales by month, sort descending, and return the 2 most recent months for MoM comparison.',
        pipeline: [
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m', date: '$date' } },
              revenue: { $sum: '$revenue' },
              unitsSold: { $sum: '$unitsSold' },
            },
          },
          { $sort: { _id: -1 } },
          { $limit: 2 },
        ],
      };
    }

    // Default fallback
    return {
      intent: 'general_sales_overview',
      metric: 'revenue',
      dimensions: ['month'],
      filters: {},
      timeRange: 'last_12_months',
      explanation: 'Aggregate total revenue by month for general performance analysis.',
      pipeline: [
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m', date: '$date' } },
            revenue: { $sum: '$revenue' },
            unitsSold: { $sum: '$unitsSold' },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 12 },
      ],
    };
  }
}
