const Joi = require("joi");

const historyItemSchema = Joi.object({
  role: Joi.string().valid("user", "assistant").required(),
  content: Joi.string().trim().min(1).max(2000).required(),
});

const supportChatSchema = Joi.object({
  message: Joi.string().trim().min(1).max(1000).required(),
  history: Joi.array().items(historyItemSchema).max(12).default([]),
  topic: Joi.string().trim().allow("").max(64).default(""),
});

module.exports = { supportChatSchema };
