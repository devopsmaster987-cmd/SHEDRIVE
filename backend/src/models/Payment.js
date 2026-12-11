const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema(
  {
    ride: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ride",
      required: true,
      unique: true,
      index: true,
    },
    rider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    driver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "INR" },
    method: { type: String, enum: ["cash", "wallet", "jazzcash", "transfer"], required: true },
    provider: { type: String, default: "internal" },
    status: {
      type: String,
      enum: ["pending", "paid", "failed"],
      default: "paid",
      index: true,
    },
    reference: { type: String, required: true, unique: true, trim: true },
    // Transaction ID the rider enters for a manual wallet/bank transfer.
    providerReference: { type: String, default: null, trim: true },
    gatewayResponseCode: { type: String, default: null },
    gatewayMessage: { type: String, default: null },
    paidAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

paymentSchema.index({ rider: 1, createdAt: -1 });

module.exports = mongoose.model("Payment", paymentSchema);
