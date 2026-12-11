const config = require("../config/env");
const AppError = require("../utils/AppError");
const createReference = require("../utils/createReference");
const serializePayment = require("../utils/serializePayment");
const serializeWalletTransaction = require("../utils/serializeWalletTransaction");
const userRepository = require("../repositories/userRepository");
const rideRepository = require("../repositories/rideRepository");
const paymentRepository = require("../repositories/paymentRepository");
const walletTransactionRepository = require("../repositories/walletTransactionRepository");
const jazzcashService = require("../services/jazzcashService");

function idOf(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "object") return String(value._id || value.id);
  return String(value);
}

function walletPayload(user) {
  return {
    balance: Number(user?.walletBalance) || 0,
    currency: "INR",
  };
}

function rideNotFound() {
  return new AppError("Ride not found.", { status: 404, code: "RIDE_NOT_FOUND" });
}

async function wallet(req, res) {
  const [account, transactions] = await Promise.all([
    userRepository.findById(req.user._id),
    walletTransactionRepository.listForUser(req.user._id, { limit: 30 }),
  ]);

  if (!account) {
    throw new AppError("Your account could not be found.", {
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
    });
  }

  res.json({
    success: true,
    data: {
      wallet: walletPayload(account),
      transactions: transactions.map(serializeWalletTransaction),
    },
    error: null,
  });
}

async function topUp(req, res) {
  const amount = req.body.amount;
  const updated = await userRepository.addWalletBalance(req.user._id, amount);
  if (!updated) {
    throw new AppError("Your wallet could not be updated.", {
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
    });
  }

  const transaction = await walletTransactionRepository.create({
    user: req.user._id,
    type: "topup",
    amount,
    balanceAfter: updated.walletBalance,
    description: "Wallet top-up",
    reference: createReference("TOP"),
  });

  res.status(201).json({
    success: true,
    data: {
      wallet: walletPayload(updated),
      transaction: serializeWalletTransaction(transaction),
    },
    error: null,
  });
}

async function ridePayment(req, res) {
  const ride = await rideRepository.findById(req.params.rideId);
  if (!ride) throw rideNotFound();
  if (![idOf(ride.rider), idOf(ride.driver)].includes(String(req.user._id))) {
    throw new AppError("You do not have access to this ride payment.", {
      status: 403,
      code: "RIDE_FORBIDDEN",
    });
  }

  const payment = await paymentRepository.findByRide(ride._id);
  res.json({
    success: true,
    data: {
      payment: serializePayment(payment),
      ride: {
        id: String(ride._id || ride.id),
        status: ride.status,
        amount: Number(ride.finalPrice ?? ride.offeredPrice ?? 0),
      },
    },
    error: null,
  });
}

async function payRide(req, res) {
  const ride = await rideRepository.findById(req.params.rideId);
  if (!ride) throw rideNotFound();
  if (idOf(ride.rider) !== String(req.user._id)) {
    throw new AppError("You do not have access to this ride payment.", {
      status: 403,
      code: "RIDE_FORBIDDEN",
    });
  }
  if (ride.status !== "completed") {
    throw new AppError("You can pay once the ride is complete.", {
      status: 409,
      code: "RIDE_NOT_COMPLETED",
    });
  }

  const existing = await paymentRepository.findByRide(ride._id);
  if (existing && existing.status === "paid") {
    throw new AppError("This ride has already been paid.", {
      status: 409,
      code: "PAYMENT_ALREADY_COMPLETE",
    });
  }
  // Clear an abandoned gateway attempt so cash/wallet can still settle the ride.
  if (existing) {
    await paymentRepository.deleteById(existing._id);
  }

  const method = req.body.method;
  const amount = Number(ride.finalPrice ?? ride.offeredPrice ?? 0);
  let walletAccount = null;
  let transaction = null;

  if (method === "wallet") {
    const balance = Number(req.user.walletBalance) || 0;
    if (balance < amount) {
      throw new AppError("Your wallet balance is too low for this fare.", {
        status: 402,
        code: "INSUFFICIENT_WALLET_BALANCE",
        details: [{ balance, amount, currency: "INR" }],
      });
    }

    walletAccount = await userRepository.deductWalletBalance(req.user._id, amount);
    if (!walletAccount) {
      throw new AppError("Your wallet balance is too low for this fare.", {
        status: 402,
        code: "INSUFFICIENT_WALLET_BALANCE",
        details: [{ balance, amount, currency: "INR" }],
      });
    }
  }

  let payment;
  try {
    payment = await paymentRepository.create({
      ride: ride._id,
      rider: idOf(ride.rider),
      driver: idOf(ride.driver),
      amount,
      method,
      status: "paid",
      reference: createReference("PAY"),
      paidAt: new Date(),
    });
  } catch (error) {
    if (walletAccount) {
      await userRepository.addWalletBalance(req.user._id, amount);
    }
    if (error?.code === 11000) {
      throw new AppError("This ride has already been paid.", {
        status: 409,
        code: "PAYMENT_ALREADY_COMPLETE",
      });
    }
    throw error;
  }

  if (method === "wallet") {
    transaction = await walletTransactionRepository.create({
      user: req.user._id,
      type: "ride_payment",
      amount,
      balanceAfter: walletAccount.walletBalance,
      ride: ride._id,
      description: "Ride fare",
      reference: payment.reference,
    });
  }

  res.status(201).json({
    success: true,
    data: {
      payment: serializePayment(payment),
      transaction: serializeWalletTransaction(transaction),
      wallet: walletAccount ? walletPayload(walletAccount) : null,
    },
    error: null,
  });
}

function manualTransferConfigured() {
  const c = config.manualTransfer;
  return Boolean(c.enabled && c.accountNumber);
}

function manualTransferDetails() {
  const c = config.manualTransfer;
  return {
    provider: c.provider,
    accountName: c.accountName,
    accountNumber: c.accountNumber,
    note: c.note,
    currency: c.currency,
  };
}

function paymentMethods(_req, res) {
  res.json({
    success: true,
    data: {
      cash: true,
      wallet: true,
      jazzcash: jazzcashService.isConfigured(),
      jazzcashCurrency: config.jazzcash.currency,
      transfer: manualTransferConfigured(),
      transferDetails: manualTransferConfigured() ? manualTransferDetails() : null,
    },
    error: null,
  });
}

async function initiateJazzCash(req, res) {
  if (!jazzcashService.isConfigured()) {
    throw new AppError("JazzCash is not configured for this deployment.", {
      status: 503,
      code: "JAZZCASH_UNAVAILABLE",
    });
  }

  const ride = await rideRepository.findById(req.params.rideId);
  if (!ride) throw rideNotFound();
  if (idOf(ride.rider) !== String(req.user._id)) {
    throw new AppError("You do not have access to this ride payment.", {
      status: 403,
      code: "RIDE_FORBIDDEN",
    });
  }
  if (ride.status !== "completed") {
    throw new AppError("You can pay once the ride is complete.", {
      status: 409,
      code: "RIDE_NOT_COMPLETED",
    });
  }

  const amount = Number(ride.finalPrice ?? ride.offeredPrice ?? 0);
  if (!(amount > 0)) {
    throw new AppError("This ride does not have a payable fare.", {
      status: 409,
      code: "RIDE_AMOUNT_INVALID",
    });
  }

  const existing = await paymentRepository.findByRide(ride._id);
  if (existing && existing.status === "paid") {
    throw new AppError("This ride has already been paid.", {
      status: 409,
      code: "PAYMENT_ALREADY_COMPLETE",
    });
  }
  if (existing) {
    await paymentRepository.deleteById(existing._id);
  }

  let payment;
  try {
    payment = await paymentRepository.create({
      ride: ride._id,
      rider: idOf(ride.rider),
      driver: idOf(ride.driver),
      amount,
      currency: config.jazzcash.currency,
      method: "jazzcash",
      provider: "jazzcash",
      status: "pending",
      reference: jazzcashService.newTxnRefNo(),
      paidAt: null,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError("This ride has already been paid.", {
        status: 409,
        code: "PAYMENT_ALREADY_COMPLETE",
      });
    }
    throw error;
  }

  const checkout = jazzcashService.buildCheckout({ ride, payment });

  res.status(201).json({
    success: true,
    data: {
      action: checkout.action,
      fields: checkout.fields,
      payment: serializePayment(payment),
    },
    error: null,
  });
}

async function initiateTransfer(req, res) {
  if (!manualTransferConfigured()) {
    throw new AppError("Bank transfer is not available right now.", {
      status: 503,
      code: "TRANSFER_UNAVAILABLE",
    });
  }

  const ride = await rideRepository.findById(req.params.rideId);
  if (!ride) throw rideNotFound();
  if (idOf(ride.rider) !== String(req.user._id)) {
    throw new AppError("You do not have access to this ride payment.", {
      status: 403,
      code: "RIDE_FORBIDDEN",
    });
  }
  if (ride.status !== "completed") {
    throw new AppError("You can pay once the ride is complete.", {
      status: 409,
      code: "RIDE_NOT_COMPLETED",
    });
  }

  const amount = Number(ride.finalPrice ?? ride.offeredPrice ?? 0);
  if (!(amount > 0)) {
    throw new AppError("This ride does not have a payable fare.", {
      status: 409,
      code: "RIDE_AMOUNT_INVALID",
    });
  }

  const existing = await paymentRepository.findByRide(ride._id);
  if (existing && existing.status === "paid") {
    throw new AppError("This ride has already been paid.", {
      status: 409,
      code: "PAYMENT_ALREADY_COMPLETE",
    });
  }
  if (existing) {
    await paymentRepository.deleteById(existing._id);
  }

  let payment;
  try {
    payment = await paymentRepository.create({
      ride: ride._id,
      rider: idOf(ride.rider),
      driver: idOf(ride.driver),
      amount,
      currency: config.manualTransfer.currency,
      method: "transfer",
      provider: "manual",
      status: "pending",
      reference: createReference("TRF"),
      providerReference: String(req.body.reference).trim(),
      paidAt: null,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError("This ride has already been paid.", {
        status: 409,
        code: "PAYMENT_ALREADY_COMPLETE",
      });
    }
    throw error;
  }

  res.status(201).json({
    success: true,
    data: { payment: serializePayment(payment) },
    error: null,
  });
}

async function confirmTransfer(req, res) {
  const ride = await rideRepository.findById(req.params.rideId);
  if (!ride) throw rideNotFound();
  if (idOf(ride.driver) !== String(req.user._id)) {
    throw new AppError("Only the driver on this ride can confirm the transfer.", {
      status: 403,
      code: "RIDE_FORBIDDEN",
    });
  }

  const payment = await paymentRepository.findByRide(ride._id);
  if (!payment) {
    throw new AppError("No transfer has been submitted for this ride.", {
      status: 404,
      code: "PAYMENT_NOT_FOUND",
    });
  }
  if (payment.method !== "transfer") {
    throw new AppError("This ride was not paid by transfer.", {
      status: 409,
      code: "PAYMENT_METHOD_MISMATCH",
    });
  }
  if (payment.status === "paid") {
    res.json({
      success: true,
      data: { payment: serializePayment(payment) },
      error: null,
    });
    return;
  }

  const updated = await paymentRepository.updateById(payment._id, {
    status: "paid",
    paidAt: new Date(),
  });

  res.json({
    success: true,
    data: { payment: serializePayment(updated) },
    error: null,
  });
}

async function jazzcashReturn(req, res) {
  const payload = { ...(req.query || {}), ...(req.body || {}) };
  const reference = payload.pp_TxnRefNo ? String(payload.pp_TxnRefNo) : "";

  let payment = null;
  let success = false;
  let reason = "Payment could not be verified.";

  try {
    if (!reference) throw new Error("Missing transaction reference.");
    payment = await paymentRepository.findByReference(reference);
    if (!payment) throw new Error("Unknown transaction reference.");
    if (!jazzcashService.verifyResponse(payload)) {
      throw new Error("Signature verification failed.");
    }

    const expectedPaisa = String(Math.round(Number(payment.amount) * 100));
    if (String(payload.pp_Amount || "") !== expectedPaisa) {
      throw new Error("Amount mismatch.");
    }

    const code = String(payload.pp_ResponseCode || "");
    if (code === "000") {
      success = true;
      if (payment.status !== "paid") {
        await paymentRepository.updateById(payment._id, {
          status: "paid",
          paidAt: new Date(),
          gatewayResponseCode: code,
          gatewayMessage: payload.pp_ResponseMessage || "Payment successful.",
        });
      }
    } else {
      reason = payload.pp_ResponseMessage || "Payment was not completed.";
      await paymentRepository.deleteById(payment._id);
    }
  } catch (error) {
    reason = error.message || reason;
  }

  const target = new URL(
    config.jazzcash.frontendReturnUrl || "/summary.html",
    `${req.protocol}://${req.get("host")}`
  );
  if (payment) target.searchParams.set("ride", String(idOf(payment.ride)));
  target.searchParams.set("payment", success ? "success" : "failed");
  if (!success) target.searchParams.set("reason", reason);

  res.redirect(303, target.toString());
}

module.exports = {
  wallet,
  topUp,
  ridePayment,
  payRide,
  paymentMethods,
  initiateJazzCash,
  jazzcashReturn,
  initiateTransfer,
  confirmTransfer,
};
