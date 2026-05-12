const DATA_URL = "/data/review-content.json";
const STORAGE_KEY = "review-practice-progress-v1";
const SEARCH_HISTORY_KEY = "review-practice-search-history-v1";
const MESSAGE_COLORS = ["yellow", "blue", "green", "pink"];
const PRACTICE_SET_SIZE = 5;
const SHORT_ANSWER_SET_SIZE = 1;

const LANDING_CODE_SNIPPETS = [
  "library(data.table)",
  "tweets[, .N, by = hashtag]",
  "mean(sentiment_score, na.rm = TRUE)",
  "topicmodels::LDA(dtm, k = 3)",
  "igraph::degree(network)",
  "betweenness(graph, directed = FALSE)",
  "cosine_similarity(influencer, brand)",
  "lm(sales ~ posts + engagement)",
  "ggplot(daily, aes(date, mentions))",
  "table(review_language)",
  "str_detect(text, keyword)",
  "merge(comments, users, by = 'id')"
];

const state = {
  course: null,
  view: "overview",
  practiceMode: "random",
  selectedModule: "all",
  questionSource: "local",
  mode: "mixed",
  selectedTopic: "all",
  questionType: "all",
  questionQueue: [],
  currentIndex: 0,
  answers: [],
  shortDrafts: {},
  sessionRecorded: false,
  practiceLoading: false,
  replacingQuestion: false,
  practiceNotice: "",
  shortAnswerPrefetch: null,
  shortAnswerPrefetchKey: "",
  shortAnswerPrefetchLoading: false,
  assistant: null,
  progress: loadProgress(),
  messages: [],
  messagesLoading: false,
  messagesError: "",
  messagePosting: false,
  mistakeAnalyses: {},
  messageDraft: "",
  nicknameDraft: "",
  messageColorDraft: "yellow",
  search: "",
  searchLoading: false,
  searchResult: null,
  searchHistory: loadSearchHistory()
};

const app = document.querySelector("#app");
const toast = document.querySelector("#toast");

async function postJson(url, body, timeoutMs = 30000) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = await response.json();
    return { response, data };
  } finally {
    window.clearTimeout(timeout);
  }
}

function loadProgress() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return {
      topics: stored.topics || {},
      mistakes: stored.mistakes || [],
      sessions: stored.sessions || []
    };
  } catch {
    return { topics: {}, mistakes: [], sessions: [] };
  }
}

function loadSearchHistory() {
  try {
    const stored = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || "[]");
    return Array.isArray(stored) ? stored.slice(0, 12) : [];
  } catch {
    return [];
  }
}

function saveProgress() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
}

function saveSearchHistory() {
  localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(state.searchHistory));
}

function refocusSearchInput() {
  window.setTimeout(() => {
    const input = byId("site-search");
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }, 0);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function polishStudyCopy(value) {
  return String(value || "")
    .replace(/#{1,6}\s*/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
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
    .replace(/temperature(?!\s*参数)/gi, "temperature 参数");
}

function cleanMarkdownText(value) {
  return String(value || "")
    .replace(/\*\*/g, "")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function renderInlineStudyText(value) {
  return escapeHtml(value)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>");
}

function prepareStudyText(value) {
  return polishStudyCopy(String(value || ""))
    .replace(/\r\n?/g, "\n")
    .replace(/\s+(#{2,6}\s+)/g, "\n$1")
    .replace(/\s+(\d+\.\s+)/g, "\n$1")
    .replace(/\s+[-*]\s+(?=[\u4e00-\u9fffA-Za-z0-9`])/g, "\n- ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function renderStudyText(value, fallback = "暂时没有内容。") {
  const text = prepareStudyText(value || fallback);
  if (!text) return `<div class="formatted-text"><p>${escapeHtml(fallback)}</p></div>`;

  const parts = [];
  let listItems = [];
  const flushList = () => {
    if (!listItems.length) return;
    parts.push(`<ul>${listItems.map((item) => `<li>${renderInlineStudyText(item)}</li>`).join("")}</ul>`);
    listItems = [];
  };

  text.split(/\n+/).map((line) => line.trim()).filter(Boolean).forEach((line) => {
    const heading = line.match(/^#{1,6}\s*(.+)$/);
    if (heading) {
      flushList();
      parts.push(`<h5>${renderInlineStudyText(heading[1].replace(/\*\*/g, ""))}</h5>`);
      return;
    }

    const bullet = line.match(/^[-*]\s+(.+)$/) || line.match(/^\d+\.\s+(.+)$/);
    if (bullet) {
      listItems.push(bullet[1]);
      return;
    }

    flushList();
    parts.push(`<p>${renderInlineStudyText(line)}</p>`);
  });
  flushList();

  return `<div class="formatted-text">${parts.join("")}</div>`;
}

function percent(value) {
  return `${clampPercent(value)}%`;
}

function clampPercent(value) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function byId(id) {
  return document.getElementById(id);
}

function motionSafeBehavior() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function scrollPageTop() {
  window.scrollTo({ top: 0, behavior: motionSafeBehavior() });
}

function focusSoon(id) {
  window.setTimeout(() => {
    const target = byId(id);
    target?.focus({ preventScroll: true });
    if (typeof target?.setSelectionRange === "function") {
      target.setSelectionRange(target.value.length, target.value.length);
    }
  }, 0);
}

function getTopic(topicId) {
  return state.course.topics.find((topic) => topic.id === topicId);
}

function getModule(moduleId) {
  return state.course.modules.find((module) => module.id === moduleId);
}

function isShortAnswerQuestion(question) {
  return question?.type === "short";
}

function practiceSetSize() {
  return state.questionType === "short" ? SHORT_ANSWER_SET_SIZE : PRACTICE_SET_SIZE;
}

function practiceRequestScopeKey() {
  return [
    state.practiceMode,
    state.selectedModule,
    state.selectedTopic,
    state.questionType,
    state.questionSource
  ].join("|");
}

function questionsForTopic(topicId) {
  return state.course.questions.filter((question) => {
    const matchesTopic = topicId === "all" || question.topicId === topicId;
    const matchesType = state.questionType === "all" || question.type === state.questionType;
    return matchesTopic && matchesType;
  });
}

function questionsForModule(moduleId) {
  const module = getModule(moduleId);
  const topicIds = module?.topicIds || [];
  return state.course.questions.filter((question) => {
    const matchesModule = moduleId === "all" || topicIds.includes(question.topicId);
    const matchesType = state.questionType === "all" || question.type === state.questionType;
    return matchesModule && matchesType;
  });
}

function shortAnswersForTopic(topicId) {
  return (state.course.shortAnswerQuestions || []).filter((question) => topicId === "all" || question.topicId === topicId);
}

function shortAnswersForModule(moduleId) {
  const module = getModule(moduleId);
  const topicIds = module?.topicIds || [];
  return (state.course.shortAnswerQuestions || []).filter((question) => moduleId === "all" || topicIds.includes(question.topicId));
}

function topicStats(topicId) {
  const stats = state.progress.topics[topicId] || { attempted: 0, correct: 0 };
  const accuracy = stats.attempted ? (stats.correct / stats.attempted) * 100 : 0;
  return { ...stats, accuracy };
}

function overallStats() {
  const topics = state.course?.topics || [];
  const totals = topics.reduce(
    (acc, topic) => {
      const stats = topicStats(topic.id);
      acc.attempted += stats.attempted;
      acc.correct += stats.correct;
      return acc;
    },
    { attempted: 0, correct: 0 }
  );
  return {
    ...totals,
    accuracy: totals.attempted ? (totals.correct / totals.attempted) * 100 : 0
  };
}

function weakTopics(limit = 3) {
  return state.course.topics
    .map((topic) => ({ topic, stats: topicStats(topic.id) }))
    .sort((a, b) => {
      const aScore = a.stats.attempted ? a.stats.accuracy : -1;
      const bScore = b.stats.attempted ? b.stats.accuracy : -1;
      return aScore - bScore;
    })
    .slice(0, limit);
}

function practiceScopeLabel() {
  if (state.practiceMode === "chapter") {
    return getModule(state.selectedModule)?.title || "全部章节";
  }
  return "随机出题";
}

function getQuestionFromMistake(mistake) {
  return mistake.question
    || state.course.questions.find((question) => question.id === mistake.questionId)
    || (state.course.shortAnswerQuestions || []).find((question) => question.id === mistake.questionId);
}

function mistakeEntries() {
  return state.progress.mistakes
    .map((mistake) => ({ mistake, question: getQuestionFromMistake(mistake) }))
    .filter(({ question }) => question);
}

function livePracticeStats() {
  const stored = overallStats();
  const pendingAnswers = state.sessionRecorded ? [] : state.answers.filter((answer) => answer && !answer.loading);
  const pendingCorrect = pendingAnswers.filter((answer) => answer.correct).length;
  const attempted = stored.attempted + pendingAnswers.length;
  const correct = stored.correct + pendingCorrect;
  const pendingMistakes = pendingAnswers.filter((answer) => !answer.correct).length;
  return {
    attempted,
    correct,
    accuracy: attempted ? (correct / attempted) * 100 : 0,
    mistakes: state.progress.mistakes.length + pendingMistakes
  };
}

function setView(view) {
  const previousView = state.view;
  state.view = view;
  state.assistant = null;
  const activeView = publicViewGroup(view);
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.view === activeView);
  });
  render();
  if (view === "mistakes") {
    window.setTimeout(ensureMistakeAnalyses, 0);
  }
  app.focus({ preventScroll: true });
  if (previousView !== view) scrollPageTop();
  if (view === "search") refocusSearchInput();
  if (view === "messages") fetchMessages({ silent: state.messages.length > 0 });
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(showToast.timeout);
  showToast.timeout = window.setTimeout(() => toast.classList.remove("is-visible"), 2600);
}

function shuffle(items) {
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
  const entries = shuffle(choices.map((choice, index) => ({ choice, correct: index === answerIndex })));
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
    const choices = question.choices || [];
    if (choices.length < 2) {
      arranged.push(question);
      return;
    }
    const previous = arranged[arranged.length - 1]?.answerIndex;
    const beforePrevious = arranged[arranged.length - 2]?.answerIndex;
    const avoid = previous === beforePrevious ? previous : -1;
    const candidates = Array.from({ length: choices.length }, (_, index) => index)
      .filter((candidate) => candidate !== avoid)
      .sort((a, b) => counts[a] - counts[b] || Math.random() - 0.5);
    const target = candidates[0] ?? Number(question.answerIndex);
    const updated = withAnswerAt(question, target);
    if (Number.isInteger(updated.answerIndex) && updated.answerIndex >= 0 && updated.answerIndex < choices.length) {
      counts[updated.answerIndex] += 1;
    }
    arranged.push(updated);
  });
  return arranged;
}

function preparePracticeQueue(questions, size = PRACTICE_SET_SIZE) {
  return balanceAnswerPositions(questions.map(randomizeChoiceOrder)).slice(0, size);
}

function uniqueQuestionFillers(candidates, seen) {
  return candidates.filter((question) => {
    if (seen.has(question.id)) return false;
    seen.add(question.id);
    return true;
  });
}

function chooseShortAnswerQuestions() {
  const size = practiceSetSize();
  const primary = state.selectedTopic !== "all"
    ? shortAnswersForTopic(state.selectedTopic)
    : state.practiceMode === "chapter"
    ? shortAnswersForModule(state.selectedModule)
    : shortAnswersForTopic("all");
  const seen = new Set(primary.map((question) => question.id));
  let fillers = [];
  if (primary.length < size && state.selectedTopic !== "all") {
    const topic = getTopic(state.selectedTopic);
    const modulePool = topic?.moduleId ? shortAnswersForModule(topic.moduleId) : [];
    fillers = [...fillers, ...uniqueQuestionFillers(modulePool, seen)];
  }
  if (primary.length + fillers.length < size) {
    fillers = [...fillers, ...uniqueQuestionFillers(shortAnswersForTopic("all"), seen)];
  }
  return [...shuffle(primary), ...shuffle(fillers)].slice(0, size).map((question) => ({ ...question }));
}

function chooseQuestions() {
  if (state.questionType === "short") return chooseShortAnswerQuestions();

  const primary = state.selectedTopic !== "all"
    ? questionsForTopic(state.selectedTopic)
    : state.practiceMode === "chapter"
    ? questionsForModule(state.selectedModule)
    : questionsForTopic("all");
  const seen = new Set(primary.map((question) => question.id));
  let fillers = [];
  if (primary.length < PRACTICE_SET_SIZE && state.selectedTopic !== "all") {
    const topic = getTopic(state.selectedTopic);
    const modulePool = topic?.moduleId ? questionsForModule(topic.moduleId) : [];
    fillers = [...fillers, ...uniqueQuestionFillers(modulePool, seen)];
  }
  if (primary.length + fillers.length < PRACTICE_SET_SIZE) {
    fillers = [...fillers, ...uniqueQuestionFillers(questionsForTopic("all"), seen)];
  }
  return preparePracticeQueue([...shuffle(primary), ...shuffle(fillers)]);
}

function takePrefetchedShortAnswer(scopeKey) {
  if (state.shortAnswerPrefetch && state.shortAnswerPrefetchKey === scopeKey) {
    const question = { ...state.shortAnswerPrefetch };
    state.shortAnswerPrefetch = null;
    state.shortAnswerPrefetchKey = "";
    return question;
  }
  return null;
}

async function prefetchNextShortAnswer(scopeKey = practiceRequestScopeKey()) {
  if (state.shortAnswerPrefetchLoading || state.questionSource !== "ai" || state.questionType !== "short") return;

  state.shortAnswerPrefetchLoading = true;
  try {
    const { response, data } = await postJson("/api/practice-questions", {
      practiceMode: state.practiceMode,
      moduleId: state.selectedModule,
      topicId: state.selectedTopic !== "all" ? state.selectedTopic : "",
      questionType: "short",
      count: SHORT_ANSWER_SET_SIZE
    }, 40000);

    const [question] = Array.isArray(data.questions) ? data.questions : [];
    if (response.ok && data.ok && question?.prompt && !data.fallback && practiceRequestScopeKey() === scopeKey) {
      state.shortAnswerPrefetch = question;
      state.shortAnswerPrefetchKey = scopeKey;
    }
  } catch {
    // Keep the current local-first flow; the next set can try again.
  }
  state.shortAnswerPrefetchLoading = false;
}

async function startPractice() {
  state.view = "practice";
  state.practiceLoading = true;
  state.replacingQuestion = false;
  state.practiceNotice = "";
  state.questionQueue = [];
  state.currentIndex = 0;
  state.answers = [];
  state.shortDrafts = {};
  state.sessionRecorded = false;
  state.assistant = null;
  const activeView = publicViewGroup("practice");
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.view === activeView);
  });
  render();

  let queue = [];
  const count = practiceSetSize();
  try {
    if (state.questionSource === "ai" && state.questionType === "short") {
      const scopeKey = practiceRequestScopeKey();
      const prefetched = takePrefetchedShortAnswer(scopeKey);
      queue = prefetched ? [prefetched] : chooseQuestions();
      state.practiceNotice = prefetched
        ? "题目已准备好。"
        : "题目已准备好，下一题会继续提前准备。";
      window.setTimeout(() => prefetchNextShortAnswer(scopeKey), 0);
    } else if (state.questionSource === "ai") {
      const { response, data } = await postJson("/api/practice-questions", {
        practiceMode: state.practiceMode,
        moduleId: state.selectedModule,
        topicId: state.selectedTopic !== "all" ? state.selectedTopic : "",
        questionType: state.questionType,
        count
      });
      if (!response.ok || !data.ok) throw new Error(data.message || "题目暂时没有准备好。");
      queue = Array.isArray(data.questions)
        ? state.questionType === "short"
          ? data.questions.slice(0, count)
          : preparePracticeQueue(data.questions, count)
        : [];
      if (data.fallback) {
        state.practiceNotice = data.aiStatus === "not-configured"
          ? "智能出题还没连上，先用固定题库。"
          : "新题暂时生成失败，已切到固定题库。";
      } else if (data.partialFallback || Number(data.localCount) > 0) {
        state.practiceNotice = "题目已准备好。";
      }
    } else {
      queue = chooseQuestions();
    }
  } catch (error) {
    queue = chooseQuestions();
    state.practiceNotice = error.name === "AbortError"
      ? "生成时间有点久，先用固定题库。"
      : "新题暂时生成失败，已切到固定题库。";
  }

  state.practiceLoading = false;
  if (!queue.length) {
    showToast("这个范围暂时没有题目。");
    render();
    return;
  }

  state.questionQueue = queue;
  render();
}

async function replaceCurrentQuestion() {
  const currentQuestion = state.questionQueue[state.currentIndex];
  const currentAnswer = state.answers[state.currentIndex];
  if (!currentQuestion || currentAnswer || state.replacingQuestion) return;

  state.replacingQuestion = true;
  state.practiceNotice = "";
  render();

  try {
    const { response, data } = await postJson("/api/generate", {
      topicId: currentQuestion.topicId,
      questionType: currentQuestion.type,
      previousPrompt: currentQuestion.prompt,
      previousCode: currentQuestion.code || "",
      seed: `${Date.now()}-${Math.random()}`
    });
    if (!response.ok || !data.ok || !data.question?.prompt) {
      throw new Error("暂时换不了题。");
    }

    const [nextQuestion] = preparePracticeQueue([{ ...data.question, id: `replacement-${Date.now()}` }], 1);
    state.questionQueue[state.currentIndex] = nextQuestion;
    state.answers[state.currentIndex] = undefined;
    state.practiceNotice = data.fallback
      ? "新题暂时生成失败，已换成同知识点固定题。"
      : "已换好。";
  } catch (error) {
    state.practiceNotice = error.message || "暂时换不了题，稍后再试。";
  }

  state.replacingQuestion = false;
  render();
}

function answerCurrent(answerIndex) {
  const question = state.questionQueue[state.currentIndex];
  if (!question || state.answers[state.currentIndex]) return;

  state.answers[state.currentIndex] = {
    questionId: question.id,
    topicId: question.topicId,
    selected: answerIndex,
    correct: Number(answerIndex) === Number(question.answerIndex),
    question
  };
  state.assistant = null;
  render();
}

async function submitShortAnswer() {
  const question = state.questionQueue[state.currentIndex];
  if (!isShortAnswerQuestion(question) || state.answers[state.currentIndex]?.loading) return;

  const text = (state.shortDrafts[question.id] || "").trim();
  if (text.length < 20) {
    showToast("再多写一点，反馈会更准确。");
    focusSoon("short-answer-input");
    return;
  }

  state.answers[state.currentIndex] = {
    questionId: question.id,
    topicId: question.topicId,
    text,
    correct: false,
    loading: true,
    question
  };
  render();

  try {
    const response = await fetch("/api/short-answer-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, answer: text })
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.message || "暂时没有反馈。");
    state.answers[state.currentIndex] = {
      questionId: question.id,
      topicId: question.topicId,
      text,
      correct: Boolean(data.correct),
      score: Number(data.score) || 0,
      feedback: data,
      question
    };
  } catch (error) {
    state.answers[state.currentIndex] = {
      questionId: question.id,
      topicId: question.topicId,
      text,
      correct: false,
      score: 0,
      feedback: {
        feedback: error.message || "暂时没有反馈，请先按“方法、代码、输出、场景”四步复盘。",
        missing: question.rubric || []
      },
      question
    };
  }
  render();
}

function moveQuestion(direction) {
  const next = state.currentIndex + direction;
  if (next >= 0 && next < state.questionQueue.length) {
    state.currentIndex = next;
    state.assistant = null;
    render();
  }
}

function recordSession() {
  if (state.sessionRecorded) return;

  const now = new Date().toISOString();
  let correct = 0;

  state.answers.forEach((answer, index) => {
    const question = answer.question || state.questionQueue[index];
    const topicStatsForAnswer = state.progress.topics[answer.topicId] || { attempted: 0, correct: 0 };
    topicStatsForAnswer.attempted += 1;
    if (answer.correct) {
      topicStatsForAnswer.correct += 1;
      correct += 1;
    } else {
      const mistakeId = `mistake-${Date.now()}-${index}`;
      answer.mistakeId = mistakeId;
      const isShort = isShortAnswerQuestion(question);
      state.progress.mistakes.unshift({
        id: mistakeId,
        questionId: answer.questionId,
        selected: isShort ? null : answer.selected,
        userAnswer: isShort ? answer.text : "",
        feedback: isShort ? answer.feedback : null,
        topicId: answer.topicId,
        question: question ? {
          id: question.id,
          topicId: question.topicId,
          type: question.type,
          prompt: question.prompt,
          code: question.code || "",
          choices: question.choices,
          answerIndex: question.answerIndex,
          explanation: question.explanation,
          rubric: question.rubric
        } : null,
        at: now
      });
    }
    state.progress.topics[answer.topicId] = topicStatsForAnswer;
  });

  state.progress.mistakes = state.progress.mistakes.slice(0, 30);
  state.progress.sessions.unshift({
    at: now,
    total: state.answers.length,
    correct
  });
  state.progress.sessions = state.progress.sessions.slice(0, 12);
  state.sessionRecorded = true;
  saveProgress();
}

function finishPractice() {
  if (state.answers.some((answer) => answer?.loading)) {
    showToast("反馈还在整理，稍等一下。");
    return;
  }
  if (state.answers.filter(Boolean).length < state.questionQueue.length) {
    showToast("还有题没有完成。");
    return;
  }
  recordSession();
  render();
  window.setTimeout(ensureMistakeAnalyses, 0);
}

function resetSession() {
  state.questionQueue = [];
  state.currentIndex = 0;
  state.answers = [];
  state.shortDrafts = {};
  state.sessionRecorded = false;
  state.assistant = null;
  state.replacingQuestion = false;
  render();
}

function resetProgress() {
  if (!window.confirm("清空这台设备上的练习记录？")) return;
  state.progress = { topics: {}, mistakes: [], sessions: [] };
  state.mistakeAnalyses = {};
  saveProgress();
  showToast("练习记录已清空。");
  render();
}

async function requestExplanation() {
  const question = state.questionQueue[state.currentIndex];
  if (!question) return;

  state.assistant = { loading: true, title: "正在整理" };
  render();

  try {
    const response = await fetch("/api/explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topicId: question.topicId,
        question: `${question.prompt}\n我的选项：${question.choices[state.answers[state.currentIndex]?.selected] || "还没选择"}`
      })
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.message || "暂时没有解释。");
    state.assistant = {
      title: "复习提示",
      body: data.answer
    };
  } catch (error) {
    state.assistant = {
      title: "提示",
      body: "暂时没有提示，可以先看题目解析。"
    };
  }
  render();
}

async function requestVariant() {
  const topicId = state.questionQueue[state.currentIndex]?.topicId || state.selectedTopic;
  if (!topicId || topicId === "all") {
    showToast("先选择一个知识点。");
    return;
  }

  state.assistant = { loading: true, title: "正在换题" };
  render();

  try {
    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topicId })
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.message || "暂时没有内容。");

    if (data.question?.prompt && Array.isArray(data.question.choices)) {
      state.assistant = {
        title: "相近练习",
        question: data.question
      };
    } else {
      state.assistant = {
        title: "复习提示",
        body: data.answer || "已完成。"
      };
    }
  } catch (error) {
    state.assistant = {
      title: "提示",
      body: error.message || "暂时换不了题，稍后再试。"
    };
  }
  render();
}

function render() {
  if (!state.course) return;

  const renderers = {
    overview: renderOverview,
    practice: renderPractice,
    search: renderSearch,
    messages: renderMessages,
    mistakes: renderMistakeBook,
    bank: renderBank,
    review: renderReview,
    knowledge: renderKnowledge
  };
  app.innerHTML = renderers[state.view]();
}

function publicViewGroup(view = state.view) {
  return ["bank", "review", "mistakes", "knowledge"].includes(view) ? "practice" : view;
}

function renderQuickNav(active = publicViewGroup()) {
  const items = [
    ["overview", "首页"],
    ["practice", "练习"],
    ["search", "搜索"],
    ["messages", "留言"]
  ];

  return `
    <div class="page-toolbar">
      <nav class="quick-nav" aria-label="快速切换页面">
        ${items.map(([view, label]) => `
          <button class="quick-nav-button ${active === view ? "is-active" : ""}" type="button" data-view="${view}">
            ${label}
          </button>
        `).join("")}
      </nav>
    </div>
  `;
}

function renderPracticeSubnav(active = "practice") {
  const items = [
    ["practice", "练习"],
    ["bank", "题库"],
    ["mistakes", "错题本"],
    ["review", "复盘"]
  ];

  return `
    <nav class="practice-subnav" aria-label="练习内部功能">
      ${items.map(([view, label]) => `
        <button class="practice-subnav-button ${active === view ? "is-active" : ""}" type="button" data-go="${view}">
          ${label}
        </button>
      `).join("")}
    </nav>
  `;
}

function renderOverview() {
  const stats = overallStats();

  return `
    <section class="landing-shell" aria-labelledby="landing-title">
      <div class="code-barrage" aria-hidden="true">
        ${renderCodeBarrage()}
      </div>

      <div class="landing-content">
        <div class="landing-copy">
          <p class="eyebrow">复习入口</p>
          <h1 id="landing-title" class="landing-title">Social Media Analytics</h1>
          <p class="lead">打开就能练题、查重点、写留言。</p>
        </div>

        <aside class="login-panel" aria-label="复习入口">
          <div class="post-header">
            <span class="avatar large" aria-hidden="true">S</span>
            <div>
              <h2>欢迎回来</h2>
              <p class="post-meta">今天从哪里开始？</p>
            </div>
          </div>
          <div class="login-options">
            <button class="login-option primary" type="button" data-go="practice">
              <span>练习</span>
              <small>选择题、短答和错题复盘</small>
            </button>
            <button class="login-option" type="button" data-go="search">
              <span>搜索</span>
              <small>查术语、代码和章节重点</small>
            </button>
            <button class="login-option" type="button" data-go="messages">
              <span>留言</span>
              <small>写一张复习便签</small>
            </button>
          </div>
          <div class="landing-stats">
            ${statRow("已练习", `${stats.attempted} 题`)}
            ${statRow("正确率", stats.attempted ? percent(stats.accuracy) : "待开始")}
          </div>
        </aside>
      </div>
    </section>
  `;
}

function renderCodeBarrage() {
  const lanes = [
    LANDING_CODE_SNIPPETS.slice(0, 6),
    LANDING_CODE_SNIPPETS.slice(3, 9),
    LANDING_CODE_SNIPPETS.slice(6, 12),
    [...LANDING_CODE_SNIPPETS.slice(9), ...LANDING_CODE_SNIPPETS.slice(0, 3)]
  ];

  return lanes.map((lane) => {
    const repeated = [...lane, ...lane];
    return `
      <div class="code-lane">
        <div class="code-track">
          ${repeated.map((snippet) => `<span class="code-pill">${escapeHtml(snippet)}</span>`).join("")}
        </div>
      </div>
    `;
  }).join("");
}

function statRow(label, value) {
  return `
    <div class="stat-row">
      <span class="stat-label">${escapeHtml(label)}</span>
      <strong class="stat-value">${escapeHtml(value)}</strong>
    </div>
  `;
}

function renderSearch() {
  return `
    ${renderQuickNav("search")}
    <section class="course-search-page" aria-labelledby="course-search-title">
      <h1 id="course-search-title" class="search-logo">Social Media Analytics</h1>
      <p class="search-instruction">只回答本课程相关问题。可以搜索术语、代码或章节重点。</p>
      <form class="search-form" data-form="course-search">
        <label class="sr-only" for="site-search">搜索课程问题</label>
        <input id="site-search" type="search" value="${escapeHtml(state.search)}" data-input="search" autocomplete="off" placeholder="搜索术语、代码或复习问题">
        <button class="button primary" type="submit">搜索</button>
      </form>
      <p class="search-note">历史只保存在这台设备上。</p>
      ${renderSearchResponse()}
      ${renderSearchHistory()}
    </section>
  `;
}

function renderSearchResponse() {
  const query = state.search.trim();
  if (!query) return "";
  if (query.length < 2) {
    return `<div class="search-response muted">再输入一点关键词。</div>`;
  }
  if (state.searchLoading) {
    return `<div class="search-response muted">正在整理回答，稍等一下。</div>`;
  }
  if (!state.searchResult) return "";
  if (state.searchResult.query !== query) return "";
  if (!state.searchResult.ok) {
    return `<div class="search-response muted">${escapeHtml(state.searchResult.message || "只回答本课程相关问题。")}</div>`;
  }

  const matches = state.searchResult.matches || {};
  const sources = [
    ...(matches.topics || []).map((topic) => `知识点：${topic.title}`),
    ...(matches.questions || []).map((question) => `题目：${question.prompt}`)
  ].slice(0, 4);
  const answer = normalizeSearchAnswerForDisplay(state.searchResult);

  return `
    <div class="search-response">
      ${renderSearchAnswer(answer)}
      ${sources.length ? `
        <div class="search-sources">
          ${sources.map((source) => `<span>${escapeHtml(source)}</span>`).join("")}
        </div>
      ` : ""}
    </div>
  `;
}

function cleanSearchText(value) {
  return polishStudyCopy(cleanMarkdownText(value)).trim();
}

function normalizeSearchAnswerForDisplay(result) {
  const structured = result.structuredAnswer;
  if (structured && typeof structured === "object") {
    return {
      summary: cleanSearchText(structured.summary || result.answer || "这次没有回答。"),
      points: Array.isArray(structured.points) ? structured.points : [],
      codeNotes: Array.isArray(structured.codeNotes) ? structured.codeNotes : [],
      reviewTips: Array.isArray(structured.reviewTips) ? structured.reviewTips : []
    };
  }

  const raw = cleanSearchText(result.answer || "这次没有回答。");
  const lines = raw
    .split(/\n+|(?=\s*\d+\.\s+)/)
    .map((line) => cleanSearchText(line.replace(/^\d+\.\s*/, "")))
    .filter(Boolean);
  return {
    summary: lines.shift() || raw,
    points: lines.slice(0, 5).map((line) => ({ title: "", body: line })),
    codeNotes: [],
    reviewTips: []
  };
}

function renderSearchAnswer(answer) {
  const points = (answer.points || [])
    .map((item) => ({
      title: cleanSearchText(item.title),
      body: /题型|题目/.test(cleanSearchText(item.title))
        ? cleanMarkdownText(item.body || item.text || item.note)
        : cleanSearchText(item.body || item.text || item.note)
    }))
    .filter((item) => item.body)
    .slice(0, 5);
  const codeNotes = (answer.codeNotes || [])
    .map((item) => ({
      code: String(item.code || "").trim(),
      note: cleanSearchText(item.note || item.body || item.text)
    }))
    .filter((item) => item.code || item.note)
    .slice(0, 3);
  const reviewTips = (answer.reviewTips || []).map(cleanSearchText).filter(Boolean).slice(0, 4);

  return `
    <div class="search-answer">
      <p class="search-summary">${escapeHtml(answer.summary || "这次没有回答。")}</p>
      ${points.length ? `
        <div class="search-point-list">
          ${points.map((item) => `
            <article class="search-point">
              ${item.title ? `<h3>${escapeHtml(item.title)}</h3>` : ""}
              <p>${escapeHtml(item.body)}</p>
            </article>
          `).join("")}
        </div>
      ` : ""}
      ${codeNotes.length ? `
        <div class="search-code-list">
          ${codeNotes.map((item) => `
            <article class="search-code-note">
              ${item.code ? `<pre class="code-block compact"><code>${escapeHtml(item.code)}</code></pre>` : ""}
              ${item.note ? `<p>${escapeHtml(item.note)}</p>` : ""}
            </article>
          `).join("")}
        </div>
      ` : ""}
      ${reviewTips.length ? `
        <ul class="search-tip-list">
          ${reviewTips.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
        </ul>
      ` : ""}
    </div>
  `;
}

function renderSearchHistory() {
  if (!state.searchHistory.length) return "";
  return `
    <div class="search-history" aria-label="搜索历史">
      ${state.searchHistory.map((item) => `
        <button class="history-chip" type="button" data-action="history-search" data-search-term="${escapeHtml(item)}">${escapeHtml(item)}</button>
      `).join("")}
      <button class="history-chip subtle" type="button" data-action="clear-search-history">清空历史</button>
    </div>
  `;
}

async function fetchMessages({ silent = false } = {}) {
  if (!silent) {
    state.messagesLoading = true;
    state.messagesError = "";
    if (state.view === "messages") render();
  }

  try {
    const response = await fetch("/api/messages", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok || !data.ok || !Array.isArray(data.messages)) {
      throw new Error(data.message || "留言墙暂时没有同步成功。");
    }
    state.messages = data.messages;
    state.messagesError = "";
  } catch (error) {
    state.messagesError = error.message || "留言墙暂时没有同步成功。";
  }

  state.messagesLoading = false;
  if (state.view === "messages") render();
}

function renderMessages() {
  return `
    ${renderQuickNav("messages")}
    <section class="message-wall" aria-labelledby="message-wall-title">
      <div class="wall-head">
        <div>
          <h1 id="message-wall-title">留言墙</h1>
          <p>写一张便签，所有人都能看到同一面墙。</p>
        </div>
      </div>

      <div class="wall-layout">
        <div class="sticky-note-grid" aria-live="polite">
          ${renderMessageGrid()}
        </div>
        ${renderMessageComposer()}
      </div>
    </section>
  `;
}

function renderMessageGrid() {
  if (state.messagesLoading && !state.messages.length) {
    return `<div class="empty-wall-note">正在同步留言。</div>`;
  }
  if (state.messagesError && !state.messages.length) {
    return `<div class="empty-wall-note">${escapeHtml(state.messagesError)}</div>`;
  }
  return state.messages.length
    ? state.messages.map(renderMessageCard).join("")
    : `<div class="empty-wall-note">还没有便签，先写一张吧。</div>`;
}

function renderMessageComposer() {
  const color = MESSAGE_COLORS.includes(state.messageColorDraft) ? state.messageColorDraft : "yellow";
  return `
    <aside class="message-compose note-${escapeHtml(color)} is-open" aria-label="写留言">
        <div class="compose-head">
          <div>
            <span class="compose-kicker">新便签</span>
            <h2>写便签</h2>
            <p>选个颜色，写下提醒或祝福。</p>
          </div>
        </div>
        <form class="message-form" data-form="message">
          <div class="field">
            <label for="nickname-input">昵称（可选）</label>
            <input id="nickname-input" type="text" value="${escapeHtml(state.nicknameDraft)}" data-input="nickname" maxlength="20" placeholder="例如：考前的我">
          </div>
          <div class="field">
            <label for="message-input">内容</label>
            <textarea id="message-input" data-input="message" maxlength="220" rows="4" placeholder="例如：今晚把 centrality 和 sentiment 的代码解释过一遍。">${escapeHtml(state.messageDraft)}</textarea>
          </div>
          <div class="color-picker" aria-label="便利贴颜色">
            ${MESSAGE_COLORS.map((item) => `
              <button class="color-swatch note-${escapeHtml(item)} ${color === item ? "is-selected" : ""}" type="button" data-action="select-message-color" data-message-color="${escapeHtml(item)}">
                ${escapeHtml(messageColorLabel(item))}
              </button>
            `).join("")}
          </div>
          <button class="button primary" type="submit" ${state.messagePosting ? "disabled" : ""}>${state.messagePosting ? "发布中" : "发布"}</button>
          <p class="compose-footnote">发布后会同步到同一面留言墙。</p>
        </form>
    </aside>
  `;
}

function messageColorLabel(color) {
  const labels = {
    yellow: "黄",
    blue: "蓝",
    green: "绿",
    pink: "粉"
  };
  return labels[color] || "黄";
}

function renderMessageCard(message, index = 0) {
  const name = message.name || "同学";
  const initial = name.trim().slice(0, 1) || "M";
  const color = MESSAGE_COLORS.includes(message.color) ? message.color : "yellow";
  const tilt = message.pinned ? "tilt-0" : `tilt-${index % 6}`;
  const noteLabel = message.pinned ? `置顶留言，${name}` : `${name} 的留言`;
  return `
    <article class="message-card sticky-note note-${escapeHtml(color)} ${tilt} ${message.pinned ? "is-pinned" : ""}" tabindex="0" aria-label="${escapeHtml(noteLabel)}">
      <div class="pin" aria-hidden="true"></div>
      <div class="note-head">
        <span class="note-avatar" aria-hidden="true">${escapeHtml(initial)}</span>
        <div>
          <h3>${escapeHtml(name)}</h3>
          <p>${message.pinned ? "置顶留言" : escapeHtml(formatMessageTime(message.at))}</p>
        </div>
      </div>
      <p>${escapeHtml(message.body)}</p>
      ${message.pinned ? `<div class="pinned-badge">置顶</div>` : ""}
    </article>
  `;
}

function formatMessageTime(value) {
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(value));
  } catch {
    return "刚刚";
  }
}

async function addMessage() {
  const body = state.messageDraft.trim();
  if (!body) {
    showToast("先写一点内容。");
    return;
  }
  if (state.messagePosting) return;

  state.messagePosting = true;
  render();

  try {
    const response = await fetch("/api/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: state.nicknameDraft.trim(),
        body,
        color: MESSAGE_COLORS.includes(state.messageColorDraft) ? state.messageColorDraft : "yellow"
      })
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.message || "暂时没有发布成功。");

    state.messages = Array.isArray(data.messages) ? data.messages : [data.message, ...state.messages].filter(Boolean);
    state.messageDraft = "";
    state.messagesError = "";
    showToast("已贴到留言墙。");
  } catch (error) {
    showToast(error.message || "暂时没有发布成功。");
  }

  state.messagePosting = false;
  render();
}

function rememberSearch(query) {
  const clean = query.trim();
  if (clean.length < 2) return;
  state.searchHistory = [clean, ...state.searchHistory.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 12);
  saveSearchHistory();
}

function startCourseSearch(query = state.search) {
  const clean = query.trim();
  state.search = query;
  state.searchResult = null;
  if (clean.length < 2) {
    state.searchLoading = false;
    render();
    return;
  }

  state.searchLoading = true;
  render();
  requestCourseSearch(clean);
}

async function requestCourseSearch(query = state.search.trim()) {
  const currentQuery = query.trim();
  if (currentQuery.length < 2) {
    state.searchLoading = false;
    state.searchResult = null;
    render();
    return;
  }

  try {
    const response = await fetch("/api/course-search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: currentQuery })
    });
    const data = await response.json();
    if (currentQuery !== state.search.trim()) return;
    state.searchLoading = false;
    state.searchResult = { ...data, query: currentQuery };
    if (data.ok) rememberSearch(currentQuery);
  } catch {
    if (currentQuery !== state.search.trim()) return;
    state.searchLoading = false;
    state.searchResult = {
      ok: false,
      query: currentQuery,
      message: "暂时没有回答，请稍后再试。"
    };
  }
  render();
}

function renderModuleCard(module) {
  const topics = (module.topicIds || []).map(getTopic).filter(Boolean);
  const initials = module.title.replace(/^Module\s*\d+:\s*/i, "").slice(0, 2);
  const questionCount = state.course.questions.filter((question) => topics.some((topic) => topic.id === question.topicId)).length;
  return `
    <article class="module-card post-card">
      <div class="post-header">
        <span class="avatar" aria-hidden="true">${escapeHtml(initials)}</span>
        <div>
          <h3>${escapeHtml(module.title)}</h3>
          <p class="post-meta">${topics.length} 个知识点 · ${questionCount} 道题</p>
        </div>
      </div>
      <p>${escapeHtml(module.summary)}</p>
      <div class="tag-list">
        ${topics.map((topic) => `<span class="tag">${escapeHtml(topic.title)}</span>`).join("")}
      </div>
      <div class="social-actions">
        <button class="social-action" type="button" data-go="knowledge">看知识点</button>
        <button class="social-action" type="button" data-go="bank">看相关题</button>
      </div>
    </article>
  `;
}

function renderTopicCard(topic, stats = topicStats(topic.id)) {
  const module = getModule(topic.moduleId);
  const label = stats.attempted ? `${stats.correct}/${stats.attempted} 正确` : "还没练过";
  const width = stats.attempted ? stats.accuracy : 8;
  return `
    <article class="topic-card post-card">
      <div class="post-header">
        <span class="avatar" aria-hidden="true">${escapeHtml(topic.title.slice(0, 2))}</span>
        <div>
          <p class="eyebrow">${escapeHtml(module?.title || "知识点")}</p>
          <h3>${escapeHtml(topic.title)}</h3>
        </div>
      </div>
      <p>${escapeHtml(topic.summary)}</p>
      <div class="topic-meter" aria-label="${escapeHtml(topic.title)}练习表现">
        <span class="stat-label">${escapeHtml(label)}</span>
        <progress class="meter-track" value="${clampPercent(width)}" max="100">${percent(width)}</progress>
      </div>
      <div class="tag-list">
        ${(topic.terms || []).slice(0, 4).map((term) => `<span class="tag">${escapeHtml(term)}</span>`).join("")}
      </div>
      <div class="social-actions">
        <button class="social-action primary" type="button" data-action="practice-topic" data-topic-id="${escapeHtml(topic.id)}">练这个点</button>
        <button class="social-action" type="button" data-action="show-topic-bank" data-topic-id="${escapeHtml(topic.id)}">看相关题</button>
      </div>
    </article>
  `;
}

function questionTypeLabel(type) {
  const labels = {
    concept: "概念题",
    code: "代码解释",
    scenario: "情景题",
    metric: "指标题",
    short: "短答训练"
  };
  return labels[type] || "练习题";
}

function renderQuestionPrompt(question) {
  return `
    <div class="question-copy">
      <h2 class="question-title">${escapeHtml(question.prompt)}</h2>
      ${question.code ? `<pre class="code-block"><code>${escapeHtml(question.code)}</code></pre>` : ""}
    </div>
  `;
}

function renderPractice() {
  if (state.practiceLoading) return renderPracticeLoading();
  if (!state.questionQueue.length) return renderPracticeSetup();

  if (state.sessionRecorded) return renderResults();

  const question = state.questionQueue[state.currentIndex];
  const answer = state.answers[state.currentIndex];
  const topic = getTopic(question.topicId);
  const isShort = isShortAnswerQuestion(question);
  const completed = state.answers.filter((item) => item && !item.loading).length;
  const progress = ((state.currentIndex + 1) / state.questionQueue.length) * 100;
  const canFinish = completed === state.questionQueue.length && !state.answers.some((item) => item?.loading);
  const controlsDisabled = state.replacingQuestion || answer?.loading;

  return `
    ${renderQuickNav("practice")}
    <section class="practice-workbench">
      <div class="practice-main question-stage">
        <div class="question-top">
          <div class="post-header">
            <span class="avatar large" aria-hidden="true">Q</span>
            <div>
              <p class="eyebrow">${escapeHtml(practiceScopeLabel())}</p>
              <p class="post-meta">${state.questionSource === "ai" ? "智能出题" : "固定题库"} · ${isShort ? "短答训练" : "选择题"}</p>
            </div>
          </div>
          ${state.practiceNotice ? `<p class="notice compact">${escapeHtml(state.practiceNotice)}</p>` : ""}
          <div class="question-meta">
            <span>${escapeHtml(topic?.title || "知识点")}</span>
            <span>${escapeHtml(questionTypeLabel(question.type))}</span>
            <span>第 ${state.currentIndex + 1} / ${state.questionQueue.length} 题</span>
          </div>
          <progress class="progress-line" value="${clampPercent(progress)}" max="100" aria-label="本轮进度">${percent(progress)}</progress>
        </div>

        ${state.replacingQuestion ? `
          <div class="loading-state">
            正在换题，稍等一下。
          </div>
        ` : `
          ${renderQuestionPrompt(question)}
          ${isShort ? renderShortAnswerPractice(question, answer) : `
            <div class="choice-list" role="list">
              ${question.choices.map((choice, index) => renderChoice(question, answer, choice, index)).join("")}
            </div>
            ${answer ? renderFeedback(question, answer) : ""}
          `}
        `}
        <div class="action-row">
          <button class="button" type="button" data-action="prev-question" ${state.currentIndex === 0 || controlsDisabled ? "disabled" : ""}>上一题</button>
          <button class="button" type="button" data-action="next-question" ${state.currentIndex === state.questionQueue.length - 1 || controlsDisabled ? "disabled" : ""}>下一题</button>
          <button class="button" type="button" data-action="replace-current-question" ${answer || controlsDisabled ? "disabled" : ""}>换一道同类题</button>
          <button class="button primary" type="button" data-action="finish-practice" ${canFinish && !controlsDisabled ? "" : "disabled"}>交卷并复盘</button>
          <button class="button" type="button" data-action="reset-session" ${controlsDisabled ? "disabled" : ""}>重新开一组</button>
        </div>
      </div>
      ${renderPracticeSidebar()}
    </section>
  `;
}

function renderChoice(question, answer, choice, index) {
  let className = "choice";
  if (answer) {
    if (index === question.answerIndex) className += " is-correct";
    if (index === answer.selected && index !== question.answerIndex) className += " is-wrong";
  }

  return `
    <button class="${className}" type="button" data-action="answer" data-answer="${index}" ${answer ? "disabled" : ""}>
      <span class="choice-index">${String.fromCharCode(65 + index)}</span>
      <span>${escapeHtml(choice)}</span>
    </button>
  `;
}

function renderShortAnswerPractice(question, answer) {
  const value = answer?.text ?? state.shortDrafts[question.id] ?? "";
  const disabled = answer?.loading || answer?.feedback;
  return `
    <form class="short-answer-form" data-form="short-answer">
      <div class="field short-answer-box">
        <label for="short-answer-input">你的回答</label>
        <textarea id="short-answer-input" data-input="short-answer" rows="7" maxlength="1800" ${disabled ? "disabled" : ""} placeholder="用英文回答。建议按 method / code operation / output / scenario 的顺序写。">${escapeHtml(value)}</textarea>
      </div>
      <div class="short-answer-hint">
        <span>建议 4-7 句话：先说代码作用，再说输出和应用场景。</span>
        <span>${escapeHtml(String(value).trim().length)} / 1800</span>
      </div>
      ${answer?.loading ? `
        <div class="loading-state compact">正在整理反馈，稍等一下。</div>
      ` : answer?.feedback ? renderShortAnswerFeedback(answer.feedback) : `
        <button class="button primary" type="submit">提交并看反馈</button>
      `}
    </form>
  `;
}

function renderShortAnswerFeedback(feedback = {}) {
  const covered = Array.isArray(feedback.covered) ? feedback.covered : [];
  const missing = Array.isArray(feedback.missing) ? feedback.missing : [];
  const score = Number.isFinite(Number(feedback.score)) ? Math.round(Number(feedback.score)) : null;
  return `
    <div class="short-feedback">
      <div class="feedback-score">
        <span>本次解析</span>
        ${score === null ? "" : `<strong>${score}</strong>`}
      </div>
      ${renderStudyText(feedback.feedback, "已提交。按方法、代码、输出和场景四步复盘。")}
      <div class="feedback-grid">
        <div>
          <h3>已覆盖</h3>
          ${covered.length ? `<ul>${covered.map((item) => `<li>${renderInlineStudyText(item)}</li>`).join("")}</ul>` : `<p>还没有明显覆盖的要点。</p>`}
        </div>
        <div>
          <h3>可补充</h3>
          ${missing.length ? `<ul>${missing.map((item) => `<li>${renderInlineStudyText(item)}</li>`).join("")}</ul>` : `<p>主要要点已经比较完整。</p>`}
        </div>
      </div>
    </div>
  `;
}

function renderFeedback(question, answer) {
  return `
    <div class="feedback">
      <strong>${answer.correct ? "答对了。" : "这题已加入复盘。"}</strong>
      ${renderStudyText(question.explanation, "答题结束后会为错题整理解析。")}
    </div>
  `;
}

function renderAssistantPanel() {
  if (!state.assistant) {
    return `
      <div class="assistant-panel">
        <div class="post-header">
          <span class="avatar" aria-hidden="true">助</span>
          <div>
            <h3>需要时再看提示</h3>
            <p class="post-meta">可查看解释或相近题</p>
          </div>
        </div>
        <p>需要时再打开，避免一上来打断做题节奏。</p>
      </div>
    `;
  }

  if (state.assistant.loading) {
    return `
      <div class="assistant-panel">
        <h3>${escapeHtml(state.assistant.title)}</h3>
        <p>稍等一下。</p>
      </div>
    `;
  }

  if (state.assistant.question) {
    const question = state.assistant.question;
    return `
      <div class="assistant-panel">
        <h3>${escapeHtml(state.assistant.title)}</h3>
        <p>${escapeHtml(question.prompt)}</p>
        <div class="choice-list">
          ${question.choices.map((choice, index) => `
            <div class="choice ${index === question.answerIndex ? "is-correct" : ""}">
              <span class="choice-index">${String.fromCharCode(65 + index)}</span>
              <span>${escapeHtml(choice)}</span>
            </div>
          `).join("")}
        </div>
        ${renderStudyText(question.explanation, "这道题暂无解析。")}
      </div>
    `;
  }

  return `
    <div class="assistant-panel">
      <h3>${escapeHtml(state.assistant.title)}</h3>
      ${renderStudyText(state.assistant.body, "暂时没有提示。")}
    </div>
  `;
}

function renderPracticeSidebar() {
  const stats = livePracticeStats();
  return `
    <aside class="practice-sidebar" aria-label="练习状态">
      <div class="status-card">
        <p class="panel-title">错题本</p>
        <button class="mistake-entry" type="button" data-go="mistakes">
          <span>错题本</span>
          <strong>${stats.mistakes}</strong>
        </button>
      </div>
      <div class="status-card">
        <p class="panel-title">当前正确率</p>
        <strong class="big-stat">${stats.attempted ? percent(stats.accuracy) : "待开始"}</strong>
        <p>${stats.attempted ? `${stats.correct}/${stats.attempted} 正确` : "开始作答后更新"}</p>
      </div>
    </aside>
  `;
}

function renderPracticeLoading() {
  return `
    ${renderQuickNav("practice")}
    <section class="practice-workbench">
      <div class="practice-main question-stage">
        ${renderPracticeSubnav("practice")}
        <div class="question-top">
          <div class="post-header">
            <span class="avatar large" aria-hidden="true">Q</span>
            <div>
              <p class="eyebrow">${escapeHtml(practiceScopeLabel())}</p>
              <h2>正在准备题目</h2>
              <p class="post-meta">${state.questionSource === "ai"
                ? "正在生成题目"
                : state.questionType === "short" ? "正在抽取 1 道短答题" : "正在抽取 5 道选择题"}</p>
            </div>
          </div>
        </div>
        <div class="loading-state">
          ${state.questionSource === "ai"
            ? "正在生成题目，稍等一下。"
            : "正在抽题，稍等一下。"}
        </div>
      </div>
      ${renderPracticeSidebar()}
    </section>
  `;
}

function renderPracticeSetup() {
  return `
    ${renderQuickNav("practice")}
    <section class="practice-workbench setup-workbench">
      <div class="practice-main tool-panel practice-setup-panel">
        ${renderPracticeSubnav("practice")}
        <div class="section-head">
          <div>
            <h2>设置练习</h2>
            <p>选择题每套 5 道，短答训练每套 1 道。先选范围，再开始。</p>
          </div>
        </div>

        <div class="practice-config">
          <div>
            <h3>练习模式</h3>
            <div class="mode-picker two">
              ${renderPracticeMode("random", "随机出题", "从全课程抽一组。")}
              ${renderPracticeMode("chapter", "按章节出题", "选定模块集中练。")}
            </div>
          </div>

          <div class="control-grid two">
            <div class="field">
              <label for="module-select">章节</label>
              <select id="module-select" data-change="module" ${state.practiceMode === "chapter" ? "" : "disabled"}>
                <option value="all" ${state.selectedModule === "all" ? "selected" : ""}>全部章节</option>
                ${state.course.modules.map((module) => `
                  <option value="${escapeHtml(module.id)}" ${state.selectedModule === module.id ? "selected" : ""}>${escapeHtml(module.title)}</option>
                `).join("")}
              </select>
            </div>
            <div class="field">
              <label for="type-select">题型</label>
              <select id="type-select" data-change="type">
                <option value="all" ${state.questionType === "all" ? "selected" : ""}>全部题型</option>
                <option value="code" ${state.questionType === "code" ? "selected" : ""}>代码解释</option>
                <option value="scenario" ${state.questionType === "scenario" ? "selected" : ""}>情景题</option>
                <option value="concept" ${state.questionType === "concept" ? "selected" : ""}>概念题</option>
                <option value="metric" ${state.questionType === "metric" ? "selected" : ""}>指标题</option>
                <option value="short" ${state.questionType === "short" ? "selected" : ""}>短答训练</option>
              </select>
            </div>
          </div>

          <div>
            <h3>出题模式</h3>
            <div class="mode-picker two">
              ${renderQuestionSource("local", "固定题库", "稳定、即时。")}
              ${renderQuestionSource("ai", "智能出题", "按同风格生成新题。")}
            </div>
          </div>
        </div>

        <div class="action-row">
          <button class="button primary" type="button" data-action="start-practice">开始做题</button>
          <button class="button" type="button" data-go="bank">浏览题库</button>
        </div>
      </div>
      ${renderPracticeSidebar()}
    </section>
  `;
}

function renderPracticeMode(mode, title, copy) {
  return `
    <button class="mode-option ${state.practiceMode === mode ? "is-selected" : ""}" type="button" data-action="select-practice-mode" data-practice-mode="${mode}">
      <strong>${escapeHtml(title)}</strong>
      <span>${escapeHtml(copy)}</span>
    </button>
  `;
}

function renderQuestionSource(source, title, copy) {
  return `
    <button class="mode-option ${state.questionSource === source ? "is-selected" : ""}" type="button" data-action="select-question-source" data-question-source="${source}">
      <strong>${escapeHtml(title)}</strong>
      <span>${escapeHtml(copy)}</span>
    </button>
  `;
}

function renderMode(mode, title, copy) {
  return `
    <button class="mode-option ${state.mode === mode ? "is-selected" : ""}" type="button" data-action="select-mode" data-mode="${mode}">
      <strong>${escapeHtml(title)}</strong>
      <span>${escapeHtml(copy)}</span>
    </button>
  `;
}

function renderResults() {
  const total = state.answers.length;
  const correct = state.answers.filter((answer) => answer.correct).length;
  const shortFeedbacks = state.answers
    .map((answer, index) => ({ answer, question: state.questionQueue[index] }))
    .filter(({ answer, question }) => answer?.feedback && isShortAnswerQuestion(question));
  const byTopic = {};
  state.answers.forEach((answer) => {
    byTopic[answer.topicId] ||= { total: 0, correct: 0 };
    byTopic[answer.topicId].total += 1;
    if (answer.correct) byTopic[answer.topicId].correct += 1;
  });

  const mistakes = state.answers
    .map((answer, index) => ({ answer, question: state.questionQueue[index] }))
    .filter(({ answer }) => !answer.correct);
  const mistakeCounts = mistakes.reduce((acc, { question }) => {
    const topicId = question.topicId || "unknown";
    acc[topicId] = (acc[topicId] || 0) + 1;
    return acc;
  }, {});
  const maxMistakeCount = Math.max(1, ...Object.values(mistakeCounts));

  return `
    ${renderQuickNav("practice")}
    <section class="result-panel">
      ${renderPracticeSubnav("practice")}
      <div class="score">
        <strong>${correct}/${total}</strong>
        <span>${correct === total ? "这一轮很稳。" : "下一轮先补薄弱点。"}</span>
      </div>

      <div class="grid results">
        ${Object.entries(byTopic).map(([topicId, result]) => {
          const topic = getTopic(topicId);
          const localAccuracy = (result.correct / result.total) * 100;
          return `
            <article class="suggestion-card">
              <h3>${escapeHtml(topic?.title || "知识点")}</h3>
              <p>本轮 ${result.correct}/${result.total} 正确</p>
              <progress class="meter-track" value="${clampPercent(localAccuracy)}" max="100">${percent(localAccuracy)}</progress>
              <p>${escapeHtml(topic?.reviewPrompt || "再练一道同知识点题。")}</p>
            </article>
          `;
        }).join("")}
      </div>

      <div class="visual-panel">
        <div class="post-header">
          <span class="avatar" aria-hidden="true">V</span>
          <div>
            <h2>薄弱点分布</h2>
            <p class="post-meta">${mistakes.length ? "按知识点统计" : "这一轮没有错题"}</p>
          </div>
        </div>
        ${mistakes.length ? `
          <div class="mistake-chart">
            ${Object.entries(mistakeCounts).map(([topicId, count]) => {
              const topic = getTopic(topicId);
              const width = (count / maxMistakeCount) * 100;
              return `
                <div class="chart-row">
                  <span>${escapeHtml(topic?.title || "未分类")}</span>
                  <progress class="chart-progress" value="${clampPercent(width)}" max="100">${percent(width)}</progress>
                  <strong>${count}</strong>
                </div>
              `;
            }).join("")}
          </div>
        ` : `<div class="empty-state">这一套全对。可以继续加一组。</div>`}
      </div>

      ${mistakes.length ? `
        <div>
          <h2>解析与反馈</h2>
          <p class="search-note">选择题自动整理解析；短答题显示本次反馈。</p>
          <div class="grid topics">
            ${mistakes.map(({ question, answer }) => {
              const analysis = state.mistakeAnalyses[answer.mistakeId || answer.questionId];
              return renderResultMistakeCard(question, answer, analysis);
            }).join("")}
          </div>
        </div>
      ` : ""}

      ${shortFeedbacks.length ? `
        <div>
          <h2>短答解析</h2>
          <p class="search-note">短答题没有唯一标准答案，这里只整理本次回答的覆盖点和可补充点。</p>
          <div class="grid topics">
            ${shortFeedbacks.map(({ question, answer }) => `
              <article class="mistake-card">
                <h3>${escapeHtml(getTopic(question.topicId)?.title || "知识点")}</h3>
                <p>${escapeHtml(question.prompt)}</p>
                ${question.code ? `<pre class="code-block compact"><code>${escapeHtml(question.code)}</code></pre>` : ""}
                <p>你的回答：${escapeHtml(answer.text || "")}</p>
                ${renderShortAnswerFeedback(answer.feedback)}
              </article>
            `).join("")}
          </div>
        </div>
      ` : ""}

      <div class="action-row">
        <button class="button primary" type="button" data-action="reset-session">再来一组</button>
        <button class="button" type="button" data-go="mistakes">打开错题本</button>
        <button class="button" type="button" data-go="review">查看复盘</button>
      </div>
    </section>
  `;
}

function renderResultMistakeCard(question, answer, analysis) {
  const isShort = isShortAnswerQuestion(question);
  return `
    <article class="mistake-card">
      <h3>${escapeHtml(getTopic(question.topicId)?.title || "知识点")}</h3>
      <p>${escapeHtml(question.prompt)}</p>
      ${question.code ? `<pre class="code-block compact"><code>${escapeHtml(question.code)}</code></pre>` : ""}
      ${isShort ? `
        <p>你的回答：${escapeHtml(answer.text || "")}</p>
        ${answer.feedback ? renderShortAnswerFeedback(answer.feedback) : ""}
      ` : `
        <p>你选了：${escapeHtml(question.choices[answer.selected])}</p>
        <p>正确答案：${escapeHtml(question.choices[question.answerIndex])}</p>
        <div class="auto-analysis">
          <h4>解析</h4>
          ${analysis?.loading ? `<p>正在整理解析。</p>` : renderStudyText(analysis?.body, "解析准备中。")}
        </div>
      `}
    </article>
  `;
}

function renderBank() {
  const query = state.search.trim().toLowerCase();
  const bankItems = state.questionType === "short"
    ? (state.course.shortAnswerQuestions || [])
    : state.course.questions;
  const questions = bankItems.filter((question) => {
    const topic = getTopic(question.topicId);
    const haystack = [
      question.prompt,
      question.code || "",
      question.explanation,
      questionTypeLabel(question.type),
      topic?.title || "",
      ...(question.choices || []),
      ...(question.rubric || [])
    ].join(" ").toLowerCase();
    const matchesTopic = state.selectedTopic === "all" || question.topicId === state.selectedTopic;
    const matchesType = state.questionType === "all" || question.type === state.questionType;
    const matchesSearch = !query || haystack.includes(query);
    return matchesTopic && matchesType && matchesSearch;
  });

  return `
    ${renderQuickNav("practice")}
    <section class="tool-panel">
      ${renderPracticeSubnav("bank")}
      <div class="section-head">
        <div>
          <h2>题库</h2>
          <p>整理后的改写题，可筛选后直接开练。</p>
        </div>
        <button class="button primary" type="button" data-action="start-practice">按筛选开练</button>
      </div>

      <div class="control-grid">
        <div class="field">
          <label for="bank-topic-select">知识点</label>
          <select id="bank-topic-select" data-change="topic">
            <option value="all" ${state.selectedTopic === "all" ? "selected" : ""}>全部知识点</option>
            ${state.course.topics.map((topic) => `
              <option value="${escapeHtml(topic.id)}" ${state.selectedTopic === topic.id ? "selected" : ""}>${escapeHtml(topic.title)}</option>
            `).join("")}
          </select>
        </div>
        <div class="field">
          <label for="bank-type-select">题型</label>
          <select id="bank-type-select" data-change="type">
            <option value="all" ${state.questionType === "all" ? "selected" : ""}>全部题型</option>
            <option value="code" ${state.questionType === "code" ? "selected" : ""}>代码解释</option>
            <option value="scenario" ${state.questionType === "scenario" ? "selected" : ""}>情景题</option>
            <option value="concept" ${state.questionType === "concept" ? "selected" : ""}>概念题</option>
            <option value="metric" ${state.questionType === "metric" ? "selected" : ""}>指标题</option>
            <option value="short" ${state.questionType === "short" ? "selected" : ""}>短答训练</option>
          </select>
        </div>
        <div class="field">
          <label for="bank-search">搜索</label>
          <input id="bank-search" type="search" value="${escapeHtml(state.search)}" data-input="search" placeholder="例如：Bass、LDA、cosine、centrality">
        </div>
      </div>
    </section>

    <section class="section-block">
      <div class="section-head">
        <div>
          <h2>${questions.length} 道题</h2>
          <p>答案默认折叠，适合先自测再核对。</p>
        </div>
      </div>
      <div class="question-bank">
        ${questions.map(renderQuestionCard).join("") || `<div class="empty-state">当前筛选下暂无题目。</div>`}
      </div>
    </section>
  `;
}

function renderQuestionCard(question) {
  const topic = getTopic(question.topicId);
  const isShort = isShortAnswerQuestion(question);
  return `
    <article class="question-card post-card">
      <div class="post-header">
        <span class="avatar" aria-hidden="true">Q</span>
        <div>
          <div class="question-card-head">
            <span class="tag">${escapeHtml(questionTypeLabel(question.type))}</span>
            <span class="tag">${escapeHtml(topic?.title || "知识点")}</span>
          </div>
          <p class="post-meta">自测卡 · 答案已折叠</p>
        </div>
      </div>
      <h3>${escapeHtml(question.prompt)}</h3>
      ${question.code ? `<pre class="code-block compact"><code>${escapeHtml(question.code)}</code></pre>` : ""}
      ${isShort ? `
        <details class="answer-detail">
          <summary>查看答题方向</summary>
          <ul class="rubric-list">
            ${(question.rubric || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
          </ul>
        </details>
      ` : `
        <ol class="answer-list">
          ${question.choices.map((choice) => `<li>${escapeHtml(choice)}</li>`).join("")}
        </ol>
        <details class="answer-detail">
          <summary>查看答案和解析</summary>
          <p><strong>答案：</strong>${String.fromCharCode(65 + Number(question.answerIndex))}</p>
          ${renderStudyText(question.explanation, "这道题暂无解析。")}
        </details>
      `}
      <div class="social-actions">
        <button class="social-action primary" type="button" data-action="practice-topic" data-topic-id="${escapeHtml(question.topicId)}">练这个知识点</button>
        <button class="social-action" type="button" data-action="practice-type" data-question-type="${escapeHtml(question.type)}">练这种题</button>
      </div>
    </article>
  `;
}

function renderMistakeBook() {
  const entries = mistakeEntries();
  const topicCounts = entries.reduce((acc, { mistake }) => {
    const topicId = mistake.topicId || "unknown";
    acc[topicId] = (acc[topicId] || 0) + 1;
    return acc;
  }, {});
  const maxCount = Math.max(1, ...Object.values(topicCounts));

  return `
    ${renderQuickNav("practice")}
    <section class="mistake-layout">
      ${renderPracticeSubnav("mistakes")}
      <div class="section-head">
        <div>
          <h2>错题本</h2>
          <p>打开后自动整理解析和短答反馈。</p>
        </div>
        <button class="button" type="button" data-go="practice">返回练习</button>
      </div>

      <div class="visual-panel">
        <div class="post-header">
          <span class="avatar" aria-hidden="true">V</span>
          <div>
            <h3>薄弱知识点分布</h3>
            <p class="post-meta">按本机错题统计</p>
          </div>
        </div>
        ${entries.length ? `
          <div class="mistake-chart">
            ${Object.entries(topicCounts).map(([topicId, count]) => {
              const topic = getTopic(topicId);
              const width = (count / maxCount) * 100;
              return `
                <div class="chart-row">
                  <span>${escapeHtml(topic?.title || "未分类")}</span>
                  <progress class="chart-progress" value="${clampPercent(width)}" max="100">${percent(width)}</progress>
                  <strong>${count}</strong>
                </div>
              `;
            }).join("")}
          </div>
        ` : `<div class="empty-state">还没有错题。</div>`}
      </div>

      <div class="mistake-list">
        ${entries.length ? entries.map(renderMistakeCard).join("") : ""}
      </div>
    </section>
  `;
}

function renderMistakeCard({ mistake, question }) {
  const topic = getTopic(mistake.topicId);
  const isShort = isShortAnswerQuestion(question);
  const selectedChoice = question.choices?.[mistake.selected] || "未记录";
  const correctChoice = question.choices?.[question.answerIndex] || "未记录";
  const analysis = state.mistakeAnalyses[mistake.id || mistake.questionId];

  return `
    <article class="mistake-detail-card post-card">
      <div class="post-header">
        <span class="avatar" aria-hidden="true">错</span>
        <div>
          <h3>${escapeHtml(topic?.title || "知识点")}</h3>
          <p class="post-meta">${escapeHtml(questionTypeLabel(question.type))} · ${escapeHtml(formatMessageTime(mistake.at))}</p>
        </div>
      </div>
      <p class="mistake-prompt">${escapeHtml(question.prompt)}</p>
      ${question.code ? `<pre class="code-block compact"><code>${escapeHtml(question.code)}</code></pre>` : ""}
      ${isShort ? `
        <div class="answer-compare">
          <p><strong>你的回答：</strong>${escapeHtml(mistake.userAnswer || "")}</p>
          ${mistake.feedback?.score ? `<p><strong>反馈分：</strong>${escapeHtml(mistake.feedback.score)}</p>` : ""}
        </div>
        ${mistake.feedback ? renderShortAnswerFeedback(mistake.feedback) : ""}
      ` : `
        <div class="answer-compare">
          <p><strong>你选：</strong>${escapeHtml(selectedChoice)}</p>
          <p><strong>正确：</strong>${escapeHtml(correctChoice)}</p>
        </div>
      `}
      <div class="auto-analysis">
        <h4>${isShort ? "复盘提示" : "解析"}</h4>
        ${analysis?.loading ? `<p>正在整理解析。</p>` : renderStudyText(analysis?.body, "解析准备中。")}
      </div>
    </article>
  `;
}

async function ensureMistakeAnalyses() {
  const pending = mistakeEntries()
    .slice(0, 12)
    .filter(({ mistake }) => {
      const id = mistake.id || mistake.questionId;
      return id && !state.mistakeAnalyses[id];
    });

  if (!pending.length) return;
  pending.forEach(({ mistake }) => {
    state.mistakeAnalyses[mistake.id || mistake.questionId] = { loading: true, body: "" };
  });
  if (state.view === "mistakes" || (state.view === "practice" && state.sessionRecorded)) render();

  await Promise.all(pending.map(async ({ mistake, question }) => {
    const id = mistake.id || mistake.questionId;
    try {
      const response = await fetch("/api/mistake-analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mistake, question })
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.message || "暂时没有解析。");
      state.mistakeAnalyses[id] = { loading: false, body: data.answer, fallback: data.fallback };
    } catch (error) {
      state.mistakeAnalyses[id] = {
        loading: false,
        body: error.message || "暂时没有解析，请先看正确选项。"
      };
    }
  }));

  if (state.view === "mistakes" || (state.view === "practice" && state.sessionRecorded)) render();
}

function renderReview() {
  const stats = overallStats();
  const mistakes = state.progress.mistakes
    .map((mistake) => ({
      mistake,
      question: getQuestionFromMistake(mistake)
    }))
    .filter(({ question }) => question)
    .slice(0, 6);

  return `
    ${renderQuickNav("practice")}
    <section class="section-block">
      ${renderPracticeSubnav("review")}
      <div class="section-head">
        <div>
          <h2>复盘</h2>
          <p>查看知识点表现和最近薄弱项。</p>
        </div>
        <button class="button danger" type="button" data-action="reset-progress">清空记录</button>
      </div>

      <div class="grid results">
        <article class="suggestion-card">
          <h3>累计练习</h3>
          <p>${stats.attempted} 题</p>
        </article>
        <article class="suggestion-card">
          <h3>累计正确率</h3>
          <p>${stats.attempted ? percent(stats.accuracy) : "待开始"}</p>
        </article>
        <article class="suggestion-card">
          <h3>最近轮次</h3>
          <p>${state.progress.sessions.length ? `${state.progress.sessions[0].correct}/${state.progress.sessions[0].total} 正确` : "还没有完成练习"}</p>
        </article>
      </div>
    </section>

    <section class="section-block">
      <div class="section-head">
        <div>
          <h2>知识点表现</h2>
          <p>优先补正确率低、练得少的主题。</p>
        </div>
      </div>
      <div class="grid topics">
        ${state.course.topics.map((topic) => renderTopicCard(topic)).join("")}
      </div>
    </section>

    <section class="section-block">
      <div class="section-head">
        <div>
          <h2>最近错题</h2>
          <p>保留最近需要复盘的题。</p>
        </div>
      </div>
      ${mistakes.length ? `
        <div class="grid topics">
          ${mistakes.map(({ mistake, question }) => `
            <article class="mistake-card">
              <h3>${escapeHtml(getTopic(mistake.topicId)?.title || "知识点")}</h3>
              <p>${escapeHtml(question.prompt)}</p>
              <div class="auto-analysis compact">
                <h4>复盘建议</h4>
                ${renderStudyText(question.explanation, "再练一道同类题。")}
              </div>
            </article>
          `).join("")}
        </div>
      ` : `<div class="empty-state">目前还没有错题记录。</div>`}
    </section>
  `;
}

function renderKnowledge() {
  const query = state.search.trim().toLowerCase();
  const topics = state.course.topics.filter((topic) => {
    if (!query) return true;
    const text = [topic.title, topic.summary, ...(topic.terms || []), ...(topic.checkpoints || [])]
      .join(" ")
      .toLowerCase();
    return text.includes(query);
  });

  return `
    ${renderQuickNav("practice")}
    <section class="tool-panel">
      ${renderPracticeSubnav("practice")}
      <div class="section-head">
        <div>
          <h2>知识点索引</h2>
          <p>整理后的知识点、关键词和复习动作。</p>
        </div>
      </div>
      <div class="field">
        <label for="knowledge-search">搜索主题、术语或复习动作</label>
        <input id="knowledge-search" type="search" value="${escapeHtml(state.search)}" data-input="search" placeholder="例如：边界、反例、错因">
      </div>
    </section>

    <section class="section-block">
      <div class="grid topics">
        ${topics.map((topic) => `
          <article class="topic-card post-card">
            <div class="post-header">
              <span class="avatar" aria-hidden="true">${escapeHtml(topic.title.slice(0, 2))}</span>
              <div>
                <p class="eyebrow">${escapeHtml(getModule(topic.moduleId)?.title || "模块")}</p>
                <h3>${escapeHtml(topic.title)}</h3>
              </div>
            </div>
            <p>${escapeHtml(topic.summary)}</p>
            <ul class="check-list">
              ${(topic.checkpoints || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
            </ul>
            <div class="tag-list">
              ${(topic.terms || []).map((term) => `<span class="tag">${escapeHtml(term)}</span>`).join("")}
            </div>
            <p>${escapeHtml(topic.reviewPrompt || "")}</p>
            <div class="social-actions">
              <button class="social-action primary" type="button" data-action="practice-topic" data-topic-id="${escapeHtml(topic.id)}">练这个点</button>
              <button class="social-action" type="button" data-action="show-topic-bank" data-topic-id="${escapeHtml(topic.id)}">看相关题</button>
            </div>
          </article>
        `).join("") || `<div class="empty-state">没有找到匹配的知识点。</div>`}
      </div>
    </section>
  `;
}

document.addEventListener("click", (event) => {
  const navButton = event.target.closest("[data-view]");
  if (navButton) {
    setView(navButton.dataset.view);
    return;
  }

  const goButton = event.target.closest("[data-go]");
  if (goButton) {
    setView(goButton.dataset.go);
    return;
  }

  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;

  const action = actionButton.dataset.action;
  if (action === "start-practice") {
    if (state.view !== "bank") state.selectedTopic = "all";
    startPractice();
  }
  if (action === "practice-topic") {
    state.selectedTopic = actionButton.dataset.topicId;
    state.questionType = "all";
    state.practiceMode = "random";
    startPractice();
  }
  if (action === "show-topic-bank") {
    state.selectedTopic = actionButton.dataset.topicId;
    state.questionType = "all";
    setView("bank");
  }
  if (action === "practice-type") {
    state.selectedTopic = "all";
    state.questionType = actionButton.dataset.questionType;
    state.mode = "mixed";
    startPractice();
  }
  if (action === "select-mode") {
    state.mode = actionButton.dataset.mode;
    render();
  }
  if (action === "select-practice-mode") {
    state.practiceMode = actionButton.dataset.practiceMode;
    if (state.practiceMode === "chapter" && state.selectedModule === "all") {
      state.selectedModule = state.course.modules[0]?.id || "all";
    }
    render();
  }
  if (action === "select-question-source") {
    state.questionSource = actionButton.dataset.questionSource;
    render();
  }
  if (action === "search-fill") {
    state.search = actionButton.dataset.searchTerm || "";
    setView("search");
    startCourseSearch(state.search);
  }
  if (action === "history-search") {
    state.search = actionButton.dataset.searchTerm || "";
    setView("search");
    startCourseSearch(state.search);
  }
  if (action === "clear-search-history") {
    state.searchHistory = [];
    saveSearchHistory();
    render();
  }
  if (action === "select-message-color") {
    state.messageColorDraft = actionButton.dataset.messageColor || "yellow";
    render();
    focusSoon("message-input");
  }
  if (action === "answer") answerCurrent(Number(actionButton.dataset.answer));
  if (action === "prev-question") moveQuestion(-1);
  if (action === "next-question") moveQuestion(1);
  if (action === "replace-current-question") replaceCurrentQuestion();
  if (action === "finish-practice") finishPractice();
  if (action === "reset-session") resetSession();
  if (action === "reset-progress") resetProgress();
  if (action === "request-explain") requestExplanation();
  if (action === "request-variant") requestVariant();
});

document.addEventListener("change", (event) => {
  if (event.target.matches("[data-change='topic']")) {
    state.selectedTopic = event.target.value;
    render();
  }
  if (event.target.matches("[data-change='type']")) {
    state.questionType = event.target.value;
    render();
  }
  if (event.target.matches("[data-change='module']")) {
    state.selectedModule = event.target.value;
    render();
  }
});

document.addEventListener("input", (event) => {
  if (event.target.matches("[data-input='search']")) {
    state.search = event.target.value;
    if (state.view === "search") {
      state.searchLoading = false;
      if (state.searchResult?.query !== state.search.trim()) {
        state.searchResult = null;
        document.querySelector(".search-response")?.remove();
      }
    } else {
      render();
      const input = byId("knowledge-search") || byId("bank-search");
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    }
  }
  if (event.target.matches("[data-input='nickname']")) {
    state.nicknameDraft = event.target.value;
  }
  if (event.target.matches("[data-input='message']")) {
    state.messageDraft = event.target.value;
  }
  if (event.target.matches("[data-input='short-answer']")) {
    const question = state.questionQueue[state.currentIndex];
    if (question) state.shortDrafts[question.id] = event.target.value;
  }
});

document.addEventListener("submit", (event) => {
  if (event.target.matches("[data-form='short-answer']")) {
    event.preventDefault();
    submitShortAnswer();
    return;
  }
  if (event.target.matches("[data-form='course-search']")) {
    event.preventDefault();
    state.search = byId("site-search")?.value || state.search;
    startCourseSearch(state.search);
    return;
  }
  if (!event.target.matches("[data-form='message']")) return;
  event.preventDefault();
  addMessage();
});

async function init() {
  try {
    const response = await fetch(DATA_URL, { cache: "no-store" });
    state.course = await response.json();
    state.selectedModule = state.course.modules?.[0]?.id || "all";
    render();
  } catch {
    app.innerHTML = `
      <section class="empty-state">
        <h1>复习数据没有加载成功</h1>
        <p>请检查数据文件。</p>
      </section>
    `;
  }
}

init();
