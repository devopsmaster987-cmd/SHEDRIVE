const supportAssistant = require("../services/supportAssistant");

async function topics(_req, res) {
  res.json({
    success: true,
    data: {
      greeting: supportAssistant.greeting,
      suggestions: supportAssistant.defaultSuggestions,
      topics: supportAssistant.listTopics(),
    },
    error: null,
  });
}

async function chat(req, res) {
  const result = await supportAssistant.answer({
    message: req.body.message,
    history: req.body.history,
    topicId: req.body.topic,
    user: req.user || null,
  });

  res.json({ success: true, data: result, error: null });
}

module.exports = { topics, chat };
