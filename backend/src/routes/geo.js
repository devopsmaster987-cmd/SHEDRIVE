const express = require("express");
const asyncHandler = require("../utils/asyncHandler");
const { geoLimiter } = require("../middleware/rateLimits");
const geoController = require("../controllers/geoController");

const router = express.Router();

// Public (no auth) so the map can search before a session is restored, but
// rate-limited to keep the shared Nominatim service happy.
router.use(geoLimiter);

router.get("/search", asyncHandler(geoController.search));
router.get("/reverse", asyncHandler(geoController.reverse));

module.exports = router;
