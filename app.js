/* ============================================================
   KS2 SATs Revision Tool — Application Logic
   ============================================================
   A browser-based quiz app for Year 6 children (age 10–11)
   preparing for Key Stage 2 SATs.

   Architecture:
     - QuestionBank: loads & filters questions from JSON files
     - AdaptiveEngine: adjusts difficulty based on performance
     - ProgressStore: persists XP, streaks, stats to LocalStorage
     - QuizSession: manages a single 10-question quiz
     - UIController: renders screens, handles user interaction
     - Confetti: lightweight celebration animation
     - SpeechReader: Web Speech API read-aloud support

   No frameworks, no build step, no external dependencies.
   ============================================================ */

'use strict';

/* ────────────────────────────────────────────
   CONSTANTS
   ──────────────────────────────────────────── */

const QUESTIONS_PER_QUIZ = 10;       // daily quiz length
const XP_PER_CORRECT = 10;           // XP earned per correct answer
const XP_PER_LEVEL = 100;            // XP needed to level up
const STREAK_GRACE_HOURS = 48;       // hours before streak resets (grace day)
const PARENT_PIN = '1234';           // default parent PIN
const SUBJECTS = ['maths', 'gps', 'reading', 'science'];

// Avatars: monkey-themed for Nate! First 4 free, rest unlock at XP milestones
const AVATARS = [
  { emoji: '🐵', name: 'Monkey', xpRequired: 0 },
  { emoji: '🐒', name: 'Cheeky Monkey', xpRequired: 0 },
  { emoji: '🦍', name: 'Gorilla', xpRequired: 0 },
  { emoji: '🎸', name: 'Guitar Hero', xpRequired: 0 },
  { emoji: '🛴', name: 'Scooter King', xpRequired: 200 },
  { emoji: '💥', name: 'Explosion', xpRequired: 500 },
  { emoji: '🙈', name: 'See-No-Evil', xpRequired: 1000 },
  { emoji: '🙉', name: 'Hear-No-Evil', xpRequired: 2000 },
];

// Badge definitions: Nate-themed names, earned by mastering topics
const BADGES = [
  { id: 'arithmetic', name: 'Number Ninja', icon: '🔢', topic: 'arithmetic', threshold: 0.8 },
  { id: 'times-tables', name: 'Times Table Shredder', icon: '🎸', topic: 'times-tables', threshold: 0.8 },
  { id: 'fractions', name: 'Fraction Monkey', icon: '🐵', topic: 'fractions', threshold: 0.8 },
  { id: 'reasoning', name: 'Big Brain Nate', icon: '🧠', topic: 'reasoning', threshold: 0.8 },
  { id: 'grammar', name: 'Grammar Gorilla', icon: '🦍', topic: 'grammar', threshold: 0.8 },
  { id: 'punctuation', name: 'Punctuation Pro', icon: '✏️', topic: 'punctuation', threshold: 0.8 },
  { id: 'spelling', name: 'Spelling Shredder', icon: '🎸', topic: 'spelling', threshold: 0.8 },
  { id: 'retrieval', name: 'Detail Detective', icon: '🔍', topic: 'retrieval', threshold: 0.8 },
  { id: 'inference', name: 'Mind Reader', icon: '🙈', topic: 'inference', threshold: 0.8 },
  { id: 'vocabulary', name: 'Word Wizard', icon: '🧙', topic: 'vocabulary', threshold: 0.8 },
  { id: 'biology', name: 'Monkey Scientist', icon: '🐒', topic: 'biology', threshold: 0.8 },
  { id: 'chemistry', name: 'Explosion Expert', icon: '💥', topic: 'chemistry', threshold: 0.8 },
  { id: 'physics', name: 'Physics Whiz', icon: '⚡', topic: 'physics', threshold: 0.8 },
];

/* ────────────────────────────────────────────
   QUESTION BANK
   Loads questions from JSON files and provides
   filtered/weighted access to them.
   ──────────────────────────────────────────── */

const QuestionBank = {
  /** @type {Array} All loaded questions */
  questions: [],

  /**
   * Load all question JSON files.
   * Falls back gracefully if a file is missing.
   */
  async load() {
    const results = await Promise.allSettled(
      SUBJECTS.map(subject =>
        fetch(`data/${subject}.json`)
          .then(res => {
            if (!res.ok) throw new Error(`${subject}.json not found`);
            return res.json();
          })
      )
    );

    this.questions = results
      .filter(r => r.status === 'fulfilled')
      .flatMap(r => r.value);

    console.log(`[QuestionBank] Loaded ${this.questions.length} questions`);
    return this.questions.length;
  },

  /**
   * Select questions for a quiz session.
   * Mixes topics, respects difficulty range, and boosts weak topics.
   *
   * @param {number} difficulty - current difficulty level (1-5)
   * @param {Object} topicStats - map of topic → {correct, attempted}
   * @returns {Array} selected questions for this quiz
   */
  selectQuiz(difficulty, topicStats) {
    // Determine the difficulty window: current level ± 1
    const minDiff = Math.max(1, difficulty - 1);
    const maxDiff = Math.min(5, difficulty + 1);

    // Filter questions within difficulty window
    let pool = this.questions.filter(
      q => q.difficulty >= minDiff && q.difficulty <= maxDiff
    );

    // If pool is too small, widen to all questions
    if (pool.length < QUESTIONS_PER_QUIZ) {
      pool = [...this.questions];
    }

    // Identify weak topics (< 60% accuracy with at least 3 attempts)
    const weakTopics = new Set();
    for (const [topic, stats] of Object.entries(topicStats)) {
      if (stats.attempted >= 3 && (stats.correct / stats.attempted) < 0.6) {
        weakTopics.add(topic);
      }
    }

    // Weight questions: weak topics appear twice as often
    const weighted = [];
    for (const q of pool) {
      weighted.push(q);
      if (weakTopics.has(q.topic)) {
        weighted.push(q); // double weight for weak topics
      }
    }

    // Shuffle and pick unique questions up to QUESTIONS_PER_QUIZ
    const shuffled = this._shuffle(weighted);
    const selected = [];
    const usedIds = new Set();

    for (const q of shuffled) {
      if (usedIds.has(q.id)) continue;
      selected.push(q);
      usedIds.add(q.id);
      if (selected.length >= QUESTIONS_PER_QUIZ) break;
    }

    return selected;
  },

  /** Fisher–Yates shuffle */
  _shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
};

/* ────────────────────────────────────────────
   ADAPTIVE DIFFICULTY ENGINE
   Tracks consecutive correct/incorrect answers
   and adjusts the difficulty level accordingly.
   ──────────────────────────────────────────── */

const AdaptiveEngine = {
  /** Current difficulty level (1–5) */
  level: 2,
  /** Count of consecutive correct answers */
  correctStreak: 0,
  /** Count of consecutive incorrect answers */
  incorrectStreak: 0,

  /** Reset to starting state */
  reset(startLevel = 2) {
    this.level = startLevel;
    this.correctStreak = 0;
    this.incorrectStreak = 0;
  },

  /**
   * Record an answer and adjust difficulty.
   * - 3 correct in a row → difficulty up
   * - 2 wrong in a row → difficulty down
   *
   * @param {boolean} isCorrect
   * @returns {number} updated difficulty level
   */
  record(isCorrect) {
    if (isCorrect) {
      this.correctStreak++;
      this.incorrectStreak = 0;

      if (this.correctStreak >= 3) {
        this.level = Math.min(5, this.level + 1);
        this.correctStreak = 0;
        console.log(`[Adaptive] Difficulty UP → ${this.level}`);
      }
    } else {
      this.incorrectStreak++;
      this.correctStreak = 0;

      if (this.incorrectStreak >= 2) {
        this.level = Math.max(1, this.level - 1);
        this.incorrectStreak = 0;
        console.log(`[Adaptive] Difficulty DOWN → ${this.level}`);
      }
    }

    return this.level;
  }
};

/* ────────────────────────────────────────────
   PROGRESS STORE
   Persists all user progress to LocalStorage.
   ──────────────────────────────────────────── */

const ProgressStore = {
  /** Storage key */
  KEY: 'ks2sats_progress',

  /** Default progress structure */
  _defaults() {
    return {
      xp: 0,
      streak: 0,
      lastPlayed: null,
      avatar: null,
      topicStats: {},
      difficulty: 2,
      settings: {
        dyslexiaFont: false,
        highContrast: false,
        readAloud: false,
      },
    };
  },

  /** Load progress from LocalStorage */
  load() {
    try {
      const raw = localStorage.getItem(this.KEY);
      if (raw) {
        const data = JSON.parse(raw);
        // Merge with defaults to handle newly added fields
        return { ...this._defaults(), ...data };
      }
    } catch (e) {
      console.warn('[ProgressStore] Failed to load, using defaults', e);
    }
    return this._defaults();
  },

  /** Save progress to LocalStorage */
  save(data) {
    try {
      localStorage.setItem(this.KEY, JSON.stringify(data));
    } catch (e) {
      console.warn('[ProgressStore] Failed to save', e);
    }
  },

  /** Clear all saved progress */
  clear() {
    localStorage.removeItem(this.KEY);
  }
};

/* ────────────────────────────────────────────
   QUIZ SESSION
   Manages state for a single 10-question quiz.
   ──────────────────────────────────────────── */

class QuizSession {
  /**
   * @param {Array} questions - the questions for this session
   */
  constructor(questions) {
    this.questions = questions;
    this.currentIndex = 0;
    this.score = 0;
    this.answers = [];   // { questionId, correct, userAnswer }
  }

  /** Get the current question */
  get currentQuestion() {
    return this.questions[this.currentIndex] || null;
  }

  /** Total number of questions in this session */
  get total() {
    return this.questions.length;
  }

  /** Whether the quiz is finished */
  get isComplete() {
    return this.currentIndex >= this.questions.length;
  }

  /**
   * Check the user's answer for the current question.
   *
   * @param {string|number} userAnswer
   * @returns {{ correct: boolean, explanation: string }}
   */
  checkAnswer(userAnswer) {
    const q = this.currentQuestion;
    if (!q) return { correct: false, explanation: '' };

    // Normalise answers for comparison
    const normalise = (val) => String(val).trim().toLowerCase();
    const isCorrect = normalise(userAnswer) === normalise(q.answer);

    if (isCorrect) this.score++;

    this.answers.push({
      questionId: q.id,
      correct: isCorrect,
      userAnswer: userAnswer,
    });

    return {
      correct: isCorrect,
      explanation: q.explanation,
    };
  }

  /** Advance to the next question */
  next() {
    this.currentIndex++;
  }
}

/* ────────────────────────────────────────────
   CONFETTI ANIMATION
   Lightweight canvas-based confetti burst
   to celebrate correct answers.
   ──────────────────────────────────────────── */

const Confetti = {
  canvas: null,
  ctx: null,
  particles: [],
  animating: false,

  /** Initialise the canvas element */
  init() {
    this.canvas = document.getElementById('confetti-canvas');
    if (!this.canvas) return;
    this.ctx = this.canvas.getContext('2d');
    this._resize();
    window.addEventListener('resize', () => this._resize());
  },

  _resize() {
    if (!this.canvas) return;
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  },

  /**
   * Launch a burst of confetti from the top centre.
   * @param {number} count - number of particles
   */
  burst(count = 40) {
    if (!this.ctx) return;

    const colours = ['#2563eb', '#3b82f6', '#60a5fa', '#f97316', '#fb923c', '#fbbf24'];
    const cx = this.canvas.width / 2;

    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: cx + (Math.random() - 0.5) * 200,
        y: this.canvas.height * 0.3,
        vx: (Math.random() - 0.5) * 8,
        vy: -(Math.random() * 6 + 2),
        size: Math.random() * 8 + 4,
        colour: colours[Math.floor(Math.random() * colours.length)],
        rotation: Math.random() * 360,
        rotSpeed: (Math.random() - 0.5) * 10,
        life: 1,
      });
    }

    if (!this.animating) {
      this.animating = true;
      this._animate();
    }
  },

  _animate() {
    if (!this.ctx) return;

    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx;
      p.vy += 0.15; // gravity
      p.y += p.vy;
      p.rotation += p.rotSpeed;
      p.life -= 0.015;

      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }

      this.ctx.save();
      this.ctx.translate(p.x, p.y);
      this.ctx.rotate((p.rotation * Math.PI) / 180);
      this.ctx.globalAlpha = p.life;
      this.ctx.fillStyle = p.colour;
      this.ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      this.ctx.restore();
    }

    if (this.particles.length > 0) {
      requestAnimationFrame(() => this._animate());
    } else {
      this.animating = false;
    }
  }
};

/* ────────────────────────────────────────────
   SPEECH READER
   Uses the Web Speech API to read questions
   aloud for accessibility.
   ──────────────────────────────────────────── */

const SpeechReader = {
  supported: 'speechSynthesis' in window,

  /**
   * Speak the given text.
   * @param {string} text
   */
  speak(text) {
    if (!this.supported) return;
    // Cancel any ongoing speech
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-GB';
    utterance.rate = 0.9;  // slightly slower for children
    utterance.pitch = 1.0;
    window.speechSynthesis.speak(utterance);
  },

  /** Stop any current speech */
  stop() {
    if (this.supported) {
      window.speechSynthesis.cancel();
    }
  }
};

/* ────────────────────────────────────────────
   UI CONTROLLER
   Renders all screens and handles user
   interaction with the DOM.
   ──────────────────────────────────────────── */

const UI = {
  /** Cached DOM element references */
  el: {},

  /** Current progress data */
  progress: null,

  /** Current quiz session */
  session: null,

  /** Whether we're in "boss quiz" mode (Sunday) */
  isBossQuiz: false,

  /* ── Initialisation ── */

  async init() {
    // Cache DOM elements
    this._cacheElements();

    // Load saved progress
    this.progress = ProgressStore.load();

    // Apply saved settings
    this._applySettings();

    // Initialise confetti
    Confetti.init();

    // Load question bank
    const count = await QuestionBank.load();
    if (count === 0) {
      this.el.app.innerHTML = '<p style="padding:2rem;text-align:center;">Could not load questions. Please check the data/ folder.</p>';
      return;
    }

    // Set up event listeners
    this._bindEvents();

    // Check streak continuity
    this._checkStreak();

    // Determine starting screen
    if (this.progress.avatar) {
      this._showScreen('quiz');
      this._startQuiz();
    } else {
      this._showScreen('welcome');
    }

    // Update stats display
    this._updateStats();
  },

  /** Cache frequently accessed DOM elements */
  _cacheElements() {
    this.el = {
      app: document.getElementById('app'),
      // Screens
      welcomeScreen: document.getElementById('screen-welcome'),
      quizScreen: document.getElementById('screen-quiz'),
      progressScreen: document.getElementById('screen-progress'),
      badgesScreen: document.getElementById('screen-badges'),
      settingsScreen: document.getElementById('screen-settings'),
      // Welcome
      avatarGrid: document.getElementById('avatar-grid'),
      startBtn: document.getElementById('btn-start'),
      // Stats bar
      statsBar: document.getElementById('stats-bar'),
      statXP: document.getElementById('stat-xp'),
      statStreak: document.getElementById('stat-streak'),
      statDifficulty: document.getElementById('stat-difficulty'),
      statAvatar: document.getElementById('stat-avatar'),
      xpBarFill: document.getElementById('xp-bar-fill'),
      xpBarLabel: document.getElementById('xp-bar-label'),
      // Quiz
      questionCard: document.getElementById('question-card'),
      questionNumber: document.getElementById('question-number'),
      questionTopic: document.getElementById('question-topic'),
      questionPrompt: document.getElementById('question-prompt'),
      choicesContainer: document.getElementById('choices-container'),
      answerInputGroup: document.getElementById('answer-input-group'),
      answerInput: document.getElementById('answer-input'),
      submitAnswerBtn: document.getElementById('btn-submit-answer'),
      feedbackPanel: document.getElementById('feedback-panel'),
      feedbackTitle: document.getElementById('feedback-title'),
      feedbackText: document.getElementById('feedback-text'),
      nextBtn: document.getElementById('btn-next'),
      readAloudBtn: document.getElementById('btn-read-aloud'),
      // Progress
      scoreNumber: document.getElementById('score-number'),
      scoreLabel: document.getElementById('score-label'),
      topicBreakdown: document.getElementById('topic-breakdown'),
      playAgainBtn: document.getElementById('btn-play-again'),
      // Badges
      badgesGrid: document.getElementById('badges-grid'),
      // Settings
      toggleDyslexia: document.getElementById('toggle-dyslexia'),
      toggleContrast: document.getElementById('toggle-contrast'),
      toggleReadAloud: document.getElementById('toggle-read-aloud'),
      resetBtn: document.getElementById('btn-reset'),
      // Parent
      parentOverlay: document.getElementById('parent-overlay'),
      pinInputs: document.querySelectorAll('.pin-digit'),
      parentContent: document.getElementById('parent-content'),
      parentClose: document.getElementById('btn-parent-close'),
      parentPrint: document.getElementById('btn-parent-print'),
      parentHeatmap: document.getElementById('parent-heatmap'),
      parentSuggestions: document.getElementById('parent-suggestions'),
      parentWeekly: document.getElementById('parent-weekly'),
      // Nav
      navButtons: document.querySelectorAll('.nav-btn'),
      // Confetti
      confettiCanvas: document.getElementById('confetti-canvas'),
    };
  },

  /* ── Event Binding ── */

  _bindEvents() {
    // Avatar selection
    this.el.avatarGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.avatar-btn');
      if (!btn || btn.classList.contains('locked')) return;

      // Deselect all, select this one
      this.el.avatarGrid.querySelectorAll('.avatar-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      this.el.startBtn.disabled = false;
    });

    // Start quiz button
    this.el.startBtn.addEventListener('click', () => {
      const selected = this.el.avatarGrid.querySelector('.avatar-btn.selected');
      if (!selected) return;
      this.progress.avatar = selected.dataset.emoji;
      ProgressStore.save(this.progress);
      this._showScreen('quiz');
      this._startQuiz();
      this._updateStats();
    });

    // Submit text/numeric answer
    this.el.submitAnswerBtn.addEventListener('click', () => this._submitTypedAnswer());
    this.el.answerInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this._submitTypedAnswer();
    });

    // Next question button
    this.el.nextBtn.addEventListener('click', () => this._nextQuestion());

    // Play again
    this.el.playAgainBtn.addEventListener('click', () => {
      this._showScreen('quiz');
      this._startQuiz();
    });

    // Read aloud
    this.el.readAloudBtn.addEventListener('click', () => {
      const q = this.session?.currentQuestion;
      if (q) SpeechReader.speak(q.prompt);
    });

    // Settings toggles
    this.el.toggleDyslexia.addEventListener('change', () => {
      this.progress.settings.dyslexiaFont = this.el.toggleDyslexia.checked;
      ProgressStore.save(this.progress);
      this._applySettings();
    });

    this.el.toggleContrast.addEventListener('change', () => {
      this.progress.settings.highContrast = this.el.toggleContrast.checked;
      ProgressStore.save(this.progress);
      this._applySettings();
    });

    this.el.toggleReadAloud.addEventListener('change', () => {
      this.progress.settings.readAloud = this.el.toggleReadAloud.checked;
      ProgressStore.save(this.progress);
    });

    // Reset progress
    this.el.resetBtn.addEventListener('click', () => {
      if (confirm('Are you sure you want to reset all progress? This cannot be undone.')) {
        ProgressStore.clear();
        this.progress = ProgressStore.load();
        this._updateStats();
        this._showScreen('welcome');
        this._renderAvatars();
      }
    });

    // Navigation buttons
    this.el.navButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.screen;
        if (target === 'parent') {
          this._showParentPinEntry();
          return;
        }
        if (target === 'quiz') {
          // Only start a new quiz if there isn't an active one
          if (!this.session || this.session.isComplete) {
            this._startQuiz();
          }
        }
        if (target === 'badges') {
          this._renderBadges();
        }
        this._showScreen(target);
      });
    });

    // Parent PIN entry
    this.el.pinInputs.forEach((input, index) => {
      input.addEventListener('input', () => {
        if (input.value.length === 1 && index < this.el.pinInputs.length - 1) {
          this.el.pinInputs[index + 1].focus();
        }
        this._checkPin();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !input.value && index > 0) {
          this.el.pinInputs[index - 1].focus();
        }
      });
    });

    // Parent modal close
    this.el.parentClose.addEventListener('click', () => {
      this.el.parentOverlay.classList.remove('visible');
      // Clear PIN inputs
      this.el.pinInputs.forEach(inp => inp.value = '');
      this.el.parentContent.classList.add('hidden');
    });

    // Parent print
    this.el.parentPrint.addEventListener('click', () => window.print());

    // Close parent overlay on background click
    this.el.parentOverlay.addEventListener('click', (e) => {
      if (e.target === this.el.parentOverlay) {
        this.el.parentClose.click();
      }
    });
  },

  /* ── Screen Management ── */

  /**
   * Show the specified screen, hide all others.
   * @param {string} name - screen identifier (welcome|quiz|progress|badges|settings)
   */
  _showScreen(name) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const screen = document.getElementById(`screen-${name}`);
    if (screen) {
      screen.classList.add('active');
      screen.classList.add('animate-in');
    }

    // Update nav active state
    this.el.navButtons.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.screen === name);
    });

    // Show/hide stats bar (hidden on welcome screen)
    if (this.el.statsBar) {
      this.el.statsBar.classList.toggle('hidden', name === 'welcome');
    }

    // Render avatars when showing welcome
    if (name === 'welcome') {
      this._renderAvatars();
    }

    // Render settings state
    if (name === 'settings') {
      this.el.toggleDyslexia.checked = this.progress.settings.dyslexiaFont;
      this.el.toggleContrast.checked = this.progress.settings.highContrast;
      this.el.toggleReadAloud.checked = this.progress.settings.readAloud;
    }
  },

  /* ── Avatar Selection ── */

  /** Render the avatar grid on the welcome screen */
  _renderAvatars() {
    this.el.avatarGrid.innerHTML = '';
    const currentXP = this.progress.xp;

    AVATARS.forEach(av => {
      const btn = document.createElement('button');
      btn.className = 'avatar-btn';
      btn.dataset.emoji = av.emoji;
      btn.setAttribute('aria-label', `${av.name} avatar`);
      btn.textContent = av.emoji;

      if (currentXP < av.xpRequired) {
        btn.classList.add('locked');
        btn.title = `Unlock at ${av.xpRequired} XP`;
        btn.setAttribute('aria-disabled', 'true');
      }

      this.el.avatarGrid.appendChild(btn);
    });

    this.el.startBtn.disabled = true;
  },

  /* ── Quiz Flow ── */

  /** Start a new quiz session */
  _startQuiz() {
    // Check if it's Sunday (boss quiz)
    const today = new Date();
    this.isBossQuiz = today.getDay() === 0;

    // Use the adaptive engine's current level
    AdaptiveEngine.reset(this.progress.difficulty || 2);

    // Select questions
    const questions = QuestionBank.selectQuiz(
      AdaptiveEngine.level,
      this.progress.topicStats
    );

    this.session = new QuizSession(questions);
    this._renderQuestion();
  },

  /** Render the current question */
  _renderQuestion() {
    const q = this.session.currentQuestion;
    if (!q) return;

    // Update question counter
    this.el.questionNumber.textContent = `Question ${this.session.currentIndex + 1} of ${this.session.total}`;

    // Topic badge
    this.el.questionTopic.textContent = `${q.subject} — ${q.topic}`;
    this.el.questionTopic.className = `question-topic topic-${q.subject}`;

    // Prompt text
    this.el.questionPrompt.textContent = q.prompt;

    // Hide feedback and next button
    this.el.feedbackPanel.classList.remove('visible', 'correct', 'incorrect');
    this.el.nextBtn.classList.add('hidden');

    // Read aloud if enabled
    if (this.progress.settings.readAloud) {
      SpeechReader.speak(q.prompt);
    }

    // Render answer input based on question type
    if (q.type === 'mcq') {
      this.el.choicesContainer.classList.remove('hidden');
      this.el.answerInputGroup.classList.add('hidden');
      this._renderChoices(q.choices);
    } else {
      // numeric or text
      this.el.choicesContainer.classList.add('hidden');
      this.el.answerInputGroup.classList.remove('hidden');
      this.el.answerInput.value = '';
      this.el.answerInput.className = 'answer-input';
      this.el.answerInput.type = q.type === 'numeric' ? 'number' : 'text';
      this.el.answerInput.placeholder = q.type === 'numeric' ? 'Type your number...' : 'Type your answer...';
      this.el.submitAnswerBtn.disabled = false;
      this.el.answerInput.focus();
    }

    // Animate card
    this.el.questionCard.classList.add('animate-in');
  },

  /** Render multiple choice buttons */
  _renderChoices(choices) {
    this.el.choicesContainer.innerHTML = '';

    choices.forEach(choice => {
      const btn = document.createElement('button');
      btn.className = 'choice-btn';
      btn.textContent = choice;
      btn.addEventListener('click', () => this._handleChoiceClick(btn, choice));
      this.el.choicesContainer.appendChild(btn);
    });
  },

  /**
   * Handle a multiple-choice button click.
   * @param {HTMLElement} btn - the clicked button
   * @param {string} choice - the chosen answer text
   */
  _handleChoiceClick(btn, choice) {
    // Disable all choice buttons
    this.el.choicesContainer.querySelectorAll('.choice-btn').forEach(b => {
      b.disabled = true;
    });

    // Check the answer
    const result = this.session.checkAnswer(choice);

    // Highlight correct/incorrect
    if (result.correct) {
      btn.classList.add('correct');
    } else {
      btn.classList.add('incorrect');
      // Also highlight the correct answer
      this.el.choicesContainer.querySelectorAll('.choice-btn').forEach(b => {
        if (b.textContent === String(this.session.currentQuestion.answer)) {
          b.classList.add('correct');
        }
      });
    }

    this._afterAnswer(result);
  },

  /** Handle submit for typed (numeric/text) answers */
  _submitTypedAnswer() {
    const val = this.el.answerInput.value.trim();
    if (!val) return;

    this.el.submitAnswerBtn.disabled = true;
    const result = this.session.checkAnswer(val);

    // Style the input
    this.el.answerInput.classList.add(result.correct ? 'correct' : 'incorrect');
    this.el.answerInput.disabled = true;

    this._afterAnswer(result);
  },

  /**
   * Common logic after any answer is submitted.
   * Shows feedback, updates XP, adapts difficulty.
   *
   * @param {{ correct: boolean, explanation: string }} result
   */
  _afterAnswer(result) {
    const q = this.session.currentQuestion;

    // Update topic stats
    if (!this.progress.topicStats[q.topic]) {
      this.progress.topicStats[q.topic] = { correct: 0, attempted: 0 };
    }
    this.progress.topicStats[q.topic].attempted++;
    if (result.correct) {
      this.progress.topicStats[q.topic].correct++;
    }

    // Update XP
    if (result.correct) {
      this.progress.xp += XP_PER_CORRECT;
      Confetti.burst(30);
    }

    // Adapt difficulty
    AdaptiveEngine.record(result.correct);
    this.progress.difficulty = AdaptiveEngine.level;

    // Save progress
    ProgressStore.save(this.progress);
    this._updateStats();

    // Show feedback
    this.el.feedbackPanel.classList.add('visible');
    this.el.feedbackPanel.classList.add(result.correct ? 'correct' : 'incorrect');
    this.el.feedbackTitle.textContent = result.correct ? 'Correct!' : 'Not quite...';
    this.el.feedbackText.textContent = result.explanation;

    // Animate feedback
    if (result.correct) {
      this.el.feedbackPanel.classList.add('animate-pulse');
    } else {
      this.el.questionCard.classList.add('animate-shake');
      setTimeout(() => this.el.questionCard.classList.remove('animate-shake'), 300);
    }

    // Show next button
    this.el.nextBtn.classList.remove('hidden');
    this.el.nextBtn.focus();
  },

  /** Move to the next question or finish the quiz */
  _nextQuestion() {
    this.session.next();

    if (this.session.isComplete) {
      this._finishQuiz();
    } else {
      this._renderQuestion();
    }
  },

  /** Finish the quiz and show the progress screen */
  _finishQuiz() {
    // Update streak
    this.progress.streak++;
    this.progress.lastPlayed = new Date().toISOString();
    ProgressStore.save(this.progress);

    // Render score
    this.el.scoreNumber.textContent = `${this.session.score}/${this.session.total}`;
    this.el.scoreLabel.textContent = this._getScoreMessage(this.session.score, this.session.total);

    // Render topic breakdown
    this._renderTopicBreakdown();

    // Update stats
    this._updateStats();

    // Big confetti for a good score
    if (this.session.score >= 7) {
      Confetti.burst(80);
    }

    this._showScreen('progress');
  },

  /**
   * Get an encouraging message based on quiz score.
   * @param {number} score
   * @param {number} total
   * @returns {string}
   */
  _getScoreMessage(score, total) {
    const pct = score / total;
    if (pct === 1) return 'BOOM! Perfect score Nate! 💥🐵';
    if (pct >= 0.8) return 'Smashed it like a guitar solo! 🎸';
    if (pct >= 0.6) return 'Nice one Nate! Keep scooting! 🛴';
    if (pct >= 0.4) return 'Good try Nate! Monkeys never give up! 🐒';
    return 'Keep going Nate! Even Niah would be impressed! 💪';
  },

  /** Render topic breakdown bars on the progress screen */
  _renderTopicBreakdown() {
    this.el.topicBreakdown.innerHTML = '<h3>Topic Breakdown</h3>';

    // Group answers by topic for this session only
    const topicResults = {};
    this.session.answers.forEach((ans, i) => {
      const q = this.session.questions[i];
      if (!topicResults[q.topic]) {
        topicResults[q.topic] = { correct: 0, total: 0 };
      }
      topicResults[q.topic].total++;
      if (ans.correct) topicResults[q.topic].correct++;
    });

    // Subject colour mapping
    const barColours = {
      maths: '#4361ee',
      gps: '#f72585',
      reading: '#06d6a0',
      science: '#f9c74f',
    };

    for (const [topic, data] of Object.entries(topicResults)) {
      const pct = Math.round((data.correct / data.total) * 100);
      // Find the subject for this topic to pick a colour
      const q = this.session.questions.find(q => q.topic === topic);
      const colour = barColours[q?.subject] || '#4361ee';

      const row = document.createElement('div');
      row.className = 'topic-row';
      row.innerHTML = `
        <span class="topic-name">${topic}</span>
        <div class="topic-bar-track">
          <div class="topic-bar-fill" style="width: ${pct}%; background: ${colour};"></div>
        </div>
        <span class="topic-percent">${pct}%</span>
      `;
      this.el.topicBreakdown.appendChild(row);
    }
  },

  /* ── Stats & XP Display ── */

  /** Update the stats bar and XP progress bar */
  _updateStats() {
    const p = this.progress;
    const level = Math.floor(p.xp / XP_PER_LEVEL) + 1;
    const xpInLevel = p.xp % XP_PER_LEVEL;
    const xpPct = (xpInLevel / XP_PER_LEVEL) * 100;

    this.el.statXP.textContent = `${p.xp} XP`;
    this.el.statStreak.textContent = `${p.streak} day${p.streak !== 1 ? 's' : ''}`;
    this.el.statDifficulty.textContent = `Lvl ${AdaptiveEngine.level}`;
    this.el.statAvatar.textContent = p.avatar || '🎓';

    this.el.xpBarFill.style.width = `${xpPct}%`;
    this.el.xpBarLabel.textContent = `Level ${level} — ${xpInLevel}/${XP_PER_LEVEL} XP`;
  },

  /* ── Streak Management ── */

  /** Check if the streak should continue or reset */
  _checkStreak() {
    if (!this.progress.lastPlayed) return;

    const last = new Date(this.progress.lastPlayed);
    const now = new Date();
    const hoursSince = (now - last) / (1000 * 60 * 60);

    if (hoursSince > STREAK_GRACE_HOURS) {
      // Streak broken — reset with a kind message
      this.progress.streak = 0;
      ProgressStore.save(this.progress);
      console.log('[Streak] Reset after grace period expired');
    }
  },

  /* ── Settings ── */

  /** Apply visual settings (dyslexia font, high contrast) */
  _applySettings() {
    const s = this.progress.settings;
    document.body.classList.toggle('dyslexia-font', s.dyslexiaFont);
    document.body.classList.toggle('high-contrast', s.highContrast);
  },

  /* ── Badges ── */

  /** Render the badges grid */
  _renderBadges() {
    this.el.badgesGrid.innerHTML = '';

    BADGES.forEach(badge => {
      const stats = this.progress.topicStats[badge.topic];
      const earned = stats
        && stats.attempted >= 5
        && (stats.correct / stats.attempted) >= badge.threshold;

      const item = document.createElement('div');
      item.className = `badge-item${earned ? ' earned' : ''}`;
      item.innerHTML = `
        <span class="badge-icon">${badge.icon}</span>
        <span class="badge-name">${badge.name}</span>
      `;
      this.el.badgesGrid.appendChild(item);
    });
  },

  /* ── Parent View ── */

  /** Show the parent PIN overlay */
  _showParentPinEntry() {
    this.el.parentOverlay.classList.add('visible');
    this.el.parentContent.classList.add('hidden');
    this.el.pinInputs.forEach(inp => inp.value = '');
    this.el.pinInputs[0].focus();
  },

  /** Check if the entered PIN is correct */
  _checkPin() {
    const pin = Array.from(this.el.pinInputs).map(i => i.value).join('');
    if (pin.length === 4) {
      if (pin === PARENT_PIN) {
        this.el.parentContent.classList.remove('hidden');
        this._renderParentDashboard();
      } else {
        // Shake the inputs on wrong PIN
        this.el.pinInputs.forEach(inp => {
          inp.style.borderColor = 'var(--colour-danger)';
          inp.value = '';
        });
        this.el.pinInputs[0].focus();
        setTimeout(() => {
          this.el.pinInputs.forEach(inp => {
            inp.style.borderColor = '';
          });
        }, 500);
      }
    }
  },

  /** Render the parent dashboard content */
  _renderParentDashboard() {
    const stats = this.progress.topicStats;

    // Heatmap
    this.el.parentHeatmap.innerHTML = '';
    const allTopics = Object.keys(stats);

    if (allTopics.length === 0) {
      this.el.parentHeatmap.innerHTML = '<p>No quiz data yet. Complete some quizzes first!</p>';
    } else {
      allTopics.forEach(topic => {
        const s = stats[topic];
        const pct = s.attempted > 0 ? Math.round((s.correct / s.attempted) * 100) : 0;

        // Heat level: 0=no data, 1=<40%, 2=40-60%, 3=60-80%, 4=80%+
        let heat = 0;
        if (s.attempted > 0) {
          if (pct >= 80) heat = 4;
          else if (pct >= 60) heat = 3;
          else if (pct >= 40) heat = 2;
          else heat = 1;
        }

        const cell = document.createElement('div');
        cell.className = `heatmap-cell heat-${heat}`;
        cell.innerHTML = `<span class="cell-value">${pct}%</span>${topic}`;
        this.el.parentHeatmap.appendChild(cell);
      });
    }

    // Suggestions: find the weakest topics
    const weak = allTopics
      .filter(t => stats[t].attempted >= 3)
      .sort((a, b) => {
        const pctA = stats[a].correct / stats[a].attempted;
        const pctB = stats[b].correct / stats[b].attempted;
        return pctA - pctB;
      })
      .slice(0, 3);

    if (weak.length > 0) {
      this.el.parentSuggestions.innerHTML =
        '<strong>Suggested focus areas:</strong><ul>' +
        weak.map(t => {
          const pct = Math.round((stats[t].correct / stats[t].attempted) * 100);
          return `<li>${t} (${pct}% accuracy)</li>`;
        }).join('') +
        '</ul>';
    } else {
      this.el.parentSuggestions.innerHTML = '<p>Complete more quizzes to see focus areas.</p>';
    }

    // Weekly summary
    const p = this.progress;
    this.el.parentWeekly.innerHTML = `
      <strong>Weekly Summary</strong>
      <ul>
        <li>Total XP: ${p.xp}</li>
        <li>Current streak: ${p.streak} day${p.streak !== 1 ? 's' : ''}</li>
        <li>Difficulty level: ${p.difficulty || 2}</li>
        <li>Topics attempted: ${allTopics.length}</li>
        <li>Last played: ${p.lastPlayed ? new Date(p.lastPlayed).toLocaleDateString('en-GB') : 'Never'}</li>
      </ul>
    `;
  },
};

/* ────────────────────────────────────────────
   BOOT
   Start the app once the DOM is ready.
   ──────────────────────────────────────────── */

document.addEventListener('DOMContentLoaded', () => UI.init());
