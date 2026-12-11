const express = require("express");
const asyncHandler = require("../utils/asyncHandler");
const { authenticate, requireRole, requireVerified } = require("../middleware/auth");
const { validateBody } = require("../middleware/validate");
const { walletTopupSchema, ridePaymentSchema, transferInitiateSchema } = require("../validation/coreSchemas");
const paymentController = require("../controllers/paymentController");

const router = express.Router();

// JazzCash posts the result here directly (no bearer token). Authenticity is
// enforced by verifying pp_SecureHash against the merchant Integrity Salt.
router.post("/jazzcash/return", asyncHandler(paymentController.jazzcashReturn));
router.get("/jazzcash/return", asyncHandler(paymentController.jazzcashReturn));

router.use(authenticate);

router.get("/methods", asyncHandler(paymentController.paymentMethods));

router.get("/wallet", requireRole("rider"), asyncHandler(paymentController.wallet));
router.post(
  "/wallet/topup",
  requireRole("rider"),
  requireVerified,
  validateBody(walletTopupSchema),
  asyncHandler(paymentController.topUp)
);

router.get("/rides/:rideId", asyncHandler(paymentController.ridePayment));
router.post(
  "/rides/:rideId",
  requireRole("rider"),
  requireVerified,
  validateBody(ridePaymentSchema),
  asyncHandler(paymentController.payRide)
);

router.post(
  "/rides/:rideId/jazzcash",
  requireRole("rider"),
  requireVerified,
  asyncHandler(paymentController.initiateJazzCash)
);

// Rider submits the transaction ID after sending a manual wallet/bank transfer.
router.post(
  "/rides/:rideId/transfer",
  requireRole("rider"),
  requireVerified,
  validateBody(transferInitiateSchema),
  asyncHandler(paymentController.initiateTransfer)
);

// The driver confirms the money arrived, which settles the ride.
router.post(
  "/rides/:rideId/transfer/confirm",
  requireRole("driver"),
  requireVerified,
  asyncHandler(paymentController.confirmTransfer)
);

module.exports = router;
