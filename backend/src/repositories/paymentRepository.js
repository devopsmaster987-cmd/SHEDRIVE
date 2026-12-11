const Payment = require("../models/Payment");

async function create(data) {
  return Payment.create(data);
}

async function findByRide(rideId) {
  return Payment.findOne({ ride: rideId });
}

async function findByReference(reference) {
  return Payment.findOne({ reference });
}

async function updateById(id, update) {
  return Payment.findByIdAndUpdate(id, update, { new: true });
}

async function deleteById(id) {
  return Payment.findByIdAndDelete(id);
}

module.exports = { create, findByRide, findByReference, updateById, deleteById };
