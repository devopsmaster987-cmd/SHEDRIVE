const express = require("express");
const asyncHandler = require("../utils/asyncHandler");
const { optionalAuthenticate } = require("../middleware/auth");
const { validateBody } = require("../middleware/validate");
const { supportChatSchema } = require("../validation/supportSchemas");
const { supportLimiter } = require("../middleware/rateLimits");
const supportController = require("../controllers/supportController");

const router = express.Router();

router.get("/topics", asyncHandler(supportController.topics));

router.post(
  "/chat",
  supportLimiter,
  optionalAuthenticate,
  validateBody(supportChatSchema),
  asyncHandler(supportController.chat)
);

module.exports = router;
