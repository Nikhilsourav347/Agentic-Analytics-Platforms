import mongoose, { Schema, Document } from 'mongoose';

export interface ISale extends Document {
  date: Date;
  month: string;
  region: string;
  product: string;
  category: string;
  revenue: number;
  units_sold: number;
  customer_segment: string;
}

const SaleSchema: Schema = new Schema(
  {
    date: { type: Date, required: true, index: true },
    month: { type: String, required: true, index: true }, // Format: YYYY-MM
    region: { type: String, required: true, index: true },
    product: { type: String, required: true, index: true },
    category: { type: String, required: true, index: true },
    revenue: { type: Number, required: true },
    units_sold: { type: Number, required: true },
    customer_segment: { type: String, required: true, index: true },
  },
  {
    timestamps: true,
  }
);

export const Sale = mongoose.models.Sale || mongoose.model<ISale>('Sale', SaleSchema);
