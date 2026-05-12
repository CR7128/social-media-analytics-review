const http = require("node:http");
const fsSync = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");

const ROOT_DIR = __dirname;
loadLocalEnv(path.join(ROOT_DIR, ".env"));

const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const COURSE_DATA_PATH = path.join(PUBLIC_DIR, "data", "review-content.json");
const STORAGE_DIR = path.join(ROOT_DIR, "storage");
const MESSAGE_DATA_PATH = process.env.MESSAGE_DATA_PATH || path.join(STORAGE_DIR, "messages.json");
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1";
const MAX_BODY_BYTES = 1_000_000;
const PRACTICE_SET_SIZE = 5;
const SHORT_ANSWER_SET_SIZE = 1;
const AI_MULTIPLE_CHOICE_PER_SET = 3;
const MAX_WALL_MESSAGES = 120;
const AI_REQUEST_TIMEOUT_MS = Number(process.env.AI_REQUEST_TIMEOUT_MS || 14000);
const AI_GENERATION_TIMEOUT_MS = Number(process.env.AI_GENERATION_TIMEOUT_MS || 24000);
const VARIANT_GENERATION_TIMEOUT_MS = Number(process.env.VARIANT_GENERATION_TIMEOUT_MS || 7500);
const SEARCH_AI_TIMEOUT_MS = Number(process.env.SEARCH_AI_TIMEOUT_MS || 5500);
const MESSAGE_COLORS = new Set(["yellow", "blue", "green", "pink"]);
const PINNED_MESSAGES = [
  {
    id: "pinned-leon-exam",
    name: "Leon",
    body: "祝大家考试顺利！",
    color: "yellow",
    pinned: true,
    at: "2026-05-11T00:00:00.000Z"
  }
];

function loadLocalEnv(envPath) {
  if (!fsSync.existsSync(envPath)) return;
  const raw = fsSync.readFileSync(envPath, "utf8");
  raw.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return;
    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex <= 0) return;
    const key = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed.slice(separatorIndex + 1).trim().replace(/^['"]|['"]$/g, "");
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  });
}

function hasAiConfig() {
  return Boolean(compactText(process.env.DEEPSEEK_API_KEY));
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon"
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'"
  ].join("; ")
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(text);
}

async function readJsonBody(req) {
  let size = 0;
  const chunks = [];

  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw Object.assign(new Error("Request body is too large."), { statusCode: 413 });
    }
    chunks.push(chunk);
  }

  if (chunks.length === 0) return {};

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Request body must be valid JSON."), { statusCode: 400 });
  }
}

async function loadCourseData() {
  const raw = await fs.readFile(COURSE_DATA_PATH, "utf8");
  return JSON.parse(raw);
}

function compactText(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim();
}

function polishChineseStudyText(value) {
  return String(value || "")
    .replace(/\r\n?/g, "\n")
    .replace(/#{1,6}\s*/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/Influencer identification/gi, "网红/KOL 识别")
    .replace(/influencer identification/gi, "网红/KOL 识别")
    .replace(/influencer screening/gi, "网红/KOL 筛选")
    .replace(/identify influencers/gi, "筛选网红/KOL")
    .replace(/relevant influencers?/gi, "相关度高的网红/KOL")
    .replace(/potential influencers?/gi, "潜在网红/KOL")
    .replace(/\binfluencers\b/gi, "网红/KOL")
    .replace(/\binfluencer\b/gi, "网红/KOL")
    .replace(/影响者/g, "网红/KOL")
    .replace(/网红\/KOL\s*\/\s*KOLs?/gi, "网红/KOL")
    .replace(/网红\/KOL(?=[\u4e00-\u9fff])/g, "网红/KOL ")
    .replace(/正负中性/g, "正面/中性/负面")
    .replace(/campaign evaluation/gi, "营销活动效果评估")
    .replace(/flame detection/gi, "负面舆情预警")
    .replace(/dictionary method/gi, "词典法")
    .replace(/dictionary 与 LLM/g, "词典法与 LLM")
    .replace(/prompt和temperature/gi, "提示词和 temperature 参数")
    .replace(/\bprompt\b/gi, "提示词")
    .replace(/temperature(?!\s*参数)/gi, "temperature 参数")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cleanMessageBody(value) {
  return String(value || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 220);
}

function publicMessage(message) {
  return {
    id: compactText(message.id).slice(0, 80),
    name: compactText(message.name).slice(0, 20) || "同学",
    body: cleanMessageBody(message.body),
    color: MESSAGE_COLORS.has(message.color) ? message.color : "yellow",
    at: compactText(message.at) || new Date().toISOString(),
    pinned: Boolean(message.pinned)
  };
}

async function readStoredMessages() {
  try {
    const raw = await fs.readFile(MESSAGE_DATA_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.messages) ? parsed.messages.map(publicMessage).filter((message) => message.body) : [];
  } catch (error) {
    if (error.code === "ENOENT") return [];
    console.warn("Message wall storage read failed:", error.message);
    return [];
  }
}

async function writeStoredMessages(messages) {
  await fs.mkdir(path.dirname(MESSAGE_DATA_PATH), { recursive: true });
  const unique = [];
  const seen = new Set(PINNED_MESSAGES.map((message) => message.id));
  for (const message of messages.map(publicMessage)) {
    if (!message.body || seen.has(message.id)) continue;
    seen.add(message.id);
    unique.push({ ...message, pinned: false });
  }
  const payload = JSON.stringify({ messages: unique.slice(0, MAX_WALL_MESSAGES) }, null, 2);
  const tempPath = `${MESSAGE_DATA_PATH}.${Date.now()}.tmp`;
  await fs.writeFile(tempPath, payload, "utf8");
  await fs.rename(tempPath, MESSAGE_DATA_PATH);
}

async function getMessageWall() {
  const stored = await readStoredMessages();
  const sorted = stored
    .filter((message) => !message.pinned && !PINNED_MESSAGES.some((pinned) => pinned.id === message.id))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return [...PINNED_MESSAGES.map(publicMessage), ...sorted].slice(0, MAX_WALL_MESSAGES + PINNED_MESSAGES.length);
}

function getTopic(course, topicId) {
  return (course.topics || []).find((topic) => topic.id === topicId);
}

function buildCourseContext(course) {
  const modules = (course.modules || [])
    .map((module) => `Module: ${module.title}. ${module.summary}`)
    .join("\n");

  const topics = (course.topics || [])
    .map((topic) => {
      const checkpoints = (topic.checkpoints || []).join("; ");
      return `Topic: ${topic.title}. Summary: ${topic.summary}. Checkpoints: ${checkpoints}`;
    })
    .join("\n");

  const codeExamples = (course.questions || [])
    .filter((question) => question.code)
    .slice(0, 28)
    .map((question) => {
      const topic = getTopic(course, question.topicId);
      return [
        `Code pattern topic: ${topic?.title || question.topicId}.`,
        `Exam-style prompt: ${question.prompt}`,
        `Code: ${question.code}`,
        `Key idea: ${question.explanation}`
      ].join(" ");
    })
    .join("\n");

  const shortAnswerStyle = course.shortAnswerStyle
    ? `Short-answer style guide: ${course.shortAnswerStyle.promptPattern} ${course.shortAnswerStyle.lengthGuide} Rubric style: ${(course.shortAnswerStyle.rubricGuide || []).join("; ")}`
    : "";

  const multipleChoiceStyle = course.multipleChoiceStyle
    ? `Multiple-choice style guide: ${course.multipleChoiceStyle.promptPattern} ${course.multipleChoiceStyle.choiceGuide} Format style: ${(course.multipleChoiceStyle.formatGuide || []).join("; ")}`
    : "";

  const shortAnswerExamples = (course.shortAnswerQuestions || [])
    .slice(0, 12)
    .map((question) => {
      const topic = getTopic(course, question.topicId);
      return [
        `Short-answer pattern topic: ${topic?.title || question.topicId}.`,
        `Prompt style: ${question.prompt}`,
        question.code ? `Code style: ${question.code}` : "",
        `Rubric: ${(question.rubric || []).join("; ")}`
      ].filter(Boolean).join(" ");
    })
    .join("\n");

  return compactText(`${course.courseTitle}\n${course.description}\n${multipleChoiceStyle}\n${shortAnswerStyle}\n${modules}\n${topics}\nDistilled short-answer patterns:\n${shortAnswerExamples}\nDistilled R code patterns from course materials:\n${codeExamples}`);
}

function buildFocusedCourseContext(course, { topic, topicHints = [], questionType = "all", matches = null } = {}) {
  const topicList = topic ? [topic] : topicHints.length ? topicHints : (course.topics || []).slice(0, 5);
  const topicIds = new Set(topicList.map((item) => item.id));
  const moduleIds = new Set(topicList.map((item) => item.moduleId).filter(Boolean));
  const modules = (course.modules || [])
    .filter((module) => moduleIds.has(module.id))
    .map((module) => `Module: ${module.title}. ${module.summary}`)
    .join("\n");

  const topics = topicList
    .map((item) => {
      const checkpoints = (item.checkpoints || []).slice(0, 4).join("; ");
      const terms = (item.terms || []).slice(0, 6).join(", ");
      return `Topic ${item.id}: ${item.title}. ${item.summary}. Terms: ${terms}. Checkpoints: ${checkpoints}. ${item.reviewPrompt || ""}`;
    })
    .join("\n");

  const mcStyle = course.multipleChoiceStyle
    ? `MC style: ${course.multipleChoiceStyle.promptPattern} ${course.multipleChoiceStyle.choiceGuide}`
    : "";
  const shortStyle = course.shortAnswerStyle
    ? `Short-answer style: ${course.shortAnswerStyle.promptPattern} ${course.shortAnswerStyle.lengthGuide}`
    : "";
  const style = questionType === "short" ? shortStyle : `${mcStyle}\n${shortStyle}`;

  const relatedQuestions = (course.questions || [])
    .filter((question) => !topicIds.size || topicIds.has(question.topicId))
    .filter((question) => questionType === "all" || questionType === "short" || question.type === questionType || question.code)
    .slice(0, questionType === "short" ? 3 : 5)
    .map((question) => [
      `Example topic: ${getTopic(course, question.topicId)?.title || question.topicId}.`,
      `Prompt: ${question.prompt}`,
      question.code ? `Code: ${question.code}` : "",
      `Key idea: ${question.explanation}`
    ].filter(Boolean).join(" "))
    .join("\n");

  const shortExamples = (course.shortAnswerQuestions || [])
    .filter((question) => !topicIds.size || topicIds.has(question.topicId))
    .slice(0, 3)
    .map((question) => [
      `Short-answer example topic: ${getTopic(course, question.topicId)?.title || question.topicId}.`,
      `Prompt: ${question.prompt}`,
      question.code ? `Code: ${question.code}` : "",
      `Rubric: ${(question.rubric || []).slice(0, 5).join("; ")}`
    ].filter(Boolean).join(" "))
    .join("\n");

  const matched = matches ? [
    ...(matches.topics || []).slice(0, 4).map((item) => `Matched topic: ${item.title}. ${item.summary}. Terms: ${(item.terms || []).join(", ")}`),
    ...(matches.questions || []).slice(0, 5).map((item) => [
      `Matched question: ${item.prompt}`,
      item.code ? `Code: ${item.code}` : "",
      `Explanation: ${item.explanation}`
    ].filter(Boolean).join(" "))
  ].join("\n") : "";

  return compactText([
    course.courseTitle,
    course.description,
    modules,
    topics,
    style,
    matched,
    relatedQuestions ? `Relevant MC/code patterns:\n${relatedQuestions}` : "",
    shortExamples ? `Relevant short-answer patterns:\n${shortExamples}` : ""
  ].filter(Boolean).join("\n"));
}

function collectCourseKeywords(course) {
  const values = [
    course.courseTitle,
    course.description,
    ...(course.modules || []).flatMap((module) => [module.title, module.summary]),
    ...(course.topics || []).flatMap((topic) => [
      topic.title,
      topic.summary,
      ...(topic.terms || []),
      ...(topic.checkpoints || [])
    ])
  ];

  return values
    .flatMap((value) => compactText(value).toLowerCase().split(/[\s,.;:，。；：、/()]+/))
    .map((word) => word.trim())
    .filter((word) => word.length >= 2);
}

function isCourseRelated(course, topicId, text) {
  if (topicId && getTopic(course, topicId)) return true;
  const normalized = compactText(text).toLowerCase();
  if (!normalized) return false;
  return collectCourseKeywords(course).some((keyword) => {
    if (normalized.includes(keyword)) return true;
    if (/[\u4e00-\u9fff]/.test(keyword) && keyword.length >= 2) {
      return normalized.includes(keyword.slice(0, 2));
    }
    return false;
  });
}

function localExplanation(course, topicId, userQuestion) {
  const topic = getTopic(course, topicId) || (course.topics || [])[0];
  if (!topic) {
    return "暂时没有可用知识点。";
  }

  const checkpoints = (topic.checkpoints || [])
    .slice(0, 3)
    .map((item) => `- ${item}`)
    .join("\n");

  return polishChineseStudyText([
    `先看「${topic.title}」。`,
    topic.summary,
    checkpoints ? `重点：\n${checkpoints}` : "",
    topic.reviewPrompt ? `自测：${topic.reviewPrompt}` : "",
    userQuestion ? "先写出选择理由，再对照关键词。" : ""
  ]
    .filter(Boolean)
    .join("\n\n"));
}

function localVariantQuestion(course, topicId, avoidPrompt = "") {
  const variants = course.localVariants || [];
  const normalizedAvoid = compactText(avoidPrompt).toLowerCase();
  const notPrevious = (question) => !normalizedAvoid || compactText(question.prompt).toLowerCase() !== normalizedAvoid;
  const sameTopic = (question) => !topicId || question.topicId === topicId;
  const topicVariants = variants.filter((question) => sameTopic(question) && notPrevious(question));
  const topicQuestions = (course.questions || []).filter((question) => sameTopic(question) && notPrevious(question));
  const topicVariantsAny = variants.filter(sameTopic);
  const topicQuestionsAny = (course.questions || []).filter(sameTopic);
  const pool = topicVariants.length
    ? topicVariants
    : topicQuestions.length
    ? topicQuestions
    : topicVariantsAny.length
    ? topicVariantsAny
    : topicQuestionsAny.length
    ? topicQuestionsAny
    : variants.filter(notPrevious);

  if (pool.length > 0) {
    return prepareQuestionSet([pool[Math.floor(Math.random() * pool.length)]], 1)[0];
  }

  const fallback = (course.questions || []).find((question) => !topicId || question.topicId === topicId) || null;
  return fallback ? prepareQuestionSet([fallback], 1)[0] : null;
}

function localShortAnswerVariant(course, topicId, avoidPrompt = "") {
  const normalizedAvoid = compactText(avoidPrompt).toLowerCase();
  const pool = (course.shortAnswerQuestions || []).filter((question) => {
    const sameTopic = !topicId || question.topicId === topicId;
    const notPrevious = !normalizedAvoid || compactText(question.prompt).toLowerCase() !== normalizedAvoid;
    return sameTopic && notPrevious;
  });
  const fallbackPool = pool.length ? pool : (course.shortAnswerQuestions || []).filter((question) => !topicId || question.topicId === topicId);
  const anyPool = fallbackPool.length ? fallbackPool : (course.shortAnswerQuestions || []);
  return anyPool.length ? { ...anyPool[Math.floor(Math.random() * anyPool.length)] } : null;
}

function parseApiText(payload) {
  if (typeof payload.output_text === "string") return payload.output_text.trim();
  const parts = [];
  for (const item of payload.output || []) {
    for (const content of item.content || []) {
      if (typeof content.text === "string") parts.push(content.text);
      if (typeof content.output_text === "string") parts.push(content.output_text);
    }
  }
  return parts.join("\n").trim();
}

function parseChatText(payload) {
  return compactText(payload?.choices?.[0]?.message?.content || "");
}

function parseJsonPayload(text) {
  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

function shuffleItems(items) {
  return [...items].sort(() => Math.random() - 0.5);
}

function withAnswerAt(question, targetIndex) {
  const choices = [...(question.choices || [])];
  const currentIndex = Number(question.answerIndex);
  if (!Number.isInteger(currentIndex) || currentIndex < 0 || currentIndex >= choices.length) return question;
  if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= choices.length || targetIndex === currentIndex) {
    return { ...question, choices, answerIndex: currentIndex };
  }
  [choices[currentIndex], choices[targetIndex]] = [choices[targetIndex], choices[currentIndex]];
  return { ...question, choices, answerIndex: targetIndex };
}

function randomizeChoiceOrder(question) {
  const choices = Array.isArray(question.choices) ? question.choices : [];
  const answerIndex = Number(question.answerIndex);
  if (choices.length < 2 || !Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex >= choices.length) return question;
  const entries = shuffleItems(choices.map((choice, index) => ({ choice, correct: index === answerIndex })));
  return {
    ...question,
    choices: entries.map((entry) => entry.choice),
    answerIndex: entries.findIndex((entry) => entry.correct)
  };
}

function balanceAnswerPositions(questions) {
  const maxChoices = Math.max(0, ...questions.map((question) => (question.choices || []).length));
  const counts = Array.from({ length: maxChoices }, () => 0);
  const arranged = [];
  questions.forEach((question) => {
    const choiceCount = (question.choices || []).length;
    if (choiceCount < 2) {
      arranged.push(question);
      return;
    }
    const previous = arranged[arranged.length - 1]?.answerIndex;
    const beforePrevious = arranged[arranged.length - 2]?.answerIndex;
    const avoid = previous === beforePrevious ? previous : -1;
    const candidates = Array.from({ length: choiceCount }, (_, index) => index)
      .filter((candidate) => candidate !== avoid)
      .sort((a, b) => counts[a] - counts[b] || Math.random() - 0.5);
    const target = candidates[0] ?? Number(question.answerIndex);
    const updated = withAnswerAt(question, target);
    if (Number.isInteger(updated.answerIndex) && updated.answerIndex >= 0 && updated.answerIndex < choiceCount) {
      counts[updated.answerIndex] += 1;
    }
    arranged.push(updated);
  });
  return arranged;
}

function prepareQuestionSet(questions, count = PRACTICE_SET_SIZE) {
  return balanceAnswerPositions(questions.map(randomizeChoiceOrder)).slice(0, count);
}

async function callDeepSeekChat({ course, task, userText, json = false, timeoutMs = AI_REQUEST_TIMEOUT_MS, maxTokens, contextOverride }) {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error("AI service is not configured.");

  const baseUrl = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
  const model = process.env.DEEPSEEK_MODEL || "deepseek-v4-flash";
  const courseContext = compactText(contextOverride || buildCourseContext(course)).slice(0, contextOverride ? 4300 : 6500);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(1500, timeoutMs));

  try {
    const systemPrompt = [
      "You help with an unofficial student-made Social Media Analytics review tool.",
      "Only use the provided distilled course context.",
      "Do not recreate original course slides, assignments, quizzes, screenshots, or restricted material.",
      "Write concise Chinese study content for a student.",
      "Use natural Chinese for social media analytics: translate influencer as 网红/KOL, not 影响者; campaign as 营销活动; flame detection as 负面舆情预警 or 炎上预警; valence as 情感方向; dictionary method as 词典法.",
      "Avoid awkward literal translation. Keep English technical terms only when they are likely exam keywords.",
      "For multiple-choice practice-question JSON, write question prompts and answer choices in English. Do not include explanations unless requested.",
      "For short-answer practice-question JSON, write prompts in English and rubric items in concise English. Do not provide a standard/sample answer.",
      json ? "Return valid JSON only." : "",
      "Course context:",
      courseContext
    ].filter(Boolean).join("\n");

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: [`Task: ${task}`, userText].join("\n") }
        ],
        temperature: task.includes("generate") ? 0.72 : json ? 0.25 : 0.35,
        max_tokens: maxTokens || (json ? 2400 : 700),
        response_format: json ? { type: "json_object" } : undefined
      })
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(`AI service request failed (${response.status}). ${compactText(errorText).slice(0, 180)}`);
    }
    const payload = await response.json();
    const text = parseChatText(payload);
    if (!text) throw new Error("AI service returned an empty response.");
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

function localShortAnswerQuestions(course, { practiceMode, moduleId, topicId, count }) {
  const module = (course.modules || []).find((item) => item.id === moduleId);
  const selectedTopic = getTopic(course, topicId);
  const topicIds = module?.topicIds || [];
  const targetCount = Math.max(1, Math.min(Number(count) || SHORT_ANSWER_SET_SIZE, SHORT_ANSWER_SET_SIZE));
  const allShortAnswers = course.shortAnswerQuestions || [];
  const primary = allShortAnswers.filter((question) => {
    const matchesTopic = selectedTopic ? question.topicId === selectedTopic.id : true;
    const matchesModule = selectedTopic || practiceMode !== "chapter" || moduleId === "all" || topicIds.includes(question.topicId);
    return matchesTopic && matchesModule;
  });
  const seen = new Set(primary.map((question) => question.id));
  const fillers = [];
  const addFillers = (candidates) => {
    candidates.forEach((question) => {
      if (!seen.has(question.id)) {
        seen.add(question.id);
        fillers.push(question);
      }
    });
  };
  if (primary.length < targetCount && selectedTopic) {
    const selectedTopicModule = (course.modules || []).find((item) => (item.topicIds || []).includes(selectedTopic.id));
    const moduleTopicIds = selectedTopicModule?.topicIds || [];
    addFillers(allShortAnswers.filter((question) => moduleTopicIds.includes(question.topicId)));
  }
  if (primary.length + fillers.length < targetCount) {
    addFillers(allShortAnswers);
  }
  return shuffleItems([...primary, ...fillers]).slice(0, targetCount).map((question) => ({ ...question, source: "local" }));
}

function localPracticeQuestions(course, { practiceMode, moduleId, topicId, questionType, count }) {
  if (questionType === "short") {
    return localShortAnswerQuestions(course, { practiceMode, moduleId, topicId, count });
  }

  const module = (course.modules || []).find((item) => item.id === moduleId);
  const selectedTopic = getTopic(course, topicId);
  const topicIds = module?.topicIds || [];
  const targetCount = Math.max(1, Math.min(Number(count) || PRACTICE_SET_SIZE, PRACTICE_SET_SIZE));
  const primary = (course.questions || []).filter((question) => {
    const matchesTopic = selectedTopic ? question.topicId === selectedTopic.id : true;
    const matchesModule = selectedTopic || practiceMode !== "chapter" || moduleId === "all" || topicIds.includes(question.topicId);
    const matchesType = !questionType || questionType === "all" || question.type === questionType;
    return matchesTopic && matchesModule && matchesType;
  });
  const seen = new Set(primary.map((question) => question.id));
  const fillers = [];
  const addFillers = (candidates) => {
    candidates.forEach((question) => {
      if (!seen.has(question.id)) {
        seen.add(question.id);
        fillers.push(question);
      }
    });
  };
  if (primary.length < targetCount && selectedTopic) {
    const selectedTopicModule = (course.modules || []).find((item) => (item.topicIds || []).includes(selectedTopic.id));
    const moduleTopicIds = selectedTopicModule?.topicIds || [];
    addFillers((course.questions || []).filter((question) => {
      const matchesModule = moduleTopicIds.includes(question.topicId);
      const matchesType = !questionType || questionType === "all" || question.type === questionType;
      return matchesModule && matchesType;
    }));
  }
  if (primary.length + fillers.length < targetCount) {
    addFillers((course.questions || []).filter((question) => {
      const matchesType = !questionType || questionType === "all" || question.type === questionType;
      return matchesType;
    }));
  }
  return prepareQuestionSet(
    [...shuffleItems(primary), ...shuffleItems(fillers)],
    targetCount
  ).map((question) => ({ ...question, source: "local" }));
}

function normalizeGeneratedQuestion(question, index, course, fallbackTopicId) {
  const topicId = compactText(question.topicId || fallbackTopicId).slice(0, 80);
  const topic = getTopic(course, topicId) || (course.topics || [])[0];
  const choices = Array.isArray(question.choices)
    ? question.choices.map((choice) => compactText(choice).slice(0, 190)).filter(Boolean).slice(0, 5)
    : [];
  const answerIndex = Number(question.answerIndex);

  if (!topic || !compactText(question.prompt) || choices.length !== 5 || !Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex >= choices.length) {
    return null;
  }

  return {
    id: `ai-${Date.now()}-${index}`,
    source: "ai",
    topicId: topic.id,
    type: ["concept", "code", "scenario", "metric"].includes(question.type) ? question.type : "scenario",
    prompt: compactText(question.prompt).slice(0, 540),
    code: compactText(question.code || "").slice(0, 650),
    choices,
    answerIndex,
    explanation: compactText(question.explanation || "").slice(0, 700)
  };
}

function normalizeGeneratedShortAnswer(question, index, course, fallbackTopicId) {
  const topicId = compactText(question.topicId || fallbackTopicId).slice(0, 80);
  const topic = getTopic(course, topicId) || (course.topics || [])[0];
  const rubric = Array.isArray(question.rubric)
    ? question.rubric.map((item) => compactText(item).slice(0, 190)).filter(Boolean).slice(0, 6)
    : [];
  const prompt = compactText(question.prompt).slice(0, 620);

  if (!topic || !prompt || rubric.length < 3) return null;

  return {
    id: `ai-sa-${Date.now()}-${index}`,
    source: "ai",
    topicId: topic.id,
    type: "short",
    prompt,
    code: compactText(question.code || "").slice(0, 800),
    rubric
  };
}

function buildPracticeGenerationPrompt({ count, practiceMode, module, questionType, topicHints, focusTopic, seed }) {
  if (questionType === "short") {
    return [
      `Generate exactly ${count} new short-answer practice questions for Social Media Analytics.`,
      `Practice mode: ${practiceMode}. Chapter: ${module?.title || "any chapter"}.`,
      focusTopic ? `Focus topic: ${focusTopic.id} - ${focusTopic.title}.` : "Focus topic: mixed topics from the allowed list.",
      `Variation seed: ${seed}.`,
      "Match the provided review-example style: concise English short-answer prompts, often paired with short R code.",
      "Preferred shapes:",
      "1) Code interpretation: ask what the code does, what output to inspect, and how it supports a social media analysis.",
      "2) Concept/application: ask which method or metric fits a short business scenario and why.",
      "3) Limitation/comparison: ask what the method can and cannot tell the analyst.",
      "Do not copy original review questions. Create rewritten variants with the same exam feel.",
      "Prompt: 1-3 English sentences. Code: optional, usually 4-10 short lines.",
      "Do not generate an explanation, standard answer, sample answer, or feedback at this step.",
      "Include exactly 4 rubric items only as a hidden grading checklist for later feedback.",
      "Return raw JSON only. Do not use markdown fences or explanatory text outside JSON.",
      "Return JSON object exactly shaped as:",
      '{"questions":[{"topicId":"existing-topic-id","type":"short","prompt":"...","code":"optional short R code","rubric":["...","...","..."]}]}',
      "Allowed topics:",
      topicHints.map((topic) => `${topic.id}: ${topic.title} - ${topic.summary}`).join("\n")
    ].join("\n");
  }

  return [
    `Generate exactly ${count} new multiple-choice practice questions for Social Media Analytics.`,
    `Practice mode: ${practiceMode}. Chapter: ${module?.title || "any chapter"}. Question type: ${questionType}.`,
    focusTopic ? `Focus topic: ${focusTopic.id} - ${focusTopic.title}.` : "Focus topic: mixed topics from the allowed list.",
    `Variation seed: ${seed}.`,
    "Match the provided review-example style: English best-answer multiple-choice questions with 5 alternatives.",
    "Use a balanced mix of question shapes:",
    "1) Direct concept checks beginning with Which of the following.",
    "2) NOT/least-appropriate statement questions where the negative word is clearly capitalized.",
    "3) Brand or platform scenarios where the student chooses an analysis or metric.",
    "4) Short R code-recognition questions asking what the code does.",
    "Prioritize helping students recognize methods, metrics, and R code patterns from the course.",
    "Use the distilled course context, topic checkpoints, and R code patterns from course scripts.",
    "Only create multiple-choice questions. Do not create short-answer, true/false, or essay questions.",
    "Question prompts and answer choices must be in English.",
    "Do not generate explanations in this step. Explanations are generated later only for wrong answers.",
    "Keep each question moderate in length: prompt no more than 90 English words; optional code no more than 10 short lines; each choice no more than 22 English words.",
    "Each question must have exactly five choices and exactly one best answer.",
    "Distractors should be plausible course-related alternatives, not random unrelated answers.",
    "Use All of the above or None of the above at most once in a batch, and only when it genuinely fits.",
    "Distribute correct answer positions across A, B, C, D, and E. Avoid repeating the same correct answer position within this batch.",
    "Do not copy original course questions. Use rewritten or new variants only.",
    "Return raw JSON only. Do not use markdown fences or explanatory text outside JSON.",
    "Return JSON object exactly shaped as:",
    '{"questions":[{"topicId":"existing-topic-id","type":"code|scenario|concept|metric","prompt":"...","code":"optional short code","choices":["choice 1","choice 2","choice 3","choice 4","choice 5"],"answerIndex":0}]}',
    "Allowed topics:",
    topicHints.map((topic) => `${topic.id}: ${topic.title} - ${topic.summary}`).join("\n")
  ].join("\n");
}

async function generatePracticeQuestionBatch({ course, count, practiceMode, module, questionType, topicHints, focusTopic, fallbackTopicId, batchIndex }) {
  const prompt = buildPracticeGenerationPrompt({
    count,
    practiceMode,
    module,
    questionType,
    topicHints,
    focusTopic,
    seed: `${Date.now()}-${batchIndex}-${Math.random()}`
  });
  const answer = await callDeepSeekChat({
    course,
    task: "generate_practice_questions",
    userText: prompt,
    json: true,
    timeoutMs: AI_GENERATION_TIMEOUT_MS,
    maxTokens: questionType === "short" ? 1000 : 2200,
    contextOverride: buildFocusedCourseContext(course, { topic: focusTopic, topicHints, questionType })
  });
  const parsed = parseJsonPayload(answer);
  const allowedTopicIds = new Set((topicHints || []).map((topic) => topic.id));
  const normalize = questionType === "short" ? normalizeGeneratedShortAnswer : normalizeGeneratedQuestion;
  return Array.isArray(parsed?.questions)
    ? parsed.questions
      .map((question, index) => normalize(question, (batchIndex * 10) + index, course, fallbackTopicId))
      .filter(Boolean)
      .filter((question) => !allowedTopicIds.size || allowedTopicIds.has(question.topicId))
    : [];
}

function combineGeneratedAndLocalQuestions(generated, localQuestions, count) {
  const seenPrompts = new Set(generated.map((question) => compactText(question.prompt).toLowerCase()));
  const fillers = localQuestions
    .filter((question) => !seenPrompts.has(compactText(question.prompt).toLowerCase()))
    .slice(0, Math.max(0, count - generated.length));
  return prepareQuestionSet(shuffleItems([...generated, ...fillers]), count);
}

function localMistakeAnalysis(course, mistake, question) {
  const topic = getTopic(course, mistake.topicId || question.topicId) || (course.topics || [])[0];
  const selected = question.choices?.[mistake.selected] || "未记录";
  const correct = question.choices?.[question.answerIndex] || "未记录";
  const checkpoints = (topic?.checkpoints || []).slice(0, 3).join("；");
  return polishChineseStudyText([
    `这题对应「${topic?.title || "当前知识点"}」。`,
    `你选择的是「${selected}」，正确方向是「${correct}」。`,
    question.explanation ? `本地解析：${question.explanation}` : "",
    checkpoints ? `复盘时重点看：${checkpoints}。` : "",
    "同类代码题先说输入、处理、输出，再说业务含义。"
  ].filter(Boolean).join("\n\n"));
}

function keywordFragments(text) {
  return compactText(text)
    .toLowerCase()
    .split(/[^a-z0-9_+\u4e00-\u9fff]+/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 4)
    .slice(0, 10);
}

function localShortAnswerFeedback(course, question, userAnswer) {
  const topic = getTopic(course, question.topicId) || (course.topics || [])[0];
  const normalizedAnswer = compactText(userAnswer).toLowerCase();
  const rubric = Array.isArray(question.rubric) ? question.rubric : [];
  const covered = [];
  const missing = [];

  rubric.forEach((item) => {
    const fragments = keywordFragments(item);
    const matched = fragments.some((fragment) => normalizedAnswer.includes(fragment));
    if (matched) covered.push(item);
    else missing.push(item);
  });

  const lengthScore = Math.min(25, Math.floor(compactText(userAnswer).length / 18));
  const rubricScore = rubric.length ? Math.round((covered.length / rubric.length) * 70) : 35;
  const score = Math.max(25, Math.min(95, lengthScore + rubricScore));

  return {
    score,
    correct: score >= 70,
    covered: covered.slice(0, 4).map(polishChineseStudyText),
    missing: missing.slice(0, 4).map(polishChineseStudyText),
    feedback: polishChineseStudyText([
      covered.length ? `已经覆盖：${covered.slice(0, 2).join("；")}。` : "答案已经提交，但关键点还需要更明确。",
      missing.length ? `建议补上：${missing.slice(0, 2).join("；")}。` : "要点比较完整，继续保持“方法、代码、输出、场景”的结构。",
      topic?.reviewPrompt ? `复习提示：${topic.reviewPrompt}` : ""
    ].filter(Boolean).join("\n\n"))
  };
}

function searchableText(values) {
  return values
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function matchesQuery(text, query) {
  const normalized = compactText(query).toLowerCase();
  const tokens = normalized
    .split(/[\s,.;:，。；：、/()]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);
  if (text.includes(normalized)) return true;
  if (tokens.some((token) => text.includes(token))) return true;
  return collectSearchFragments(text).some((fragment) => normalized.includes(fragment));
}

function collectSearchFragments(text) {
  return text
    .split(/[\s,.;:，。；：、/()]+/)
    .map((item) => item.trim())
    .filter((item) => /[\u4e00-\u9fff]/.test(item) && item.length >= 2)
    .flatMap((item) => [item, item.slice(0, 2)])
    .filter((item) => item.length >= 2);
}

function searchCourseDatabase(course, query) {
  const normalized = compactText(query).toLowerCase();
  const topics = (course.topics || [])
    .filter((topic) => matchesQuery(searchableText([
      topic.id,
      topic.moduleId,
      topic.title,
      topic.summary,
      ...(topic.terms || []),
      ...(topic.checkpoints || []),
      topic.reviewPrompt
    ]), normalized))
    .slice(0, 5)
    .map((topic) => ({
      id: topic.id,
      title: topic.title,
      summary: topic.summary,
      terms: (topic.terms || []).slice(0, 5)
    }));

  const questions = (course.questions || [])
    .filter((question) => matchesQuery(searchableText([
      question.id,
      question.topicId,
      question.prompt,
      question.code || "",
      question.explanation,
      ...(question.choices || []),
      getTopic(course, question.topicId)?.title
    ]), normalized))
    .slice(0, 5)
    .map((question) => ({
      id: question.id,
      topicId: question.topicId,
      topicTitle: getTopic(course, question.topicId)?.title || "知识点",
      type: question.type,
      prompt: question.prompt,
      code: question.code || "",
      explanation: question.explanation
    }));

  const shortAnswers = (course.shortAnswerQuestions || [])
    .filter((question) => matchesQuery(searchableText([
      question.id,
      question.topicId,
      question.prompt,
      question.code || "",
      ...(question.rubric || []),
      getTopic(course, question.topicId)?.title
    ]), normalized))
    .slice(0, 4)
    .map((question) => ({
      id: question.id,
      topicId: question.topicId,
      topicTitle: getTopic(course, question.topicId)?.title || "知识点",
      type: "short",
      prompt: question.prompt,
      code: question.code || "",
      explanation: (question.rubric || []).join("；")
    }));

  const topicIds = new Set(topics.map((topic) => topic.id));
  const rankedQuestions = [...questions, ...shortAnswers]
    .sort((a, b) => Number(topicIds.has(b.topicId)) - Number(topicIds.has(a.topicId)));

  return { topics, questions: rankedQuestions.slice(0, 6) };
}

function localCourseSearchAnswer(course, query, matches) {
  const parts = [];
  if (matches.topics.length) {
    const topic = matches.topics[0];
    parts.push(`最接近「${topic.title}」。${topic.summary}`);
    if (topic.terms?.length) {
      parts.push(`相关术语：${topic.terms.join("、")}。`);
    }
  }
  if (matches.questions.length) {
    parts.push(`相关改写题：${matches.questions[0].prompt}`);
  }
  if (!parts.length) {
    const topic = (course.topics || [])[0];
    parts.push(topic ? `可搜索「${topic.title}」或输入相关代码。` : "暂无可搜索内容。");
  }
  return polishChineseStudyText(parts.join("\n\n"));
}

function normalizeSearchItems(items, limit = 5) {
  return Array.isArray(items)
    ? items
      .map((item) => {
        if (typeof item === "string") return { title: "", body: polishChineseStudyText(compactText(item).slice(0, 260)) };
        const title = polishChineseStudyText(compactText(item?.title).slice(0, 60));
        const body = compactText(item?.body || item?.text || item?.note).slice(0, 320);
        const keepEnglishQuestion = /题型|题目/.test(title);
        return {
          title,
          body: keepEnglishQuestion ? body : polishChineseStudyText(body)
        };
      })
      .filter((item) => item.body)
      .slice(0, limit)
    : [];
}

function normalizeCodeNotes(items, limit = 3) {
  return Array.isArray(items)
    ? items
      .map((item) => ({
        code: compactText(item?.code).slice(0, 420),
        note: polishChineseStudyText(compactText(item?.note || item?.body || item?.text).slice(0, 260))
      }))
      .filter((item) => item.code || item.note)
      .slice(0, limit)
    : [];
}

function localCourseSearchStructuredAnswer(course, query, matches) {
  const topic = matches.topics[0];
  const relatedQuestion = matches.questions[0];
  const summary = topic
    ? `最接近的知识点是「${topic.title}」。${topic.summary}`
    : relatedQuestion
    ? `这条搜索和「${relatedQuestion.topicTitle}」相关。`
    : "可以换一个课程术语、代码函数或章节关键词再搜。";

  const points = [];
  if (topic?.terms?.length) {
    points.push({ title: "关键词", body: polishChineseStudyText(topic.terms.slice(0, 5).join("、")) });
  }
  if (relatedQuestion) {
    points.push({ title: "相关题型", body: relatedQuestion.prompt });
  }

  const codeNotes = (matches.questions || [])
    .filter((question) => question.code)
    .slice(0, 2)
    .map((question) => ({
      code: question.code,
      note: polishChineseStudyText(question.explanation || `这段代码对应「${question.topicTitle}」。`)
    }));

  return {
    summary: polishChineseStudyText(summary),
    points,
    codeNotes,
    reviewTips: topic ? ["复习时先说清方法目的，再解释代码操作，最后连接到社交媒体场景。"] : []
  };
}

function normalizeStructuredSearchAnswer(value, fallback) {
  const source = value && typeof value === "object" ? value : {};
  const summary = polishChineseStudyText(compactText(source.summary || source.answer || fallback.summary).slice(0, 320))
    || "这条搜索可以从课程知识点和相关代码两个角度复习。";
  const points = normalizeSearchItems(source.points || source.keyPoints || source.sections, 5);
  const codeNotes = normalizeCodeNotes(source.codeNotes || source.code_notes, 3);
  const reviewTips = Array.isArray(source.reviewTips || source.review_tips)
    ? (source.reviewTips || source.review_tips).map((item) => polishChineseStudyText(compactText(item).slice(0, 180))).filter(Boolean).slice(0, 4)
    : [];

  return {
    summary,
    points: points.length ? points : normalizeSearchItems(fallback.points || [], 5),
    codeNotes: codeNotes.length ? codeNotes : normalizeCodeNotes(fallback.codeNotes || [], 3),
    reviewTips: reviewTips.length ? reviewTips : (fallback.reviewTips || []).map(polishChineseStudyText)
  };
}

function structuredSearchAnswerToText(answer) {
  return [
    answer.summary,
    ...(answer.points || []).map((item) => [item.title, item.body].filter(Boolean).join("：")),
    ...(answer.codeNotes || []).map((item) => [item.code, item.note].filter(Boolean).join(" => ")),
    ...(answer.reviewTips || [])
  ].filter(Boolean).join("\n");
}

async function callCourseApi({ course, topic, task, userText, json, timeoutMs, maxTokens, contextOverride }) {
  const topicText = topic ? `${topic.title}: ${topic.summary}` : "Use the closest course topic.";
  const shouldReturnJson = json ?? (
    task === "generate_variant_question"
    || task === "generate_short_answer_variant_question"
    || task === "generate_exam_style_mc_variant_question"
  );
  return callDeepSeekChat({
    course,
    task,
    userText: [
      `Topic: ${topicText}`,
      `Student request: ${userText}`
    ].join("\n"),
    json: shouldReturnJson,
    timeoutMs,
    maxTokens,
    contextOverride
  });
}

async function handleExplain(req, res) {
  const body = await readJsonBody(req);
  const course = await loadCourseData();
  const topicId = compactText(body.topicId).slice(0, 80);
  const question = compactText(body.question).slice(0, 1200);

  if (!isCourseRelated(course, topicId, question)) {
    return sendJson(res, 400, {
      ok: false,
      message: "只回答本课程相关问题。"
    });
  }

  const topic = getTopic(course, topicId);
  try {
    const answer = await callCourseApi({
      course,
      topic,
      task: "explain_review_question",
      userText: question
    });
    return sendJson(res, 200, { ok: true, answer: polishChineseStudyText(answer), fallback: false });
  } catch {
    return sendJson(res, 200, {
      ok: true,
      answer: localExplanation(course, topicId, question),
      fallback: true
    });
  }
}

async function handleGenerate(req, res) {
  const body = await readJsonBody(req);
  const course = await loadCourseData();
  const topicId = compactText(body.topicId).slice(0, 80);
  const questionType = compactText(body.questionType || "code").slice(0, 30);
  const previousPrompt = compactText(body.previousPrompt).slice(0, 500);
  const previousCode = compactText(body.previousCode).slice(0, 700);
  const seed = compactText(body.seed || `${Date.now()}-${Math.random()}`).slice(0, 120);
  const topic = getTopic(course, topicId);

  if (!topic) {
    return sendJson(res, 400, {
      ok: false,
      message: "请选择一个知识点。"
    });
  }

  if (questionType === "short") {
    try {
      const answer = await callCourseApi({
        course,
        topic,
        task: "generate_short_answer_variant_question",
        timeoutMs: Math.min(AI_GENERATION_TIMEOUT_MS, VARIANT_GENERATION_TIMEOUT_MS),
        maxTokens: 900,
        contextOverride: buildFocusedCourseContext(course, { topic, questionType: "short" }),
        userText: [
          "Create one new short-answer practice question for this same topic.",
          "Match the provided review-example style: concise English prompt, often code-based or scenario-based.",
          "Ask what the method/code does, what output matters, and how it applies to social media analytics.",
          previousPrompt ? `Do not repeat this previous prompt: ${previousPrompt}` : "",
          previousCode ? `Use a different code pattern than this if possible: ${previousCode}` : "",
          `Variation seed: ${seed}.`,
          "Prompt: 1-3 English sentences. Optional code: 4-10 short lines.",
          "Do not generate an explanation, standard answer, sample answer, or feedback at this step.",
          "Rubric: exactly 4 concise hidden grading items for later feedback.",
          "Return JSON with type short, prompt, optional code, rubric array, and topicId.",
          `topicId must be ${topic.id}.`
        ].filter(Boolean).join(" ")
      });

      const generated = parseJsonPayload(answer);
      const normalized = generated
        ? normalizeGeneratedShortAnswer({ ...generated, topicId: generated.topicId || topic.id }, 0, course, topic.id)
        : null;

      if (normalized) {
        return sendJson(res, 200, {
          ok: true,
          question: normalized,
          fallback: false
        });
      }
    } catch {
      const question = localShortAnswerVariant(course, topicId, previousPrompt);
      return sendJson(res, 200, {
        ok: true,
        question,
        fallback: true
      });
    }

    const question = localShortAnswerVariant(course, topicId, previousPrompt);
    return sendJson(res, 200, {
      ok: true,
      question,
      fallback: true
    });
  }

  try {
    const answer = await callCourseApi({
      course,
      topic,
      task: "generate_exam_style_mc_variant_question",
      timeoutMs: Math.min(AI_GENERATION_TIMEOUT_MS, VARIANT_GENERATION_TIMEOUT_MS),
      maxTokens: 950,
      contextOverride: buildFocusedCourseContext(course, { topic, questionType }),
      userText: [
        "Create one new multiple-choice practice question for this same topic.",
        "Match the provided review-example style: best-answer question with exactly 5 alternatives.",
        "Use one of these shapes: Which of the following, Which statement is NOT true, short brand scenario, or short R code-recognition.",
        "Focus on recognizing or explaining R code patterns from the distilled course context whenever possible.",
        `Preferred question type: ${questionType}.`,
        previousPrompt ? `Do not repeat this previous prompt: ${previousPrompt}` : "",
        previousCode ? `Use a different code pattern than this if possible: ${previousCode}` : "",
        `Variation seed: ${seed}.`,
        "Write the prompt and choices in English.",
        "Keep the prompt moderate in length: no more than 90 English words, and code no more than 10 short lines.",
        "Use exactly five answer choices. Only one answer should be the best answer.",
        "Distractors should be plausible course-related alternatives.",
        "Avoid copying any original quiz or assignment wording.",
        "Randomize the correct answer position across A-E; do not default to A.",
        "Do not generate an explanation in this step.",
        "Return short JSON with type, prompt, optional code, choices array, answerIndex number, and topicId.",
        `topicId must be ${topic.id}.`
      ].filter(Boolean).join(" ")
    });

    const generated = parseJsonPayload(answer);

    const normalized = generated && Array.isArray(generated.choices)
      ? normalizeGeneratedQuestion({
        ...generated,
        topicId: generated.topicId || topic.id,
        type: generated.type || questionType || "code"
      }, 0, course, topic.id)
      : null;

    if (normalized) {
      const [question] = prepareQuestionSet([normalized], 1);
      return sendJson(res, 200, {
        ok: true,
        question,
        fallback: false
      });
    }

    return sendJson(res, 200, {
      ok: true,
      answer,
      fallback: false
    });
  } catch {
    const question = localVariantQuestion(course, topicId, previousPrompt);
    return sendJson(res, 200, {
      ok: true,
      question,
      fallback: true
    });
  }
}

async function handlePracticeQuestions(req, res) {
  const body = await readJsonBody(req);
  const course = await loadCourseData();
  const practiceMode = compactText(body.practiceMode) === "chapter" ? "chapter" : "random";
  const moduleId = compactText(body.moduleId || "all").slice(0, 80) || "all";
  const topicId = compactText(body.topicId || "").slice(0, 80);
  const selectedTopic = getTopic(course, topicId);
  const questionType = compactText(body.questionType || "all").slice(0, 30) || "all";
  const source = compactText(body.source || "ai");
  const maxCount = questionType === "short" ? SHORT_ANSWER_SET_SIZE : PRACTICE_SET_SIZE;
  const count = Math.max(1, Math.min(Number(body.count) || maxCount, maxCount));
  const localQuestions = localPracticeQuestions(course, { practiceMode, moduleId, topicId: selectedTopic?.id, questionType, count });
  const module = (course.modules || []).find((item) => item.id === moduleId);
  const fallbackTopicId = selectedTopic?.id || module?.topicIds?.[0] || course.topics?.[0]?.id;

  if (source === "local") {
    return sendJson(res, 200, {
      ok: true,
      questions: localQuestions,
      fallback: true,
      aiStatus: "not-requested"
    });
  }

  if (!hasAiConfig()) {
    return sendJson(res, 200, {
      ok: true,
      questions: localQuestions,
      fallback: true,
      aiStatus: "not-configured"
    });
  }

  try {
    const topicHints = selectedTopic
      ? [selectedTopic]
      : (practiceMode === "chapter" && module)
      ? (module.topicIds || []).map((id) => getTopic(course, id)).filter(Boolean)
      : (course.topics || []).slice(0, 8);
    const aiCount = questionType === "short"
      ? count
      : Math.min(AI_MULTIPLE_CHOICE_PER_SET, count);
    const generated = await generatePracticeQuestionBatch({
      course,
      count: aiCount,
      practiceMode,
      module,
      questionType,
      topicHints,
      focusTopic: selectedTopic,
      fallbackTopicId,
      batchIndex: 0
    });

    if (generated.length) {
      return sendJson(res, 200, {
        ok: true,
        questions: questionType === "short"
          ? generated.slice(0, count)
          : combineGeneratedAndLocalQuestions(generated, localQuestions, count),
        fallback: false,
        aiStatus: "generated",
        aiCount: generated.length,
        localCount: questionType === "short" ? 0 : Math.max(0, count - generated.length),
        partialFallback: generated.length < aiCount
      });
    }
    throw new Error("AI service returned invalid questions.");
  } catch (error) {
    console.warn("AI question generation fell back:", error.message);
    return sendJson(res, 200, {
      ok: true,
      questions: localQuestions,
      fallback: true,
      aiStatus: "fallback"
    });
  }
}

async function handleShortAnswerFeedback(req, res) {
  const body = await readJsonBody(req);
  const course = await loadCourseData();
  const question = body.question || {};
  const userAnswer = compactText(body.answer).slice(0, 2400);
  const topic = getTopic(course, question.topicId);

  if (!question.prompt || !userAnswer) {
    return sendJson(res, 400, {
      ok: false,
      message: "请先写下你的回答。"
    });
  }

  if (!isCourseRelated(course, question.topicId, `${question.prompt} ${question.code || ""}`)) {
    return sendJson(res, 400, {
      ok: false,
      message: "只处理本课程相关题目。"
    });
  }

  try {
      const prompt = [
        "Evaluate this student's English short answer for a Social Media Analytics exam-style review question.",
        "There is no single standard answer. Do not provide a standard answer or sample answer.",
        "Return concise JSON only with score 0-100, correct boolean, covered array, missing array, and feedback string in Chinese.",
        "Use the rubric. Reward answers that name the method, explain the code operation or concept, mention output interpretation, and connect to a social media scenario.",
        "For concept questions, reward clear advantages, limitations, and appropriate use cases.",
        "For code questions, reward identification of parameters, created variables, model outputs, and interpretation.",
        "Do not be overly harsh about grammar if the meaning is clear.",
        "Do not use markdown markers such as ###, **, or bullet symbols in the feedback string. Use plain Chinese sentences with clear labels.",
      `Topic: ${topic?.title || "unknown"}`,
      `Question: ${compactText(question.prompt).slice(0, 700)}`,
      question.code ? `Code: ${compactText(question.code).slice(0, 900)}` : "",
      `Rubric: ${(question.rubric || []).map((item) => `- ${compactText(item)}`).join("\n")}`,
      `Student answer: ${userAnswer}`
    ].filter(Boolean).join("\n");

    const answer = await callDeepSeekChat({
      course,
      task: "evaluate_short_answer",
      userText: prompt,
      json: true
    });
    const parsed = parseJsonPayload(answer);
    if (parsed && Number.isFinite(Number(parsed.score))) {
      return sendJson(res, 200, {
        ok: true,
        score: Math.max(0, Math.min(100, Math.round(Number(parsed.score)))),
        correct: Boolean(parsed.correct ?? Number(parsed.score) >= 70),
        covered: Array.isArray(parsed.covered) ? parsed.covered.slice(0, 5).map(compactText).filter(Boolean) : [],
        missing: Array.isArray(parsed.missing) ? parsed.missing.slice(0, 5).map(compactText).filter(Boolean) : [],
        feedback: polishChineseStudyText(compactText(parsed.feedback || parsed.explanation).slice(0, 900)) || "已整理本次解析。",
        fallback: false
      });
    }
    throw new Error("Invalid short-answer feedback.");
  } catch {
    return sendJson(res, 200, {
      ok: true,
      ...localShortAnswerFeedback(course, question, userAnswer),
      fallback: true
    });
  }
}

async function handleMistakeAnalysis(req, res) {
  const body = await readJsonBody(req);
  const course = await loadCourseData();
  const mistake = body.mistake || {};
  const question = body.question || mistake.question || {};
  const topic = getTopic(course, mistake.topicId || question.topicId);
  const isShortAnswer = question.type === "short" || Array.isArray(question.rubric);

  if (isShortAnswer) {
    const userAnswer = compactText(mistake.userAnswer || body.answer || "").slice(0, 2400);
    if (!question.prompt || !userAnswer) {
      return sendJson(res, 200, {
        ok: true,
        answer: "按“方法、代码、输出、场景”的顺序补全答案。",
        fallback: true
      });
    }

    try {
      const prompt = [
        "Analyze this weak short answer for a student. Be concise and course-related.",
        `Topic: ${topic?.title || "unknown"}`,
        `Question: ${compactText(question.prompt).slice(0, 700)}`,
        question.code ? `Code: ${compactText(question.code).slice(0, 900)}` : "",
        `Rubric: ${(question.rubric || []).map((item) => `- ${compactText(item)}`).join("\n")}`,
        `Student answer: ${userAnswer}`,
        "Explain in Chinese what the student missed and how to improve next time.",
        "Do not provide a standard answer or sample answer.",
        "Use the exam-answer structure: method/concept, code operation or key idea, output or evidence, and social media application.",
        "Do not use markdown markers such as ###, **, or raw bullet symbols. Use clear short paragraphs."
      ].filter(Boolean).join("\n");

      const answer = await callDeepSeekChat({
        course,
        task: "analyze_short_answer_gap",
        userText: prompt,
        json: false
      });
      return sendJson(res, 200, { ok: true, answer: polishChineseStudyText(answer), fallback: false });
    } catch {
      const feedback = localShortAnswerFeedback(course, question, userAnswer);
      return sendJson(res, 200, {
        ok: true,
        answer: feedback.feedback,
        fallback: true
      });
    }
  }

  if (!question.prompt || !Array.isArray(question.choices)) {
    return sendJson(res, 400, {
      ok: false,
      message: "错题信息不足。"
    });
  }

  try {
    const prompt = [
      "Analyze this wrong answer for a student. Be specific, concise, and course-related.",
      `Topic: ${topic?.title || "unknown"}`,
      `Question: ${compactText(question.prompt).slice(0, 700)}`,
      question.code ? `Code: ${compactText(question.code).slice(0, 900)}` : "",
      `Choices: ${(question.choices || []).map((choice, index) => `${index}: ${compactText(choice)}`).join(" | ")}`,
      `Student selected index: ${Number(mistake.selected)}`,
      `Correct index: ${Number(question.answerIndex)}`,
      "Explain why the selected answer is tempting but wrong, why the correct answer fits, and what rule to remember next time.",
      "Do not use markdown markers such as ###, **, or raw bullet symbols. Use clear short paragraphs."
    ].filter(Boolean).join("\n");

    const answer = await callDeepSeekChat({
      course,
      task: "analyze_wrong_answer",
      userText: prompt,
      json: false
    });
    return sendJson(res, 200, { ok: true, answer: polishChineseStudyText(answer), fallback: false });
  } catch {
    return sendJson(res, 200, {
      ok: true,
      answer: localMistakeAnalysis(course, mistake, question),
      fallback: true
    });
  }
}

async function handleCourseSearch(req, res) {
  const body = await readJsonBody(req);
  const course = await loadCourseData();
  const query = compactText(body.query).slice(0, 500);

  if (query.length < 2) {
    return sendJson(res, 400, {
      ok: false,
      message: "请补充问题。"
    });
  }

  const matches = searchCourseDatabase(course, query);
  const hasDatabaseMatch = matches.topics.length > 0 || matches.questions.length > 0;
  if (!hasDatabaseMatch && !isCourseRelated(course, "", query)) {
    return sendJson(res, 400, {
      ok: false,
      message: "只回答本课程相关问题。"
    });
  }

  try {
    const databaseContext = [
      ...matches.topics.map((topic) => `Topic: ${topic.title}. ${topic.summary}. Terms: ${(topic.terms || []).join(", ")}`),
      ...matches.questions.map((question) => [
        `Practice question: ${question.prompt}.`,
        question.code ? `Code: ${question.code}.` : "",
        `Explanation: ${question.explanation}`
      ].filter(Boolean).join(" "))
    ].join("\n");

    const answer = await callDeepSeekChat({
      course,
      task: "course_search_answer",
      userText: [
        `Student search query: ${query}`,
        "Use only the course context and these local database matches.",
        "If the query is outside Social Media Analytics, refuse briefly.",
        "Return concise Chinese JSON, not markdown.",
        "Do not use markdown markers such as ###, **, or bullet symbols in any JSON string.",
        "Use polished course wording: 网红/KOL, 营销活动效果评估, 负面舆情预警, 情感方向, 词典法.",
        "Shape: {\"summary\":\"one sentence\",\"points\":[{\"title\":\"...\",\"body\":\"...\"}],\"codeNotes\":[{\"code\":\"optional R code\",\"note\":\"what it means\"}],\"reviewTips\":[\"...\"]}.",
        "Keep points short and easy to scan. Use codeNotes only when code is relevant.",
        databaseContext ? `Local database matches:\n${databaseContext}` : "No exact local database match, but answer only if the query is clearly course-related."
      ].join("\n"),
      json: true,
      timeoutMs: SEARCH_AI_TIMEOUT_MS,
      maxTokens: 900,
      contextOverride: buildFocusedCourseContext(course, { matches, topicHints: matches.topics })
    });
    const fallback = localCourseSearchStructuredAnswer(course, query, matches);
    const structuredAnswer = normalizeStructuredSearchAnswer(parseJsonPayload(answer), fallback);

    return sendJson(res, 200, {
      ok: true,
      answer: structuredSearchAnswerToText(structuredAnswer),
      structuredAnswer,
      matches,
      fallback: false
    });
  } catch {
    const structuredAnswer = localCourseSearchStructuredAnswer(course, query, matches);
    return sendJson(res, 200, {
      ok: true,
      answer: localCourseSearchAnswer(course, query, matches),
      structuredAnswer,
      matches,
      fallback: true
    });
  }
}

async function handleAiStatus(req, res) {
  return sendJson(res, 200, {
    ok: true,
    configured: hasAiConfig()
  });
}

async function handleGetMessages(req, res) {
  return sendJson(res, 200, {
    ok: true,
    messages: await getMessageWall()
  });
}

async function handleCreateMessage(req, res) {
  const body = await readJsonBody(req);
  const messageBody = cleanMessageBody(body.body);

  if (!messageBody) {
    return sendJson(res, 400, {
      ok: false,
      message: "请先写一点内容。"
    });
  }

  const stored = await readStoredMessages();
  const message = publicMessage({
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: compactText(body.name).slice(0, 20) || "同学",
    body: messageBody,
    color: MESSAGE_COLORS.has(body.color) ? body.color : "yellow",
    at: new Date().toISOString(),
    pinned: false
  });

  await writeStoredMessages([message, ...stored]);

  return sendJson(res, 201, {
    ok: true,
    message,
    messages: await getMessageWall()
  });
}

async function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(url.pathname);
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const safePath = path.normalize(requestedPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    return sendText(res, 403, "Forbidden");
  }

  try {
    const file = await fs.readFile(filePath);
    const extension = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      "Content-Type": MIME_TYPES[extension] || "application/octet-stream",
      "Cache-Control": extension === ".html" ? "no-store" : "public, max-age=300"
    });
    res.end(file);
  } catch (error) {
    if (error.code === "ENOENT") return sendText(res, 404, "Not found");
    return sendText(res, 500, "Server error");
  }
}

async function route(req, res) {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

    if (req.method === "GET" && url.pathname === "/healthz") {
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "GET" && url.pathname === "/api/messages") {
      return handleGetMessages(req, res);
    }

    if (req.method === "GET" && url.pathname === "/api/ai-status") {
      return handleAiStatus(req, res);
    }

    if (req.method === "POST" && url.pathname === "/api/messages") {
      return handleCreateMessage(req, res);
    }

    if (req.method === "POST" && url.pathname === "/api/explain") {
      return handleExplain(req, res);
    }

    if (req.method === "POST" && url.pathname === "/api/generate") {
      return handleGenerate(req, res);
    }

    if (req.method === "POST" && url.pathname === "/api/practice-questions") {
      return handlePracticeQuestions(req, res);
    }

    if (req.method === "POST" && url.pathname === "/api/short-answer-feedback") {
      return handleShortAnswerFeedback(req, res);
    }

    if (req.method === "POST" && url.pathname === "/api/mistake-analysis") {
      return handleMistakeAnalysis(req, res);
    }

    if (req.method === "POST" && url.pathname === "/api/course-search") {
      return handleCourseSearch(req, res);
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      return sendText(res, 405, "Method not allowed");
    }

    return serveStatic(req, res);
  } catch (error) {
    const statusCode = error.statusCode || 500;
    return sendJson(res, statusCode, {
      ok: false,
      message: statusCode >= 500 ? "暂时没有处理成功。" : error.message
    });
  }
}

const server = http.createServer(route);

server.listen(PORT, HOST, () => {
  const label = HOST === "0.0.0.0" ? "localhost" : HOST;
  console.log(`Review site running at http://${label}:${PORT}`);
});
