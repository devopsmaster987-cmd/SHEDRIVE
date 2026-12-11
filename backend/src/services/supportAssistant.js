// SheDrive support assistant.
//
// Two answer engines share one policy knowledge base:
//   1. A deterministic local engine (default) that scores the user's message
//      against policy topics. It works with no external service or API key.
//   2. An optional LLM engine using any OpenAI-compatible chat completions API.
//      It is used only when SUPPORT_AI_PROVIDER is set to a non-local provider
//      and an API key is configured. If the call fails we fall back to local.
//
// The assistant is advisory only. It never performs account actions, and it is
// instructed never to ask for passwords, OTP codes, selfies or card numbers.

const config = require("../config/env");
const { VEHICLE_RATES } = require("./fareService");

const MAX_HISTORY = 10;
const MAX_HISTORY_CHARS = 1200;

const GREETING =
  "Hi, I'm the SheDrive guide. I can help with account formation, the selfie and phone " +
  "checks, booking rides, fares, payments, safety and driver questions. What do you need?";

function fareLine(vehicle) {
  const rate = VEHICLE_RATES[vehicle];
  return `${vehicle}: base Rs ${rate.base}, Rs ${rate.perKm}/km, Rs ${rate.perMin}/min, minimum Rs ${rate.minimum}`;
}

const TOPICS = [
  {
    id: "account-create",
    label: "Create my account",
    prompt: "How do I create a SheDrive account?",
    keywords: [
      "sign up", "signup", "sign-up", "create account", "create an account", "make account",
      "register", "registration", "join", "new account", "account formation", "open account",
      "how to account", "start account",
    ],
    answer:
      "Creating an account takes four steps:\n\n" +
      "• Open the Join page and choose Create account.\n" +
      "• Enter your full name, phone number, email and a password (at least 8 characters with a letter and a number).\n" +
      "• Pick Rider or Driver. Drivers also add a vehicle type, plate number and driving licence.\n" +
      "• Take or upload a clear selfie, tick the consent box, then submit.\n\n" +
      "You will then verify your phone with the 6-digit code. No login token is issued until the phone is verified.",
    suggestions: ["What does the selfie check do?", "My account is under review", "How does phone verification work?"],
    gated: true,
  },
  {
    id: "face-check",
    label: "Selfie and face check",
    prompt: "How does the selfie check work?",
    keywords: [
      "selfie", "face check", "face scan", "face verification", "camera", "photo",
      "verification photo", "face", "verify my face", "capture", "sunglasses", "lighting",
      "camera not working", "upload selfie",
    ],
    answer:
      "The selfie is a private, in-memory face check:\n\n" +
      "• Your image is analysed to confirm one clear face and a confident match, then only a numeric embedding is kept. The raw photo is discarded.\n" +
      "• For the best result, face a light, remove sunglasses or masks, keep only one face in frame, and avoid blurry or dark photos.\n" +
      "• If you cannot use the camera, use Upload instead. JPEG or PNG up to 5 MB.\n" +
      "• If the model is unsure, your account goes to a human review queue instead of being auto-approved.\n\n" +
      "Signing in also asks for a selfie check. Keep the same face and good lighting for a smooth login.",
    suggestions: ["My account is under review", "Why can't I see the capture button?", "Is my photo stored?"],
    gated: true,
  },
  {
    id: "under-review",
    label: "Account under review",
    prompt: "Why is my account under review?",
    keywords: [
      "under review", "pending review", "pending_review", "human review", "review queue",
      "still reviewing", "how long", "approval", "waiting for approval", "not approved yet",
      "account pending", "why review",
    ],
    answer:
      "Sometimes the face check cannot confidently approve an account, so a real person reviews it instead. This is a safety step, not a rejection.\n\n" +
      "• While you are under review you can still explore SheDrive and edit your profile, but booking, offering, paying and going online stay locked.\n" +
      "• Review is handled by the safety team; there is no fixed timer, so I cannot promise an exact approval time.\n" +
      "• You do not need to resubmit unless the team asks you to. You can log in to check your status.\n" +
      "• If it has been a long time or you need an update, ask to be connected to the human safety team.",
    suggestions: ["What can I do while under review?", "Contact a human", "How does phone verification work?"],
    gated: true,
  },
  {
    id: "rejected",
    label: "Verification not approved",
    prompt: "My verification was not approved. What now?",
    keywords: [
      "rejected", "not approved", "verification failed", "failed verification", "account rejected",
      "gender not eligible", "male", "not a woman", "cannot verify", "denied",
    ],
    answer:
      "SheDrive is a women-only platform, so accounts must pass the face check to unlock rides.\n\n" +
      "• If your account was not approved, the face check did not meet the safety bar. This can happen with poor lighting, multiple faces, or a model that is unsure.\n" +
      "• Please contact the human safety team with your account email so a person can look at it. I cannot change or approve an account myself.\n" +
      "• Never create a new account to bypass a review decision; that can lead to suspension.\n\n" +
      "If you believe this is a mistake, the safety team is the right place to resolve it.",
    suggestions: ["Contact a human", "Why is my account under review?", "What are the photo tips?"],
    gated: true,
  },
  {
    id: "otp",
    label: "Phone verification code",
    prompt: "I did not get my phone verification code.",
    keywords: [
      "otp", "code", "verification code", "phone verification", "verify phone", "6 digit",
      "didn't receive", "did not receive", "no code", "resend", "expired code", "phone not verified",
    ],
    answer:
      "Phone verification protects your account and is required before you can log in after signup.\n\n" +
      "• Enter the 6-digit code sent to the phone number you signed up with.\n" +
      "• Codes are time-limited and allow a limited number of attempts. If it expires, use Resend code.\n" +
      "• In this demo the code is printed in the backend log when the mock OTP provider is active.\n" +
      "• Never share your code with anyone, including someone claiming to be SheDrive support. We never ask for it.\n\n" +
      "If resend keeps failing, contact the safety team and mention the phone number on your account.",
    suggestions: ["Trouble logging in", "Contact a human", "How do I create an account?"],
  },
  {
    id: "login",
    label: "Trouble logging in",
    prompt: "I cannot log in to my account.",
    keywords: [
      "login", "log in", "sign in", "cannot login", "can't log in", "session expired",
      "invalid password", "wrong password", "login failed", "token expired", "logout",
    ],
    answer:
      "Login needs your email, password and a selfie face check.\n\n" +
      "• Make sure you have verified your phone first; login is blocked until the phone check is complete.\n" +
      "• Use the same lighting and one clear face for the login selfie.\n" +
      "• If the face service cannot check your photo, login safely fails and you can retry when the service is back.\n" +
      "• If you see an expired-session message, log in again to refresh your token.\n\n" +
      "Passwords are stored only as hashes, so support cannot read your old password.",
    suggestions: ["I forgot my password", "I did not get my phone code", "Contact a human"],
  },
  {
    id: "password-help",
    label: "Forgot password",
    prompt: "I forgot my password. How do I reset it?",
    keywords: [
      "forgot password", "reset password", "change password", "password reset", "lost password",
      "recover account", "password help",
    ],
    answer:
      "There is no self-service password reset in this build yet.\n\n" +
      "• Do not create a duplicate account; contact the human safety team with your account email and phone number.\n" +
      "• Never send your current password to anyone. Support will never ask for it.\n" +
      "• Once verified, the team can help you regain access through the admin tooling.",
    suggestions: ["Contact a human", "Trouble logging in", "How do I create an account?"],
  },
  {
    id: "driver-signup",
    label: "Become a driver",
    prompt: "How do I join as a driver?",
    keywords: [
      "driver signup", "become a driver", "drive for", "driver account", "licence", "license",
      "driving licence", "driving license", "vehicle", "plate", "auto", "bike", "car",
      "driver registration", "start driving", "go online",
    ],
    answer:
      "Driver accounts get a few extra checks:\n\n" +
      "• Sign up as Driver and add your vehicle type (Car, Auto or Bike), plate number and driving licence.\n" +
      "• The licence must be PDF, JPEG or PNG and 5 MB or smaller. Documents are stored privately and reviewed by the safety team.\n" +
      "• Complete the selfie face check and phone verification like any account.\n" +
      "• Once approved, open the driver dashboard and switch Online to receive nearby ride requests.\n\n" +
      "A driver needs an approved face check and an approved licence before going online.",
    suggestions: ["My licence was not approved", "How do offers work?", "How do I go online?"],
    gated: true,
  },
  {
    id: "driver-online",
    label: "Going online as a driver",
    prompt: "How do I go online and get ride requests?",
    keywords: [
      "go online", "offline", "online", "ride requests", "opportunities", "nearby rides",
      "driver dashboard", "accept ride", "driver location", "earning",
    ],
    answer:
      "To receive requests as a driver:\n\n" +
      "• Make sure your account and licence are approved, then open the driver dashboard.\n" +
      "• Switch Online and allow the browser to share your location; nearby searching rides appear on the radar.\n" +
      "• Review a request, then accept the rider's fare or send a counter-offer.\n" +
      "• Keep the page or app open so live locations and requests can reach you; polling is used if realtime drops.\n\n" +
      "If you cannot go online, check for a pending licence review or a verification banner on the page.",
    suggestions: ["My licence was not approved", "How do offers work?", "How much can I earn?"],
    gated: true,
  },
  {
    id: "booking",
    label: "Book a ride",
    prompt: "How do I book a SheDrive ride?",
    keywords: [
      "book", "booking", "request ride", "take ride", "find ride", "pickup", "drop",
      "destination", "ride now", "order ride", "reserve", "trip",
    ],
    answer:
      "Booking is built around naming your own fare:\n\n" +
      "• Open Book a ride, then tap the map or search to set your pickup and drop.\n" +
      "• Choose Car, Auto or Bike. You will see the distance, ETA and a suggested fare.\n" +
      "• Enter your own offer (between Rs 20 and Rs 10,000) and send the request.\n" +
      "• Nearby women drivers can accept it or send a counter-offer. Compare offers and accept the one you want.\n\n" +
      "Booking requires an approved account and a verified phone.",
    suggestions: ["How is the fare suggested?", "How do offers work?", "Can I cancel my ride?"],
    gated: true,
  },
  {
    id: "fare",
    label: "Fares and negotiation",
    prompt: "How is the fare calculated?",
    keywords: [
      "fare", "price", "cost", "how much", "suggested fare", "negotiate", "negotiation",
      "offer price", "counter offer", "cheap", "expensive", "rate", "pricing", "estimate",
    ],
    answer:
      "Fares are negotiated, not fixed. The app suggests a starting point and you decide.\n\n" +
      "• The suggestion uses a base fare, distance, expected time and a vehicle multiplier.\n" +
      `• ${fareLine("Car")}.\n` +
      `• ${fareLine("Auto")}.\n` +
      `• ${fareLine("Bike")}.\n` +
      "• You may offer any whole amount from Rs 20 to Rs 10,000. Drivers can accept or counter.\n\n" +
      "The suggested fare is only a hint; the agreed offer becomes the trip price.",
    suggestions: ["How do offers work?", "What if no driver accepts?", "How do I pay?"],
  },
  {
    id: "offers",
    label: "Offers and counter-offers",
    prompt: "How do driver offers and counter-offers work?",
    keywords: [
      "offers", "offer", "counter", "counter-offer", "no drivers", "no offers", "waiting",
      "accept offer", "reject offer", "expire", "expired", "raise offer", "negotiate price",
    ],
    answer:
      "Here is how negotiation works:\n\n" +
      "• After you send a request, nearby online drivers can accept your offer or send a counter-offer.\n" +
      "• Offers are short-lived and can expire quickly (about 45 seconds by default), so respond promptly.\n" +
      "• You choose one offer; accepting it assigns that driver and closes the other offers.\n" +
      "• If nobody accepts, try a higher offer, wait for more drivers to come online, or adjust your route.\n\n" +
      "Drivers can update their pending offer, so a better price may appear while you wait.",
    suggestions: ["What if no driver accepts?", "Can I cancel my ride?", "How is the fare suggested?"],
  },
  {
    id: "cancel",
    label: "Cancel a ride",
    prompt: "How do I cancel a ride?",
    keywords: [
      "cancel", "cancellation", "cancel ride", "cancel trip", "driver cancelled",
      "rider cancelled", "change my mind", "stop ride", "cancellation fee",
    ],
    answer:
      "Cancellation rules in SheDrive:\n\n" +
      "• A rider or driver can cancel while the ride is searching, accepted or arriving.\n" +
      "• Once a trip is in progress, cancellation is no longer available; use SOS or contact the safety team if something is wrong.\n" +
      "• The app records who cancelled and an optional reason. There is no automatic cancellation fee in this build.\n" +
      "• If you cancel, you can send a new request from the booking page.\n\n" +
      "Frequent last-minute cancellations may be reviewed by the safety team.",
    suggestions: ["How do offers work?", "How do I pay?", "Safety and SOS"],
  },
  {
    id: "tracking",
    label: "Track my ride",
    prompt: "How do I track my driver?",
    keywords: [
      "track", "tracking", "where is my driver", "live location", "eta", "arriving",
      "driver location", "map", "share trip", "not moving",
    ],
    answer:
      "Live tracking shows where your trip stands:\n\n" +
      "• Open Current ride to see the assigned driver, the route and journey stages (accepted, arriving, in progress).\n" +
      "• The driver's location updates live while the trip is active; if realtime drops, the page keeps polling.\n" +
      "• Share the trip with a trusted contact using the share option, or add emergency contacts in your profile.\n" +
      "• If the driver seems stalled, message through the safety team or use SOS during an active trip.",
    suggestions: ["Safety and SOS", "How do I add emergency contacts?", "Can I cancel my ride?"],
    gated: true,
  },
  {
    id: "payment",
    label: "Payments and wallet",
    prompt: "How do I pay for a ride?",
    keywords: [
      "pay", "payment", "paying", "cash", "wallet", "top up", "top-up", "topup", "balance",
      "refund", "money", "transaction", "ledger", "charge", "receipt", "wallet balance",
    ],
    answer:
      "Payments are recorded after a trip is completed:\n\n" +
      "• Choose Cash or Wallet on the trip summary. Cash is recorded as paid in hand.\n" +
      "• Wallet payments deduct your balance and write a ledger entry. Top-ups are Rs 100 to Rs 10,000.\n" +
      "• The wallet and transaction history live on the History & wallet page.\n" +
      "• This is a demo payment flow: no real gateway charges your card or bank account.\n\n" +
      "If a payment looks wrong, note the trip and contact the safety team; do not send money to anyone outside the app.",
    suggestions: ["Where is my wallet?", "How do ratings work?", "Contact a human"],
    gated: true,
  },
  {
    id: "rating",
    label: "Ratings and feedback",
    prompt: "How do ratings work?",
    keywords: [
      "rating", "rate", "stars", "feedback", "review driver", "review rider", "low rating",
      "score", "reputation", "complaint",
    ],
    answer:
      "Ratings keep the community accountable:\n\n" +
      "• After a completed trip, both rider and driver can rate each other once, with optional comments.\n" +
      "• Driver ratings update the average score shown on their account.\n" +
      "• A low rating does not automatically block anyone, but repeated problems can be reviewed.\n" +
      "• For a safety incident, use SOS during the trip or contact the safety team rather than relying on stars alone.",
    suggestions: ["Safety and SOS", "Contact a human", "How do I pay?"],
  },
  {
    id: "safety",
    label: "Safety and SOS",
    prompt: "How do I stay safe during a ride?",
    keywords: [
      "sos", "emergency", "safety", "danger", "unsafe", "harass", "harassment", "help",
      "police", "emergency contact", "panic", "scared", "threat", "share ride",
    ],
    answer:
      "Your safety tools are available during an active trip:\n\n" +
      "• Use the pulsing SOS orb on the ride page. Confirm twice and the app records the ride, last location and a safety alert.\n" +
      "• Admins receive the alert immediately in their SOS desk, and you can follow its status.\n" +
      "• The emergency-contact dispatch in this build is a demo adapter: it logs masked numbers and sends nothing externally. In a real emergency, call your local emergency services directly.\n" +
      "• SOS works during accepted, arriving and in-progress rides. Add trusted emergency contacts in your profile beforehand.\n\n" +
      "If you are in immediate danger, call emergency services first, then use SOS.",
    suggestions: ["How do I add emergency contacts?", "How do I track my ride?", "Contact a human"],
    gated: true,
  },
  {
    id: "profile",
    label: "Update my profile",
    prompt: "How do I update my profile details?",
    keywords: [
      "profile", "update name", "change name", "emergency contact", "contact details",
      "edit profile", "my details", "account details", "phone number change", "email change",
    ],
    answer:
      "You can keep your profile current from the Profile page:\n\n" +
      "• Update your display name and up to five emergency contacts (name, phone and relationship).\n" +
      "• Your phone and email are tied to your verified account; changing them is not self-service in this build.\n" +
      "• Emergency contacts are used by safety tools, so keep at least one reachable number.\n\n" +
      "For a phone or email change, contact the human safety team.",
    suggestions: ["How do I add emergency contacts?", "Privacy and my data", "Contact a human"],
  },
  {
    id: "privacy",
    label: "Privacy and my data",
    prompt: "What happens to my selfie and documents?",
    keywords: [
      "privacy", "data", "selfie stored", "photo stored", "store my photo", "embedding",
      "licence document", "delete my data", "gdpr", "secure", "personal information",
    ],
    answer:
      "Privacy is built into the verification flow:\n\n" +
      "• Raw selfies are processed in memory and never stored long-term. Only a numeric face embedding is kept, and it is excluded from normal API responses.\n" +
      "• Passwords are hashed; support can never read them.\n" +
      "• Driver licence documents are stored privately, outside the public web root, and served only to authenticated admins.\n" +
      "• OTP codes are stored as hashes with an expiry and attempt limit.\n\n" +
      "For a data request or account deletion, contact the human safety team.",
    suggestions: ["Contact a human", "How does the selfie check work?", "How do I update my profile?"],
  },
  {
    id: "banned",
    label: "Account suspended",
    prompt: "Why is my account suspended?",
    keywords: [
      "banned", "suspended", "account unavailable", "blocked", "disabled", "deactivated",
      "cannot access account", "account banned",
    ],
    answer:
      "A suspended account cannot access SheDrive until it is restored.\n\n" +
      "• Suspensions happen when the safety team finds a policy breach or a serious complaint.\n" +
      "• Contact the human safety team with your account email for the reason and next steps. I cannot unban or change accounts.\n" +
      "• Do not create a new account to get around a suspension.\n\n" +
      "If you reach an admin, ask for the moderation note on your account.",
    suggestions: ["Contact a human", "Verification not approved", "Trouble logging in"],
    gated: true,
  },
  {
    id: "notifications",
    label: "Notifications",
    prompt: "What are the notifications for?",
    keywords: [
      "notification", "notifications", "inbox", "alert", "unread", "bell", "messages",
      "updates", "not seeing notifications",
    ],
    answer:
      "The notification inbox in the top bar carries account and safety updates:\n\n" +
      "• Ride events, payment and account review messages, and SOS alerts appear there.\n" +
      "• The unread badge refreshes while a page is open, and Mark all read clears the badge.\n" +
      "• Notifications are supplementary; if the inbox is unavailable it will not block booking or driving.\n\n" +
      "For an urgent safety alert during a trip, use SOS instead of waiting for the inbox.",
    suggestions: ["Safety and SOS", "How do I pay?", "Contact a human"],
  },
  {
    id: "support",
    label: "Contact a human",
    prompt: "How do I contact a human?",
    keywords: [
      "human", "support", "contact", "agent", "person", "admin", "complaint", "escalate",
      "safety team", "customer service", "talk to someone", "help me", "real person",
    ],
    answer:
      "I can explain policies, but a person is best for account-specific decisions.\n\n" +
      "• The human safety team handles approvals, suspensions, password recovery, document issues and complaints.\n" +
      "• Include your account email, the phone number on file and a short description of the problem.\n" +
      "• Never share your password or OTP code with anyone, including someone claiming to be support.\n" +
      "• For an emergency, call local emergency services and use the in-app SOS during an active ride.\n\n" +
      "I cannot approve, unban, refund or edit accounts myself.",
    suggestions: ["How do I create an account?", "My account is under review", "Safety and SOS"],
  },
  {
    id: "account-status",
    label: "My account status",
    prompt: "What is my account status?",
    keywords: [
      "my status", "account status", "am i verified", "verification status", "can i book",
      "why can't i book", "why can't i go online", "account approved", "check my account",
    ],
    answer:
      "Ride actions unlock only when your account is approved and your phone is verified.\n\n" +
      "• Approved: you can book rides (rider) or go online (driver) once your phone is verified.\n" +
      "• Under review or pending: you can explore and edit your profile, but ride actions are locked.\n" +
      "• Not approved: contact the human safety team so a person can review your case.\n\n" +
      "Open your profile to see the current status shown on your account.",
    suggestions: ["My account is under review", "Contact a human", "How does phone verification work?"],
    gated: true,
  },
  {
    id: "technical",
    label: "Something is not working",
    prompt: "The app is not working properly.",
    keywords: [
      "not working", "error", "bug", "broken", "loading", "blank page", "map not loading",
      "connection", "network", "slow", "crash", "stuck", "glitch", "problem",
    ],
    answer:
      "Let's narrow down the problem:\n\n" +
      "• Check your connection and reload the page. SheDrive falls back to polling when live updates drop.\n" +
      "• If the camera will not open, allow camera permission for the site or use Upload instead.\n" +
      "• If maps or the city scene look blank, WebGL or the map service may be unavailable; the rest of the page still works.\n" +
      "• If a session expired, log in again to get a fresh token.\n\n" +
      "Still stuck? Tell me which page and what you see, or ask for the human safety team.",
    suggestions: ["Contact a human", "Camera will not open", "Trouble logging in"],
  },
];

const DEFAULT_SUGGESTIONS = [
  "How do I create an account?",
  "How does the selfie check work?",
  "How do I book a ride?",
  "Contact a human",
];

const LOCAL_STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "to", "of", "is", "are", "do", "does", "how", "what",
  "why", "can", "i", "my", "me", "you", "your", "it", "for", "on", "in", "with", "this",
  "that", "please", "help", "about", "get", "when", "where", "not", "no", "yes",
]);

function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(text) {
  return new Set(
    normalize(text)
      .split(" ")
      .filter((word) => word.length > 1 && !LOCAL_STOP_WORDS.has(word))
  );
}

function scoreTopic(topic, normalized, tokens) {
  let score = 0;
  for (const keyword of topic.keywords) {
    if (keyword.includes(" ")) {
      if (normalized.includes(keyword)) score += 4;
    } else if (tokens.has(keyword)) {
      score += 2;
    }
  }
  return score;
}

function matchTopic(message) {
  const normalized = normalize(message);
  const tokens = tokenize(message);
  let best = null;
  let bestScore = 0;

  for (const topic of TOPICS) {
    const score = scoreTopic(topic, normalized, tokens);
    if (score > bestScore) {
      best = topic;
      bestScore = score;
    }
  }

  // Require at least one whole keyword or a phrase hit.
  return bestScore >= 2 ? best : null;
}

function isGreeting(message) {
  return /^(hi|hello|hey|salaam|salam|assalam|good (morning|afternoon|evening)|yo)\b/i.test(
    String(message || "").trim()
  );
}

function isThanks(message) {
  return /\b(thanks|thank you|thx|shukriya|great|awesome)\b/i.test(String(message || ""));
}

function statusNote(user) {
  if (!user) return "";
  const status = user.verificationStatus;
  if (status === "pending_review" || status === "pending") {
    return "\n\nYour account is currently under human review, so ride actions stay locked until it is approved.";
  }
  if (status === "rejected") {
    return "\n\nYour account is not approved for rides. Please contact the human safety team so a person can help.";
  }
  if (status === "approved" && (user.role === "rider" || user.role === "driver")) {
    if (!user.emailVerified && !user.phoneVerified) {
      return "\n\nYour account is verified. Verify your email to unlock ride actions.";
    }
    return user.role === "driver"
      ? "\n\nYour account and email are verified. You can go online from the driver dashboard."
      : "\n\nYour account and email are verified. You can book a ride now.";
  }
  return "";
}

function withFollowUps(topic, user) {
  const base = topic.gated ? topic.answer + statusNote(user) : topic.answer;
  return {
    reply: base,
    topic: topic.id,
    suggestions: topic.suggestions?.length ? topic.suggestions : DEFAULT_SUGGESTIONS,
    source: "local",
  };
}

function fallbackAnswer(user) {
  return {
    reply:
      "I can help with account formation, selfie and phone verification, booking, fares and " +
      "offers, cancellations, payments, ratings, safety and driver questions. Try one of the " +
      "suggestions below, or ask for the human safety team for anything account-specific." +
      statusNote(user),
    topic: "fallback",
    suggestions: DEFAULT_SUGGESTIONS,
    source: "local",
  };
}

function answerLocally({ message, topicId, user }) {
  const text = String(message || "").trim();

  if (topicId) {
    const requested = TOPICS.find((topic) => topic.id === topicId);
    if (requested) {
      const matched = matchTopic(text);
      // A follow-up with no fresh intent keeps the selected topic.
      if (!matched) return withFollowUps(requested, user);
    }
  }

  if (isThanks(text)) {
    return {
      reply: "You're welcome. Is there anything else about your account, a ride, or safety I can explain?",
      topic: "thanks",
      suggestions: DEFAULT_SUGGESTIONS,
      source: "local",
    };
  }

  const matched = matchTopic(text);
  if (matched) return withFollowUps(matched, user);

  if (isGreeting(text)) {
    return {
      reply: GREETING,
      topic: "greeting",
      suggestions: DEFAULT_SUGGESTIONS,
      source: "local",
    };
  }

  return fallbackAnswer(user);
}

function buildPolicyDigest() {
  return TOPICS.map((topic) => `${topic.id}: ${topic.answer}`).join("\n\n").slice(0, 9000);
}

function userContextLine(user) {
  if (!user) return "The user is not signed in.";
  const bits = [`role: ${user.role}`, `verification: ${user.verificationStatus}`];
  if (user.role === "driver" && user.licenceStatus) bits.push(`licence: ${user.licenceStatus}`);
  bits.push(`email verified: ${user.emailVerified || user.phoneVerified ? "yes" : "no"}`);
  return `The signed-in user has ${bits.join(", ")}.`;
}

function buildSystemPrompt(user) {
  return [
    "You are the SheDrive support guide, a concise, warm assistant for a women-only ride-hailing platform in Pakistan.",
    "Answer only questions about SheDrive accounts, verification, rides, fares, payments, safety, and app help.",
    "Use the policy digest below as the source of truth. Do not invent policies, fees, or approval outcomes.",
    "Never ask for or repeat passwords, OTP codes, selfies, or payment card numbers. Remind users never to share an OTP.",
    "For emergencies, tell the user to call local emergency services and use the in-ride SOS. Note that emergency-contact dispatch is a demo.",
    "You cannot approve, reject, unban, refund, or edit accounts. For account-specific decisions, direct the user to the human safety team.",
    "Keep replies under 160 words. Use short paragraphs or bullet lines starting with '- '. Be direct and helpful.",
    "",
    userContextLine(user),
    "",
    "POLICY DIGEST:",
    buildPolicyDigest(),
  ].join("\n");
}

function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((item) => item && (item.role === "user" || item.role === "assistant"))
    .slice(-MAX_HISTORY)
    .map((item) => ({
      role: item.role,
      content: String(item.content || "").slice(0, MAX_HISTORY_CHARS),
    }))
    .filter((item) => item.content);
}

async function answerWithLLM({ message, history, user }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.support.timeoutMs);

  try {
    const messages = [
      { role: "system", content: buildSystemPrompt(user) },
      ...sanitizeHistory(history),
      { role: "user", content: String(message).slice(0, 2000) },
    ];

    const response = await fetch(`${config.support.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.support.apiKey}`,
      },
      body: JSON.stringify({
        model: config.support.model,
        messages,
        temperature: 0.3,
        max_tokens: 500,
      }),
      signal: controller.signal,
    });

    if (!response.ok) throw new Error(`Support AI responded ${response.status}`);

    const payload = await response.json();
    const reply = payload?.choices?.[0]?.message?.content?.trim();
    if (!reply) throw new Error("Support AI returned an empty reply");

    return {
      reply,
      topic: "ai",
      suggestions: DEFAULT_SUGGESTIONS,
      source: "ai",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function answer({ message, history = [], topicId = "", user = null } = {}) {
  const useLLM =
    config.support.provider !== "local" &&
    Boolean(config.support.apiKey) &&
    typeof fetch === "function";

  if (useLLM) {
    try {
      return await answerWithLLM({ message, history, user });
    } catch (error) {
      // Keep the assistant useful even when the provider is down or misconfigured.
      console.warn("[support] AI provider failed, using local policy engine:", error.message);
    }
  }

  return answerLocally({ message, topicId, user });
}

function listTopics() {
  return TOPICS.map(({ id, label, prompt }) => ({ id, label, prompt }));
}

module.exports = {
  answer,
  listTopics,
  greeting: GREETING,
  defaultSuggestions: DEFAULT_SUGGESTIONS,
};
