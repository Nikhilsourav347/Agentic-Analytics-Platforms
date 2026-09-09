const mongoose = require('mongoose');

const SaleSchema = new mongoose.Schema(
  {
    date: {
      type: Date,
      required: true,
      index: true,
    },
    region: {
      type: String,
      required: true,
      index: true,
      enum: ['North', 'South', 'East', 'West'],
    },
    product: {
      type: String,
      required: true,
      index: true,
      enum: ['Product A', 'Product B', 'Product C', 'Product D'],
    },
    category: {
      type: String,
      required: true,
      index: true,
      enum: ['Electronics', 'Software', 'Services'],
    },
    revenue: {
      type: Number,
      required: true,
      min: 0,
    },
    unitsSold: {
      type: Number,
      required: true,
      min: 1,
    },
    customerSegment: {
      type: String,
      required: true,
      index: true,
      enum: ['Retail', 'Enterprise', 'SMB'],
    },
  },
  {
    timestamps: true,
    collection: 'sales',
  }
);

// Compound indexes for rapid aggregation performance
SaleSchema.index({ date: 1, region: 1 });
SaleSchema.index({ date: 1, product: 1 });
SaleSchema.index({ date: 1, customerSegment: 1 });

module.exports = mongoose.models.Sale || mongoose.model('Sale', SaleSchema);
