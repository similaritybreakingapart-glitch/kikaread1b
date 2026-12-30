import './styles/reader.css';
import { parseEpub, tokenizeSentence, PARSE_VERSION } from './reader.js';
import {
  translateWord,
  translateSentence,
  cleanToken,
  warmTranslationCaches,
  getCachedWordSync,
  getCachedSentenceSync
} from './dictionary.js';
import { speakGerman, stopSpeech, getSpeechRate, setSpeechRate } from './tts.js';
import {
  saveBook,
  getAllBooks,
  getBookData,
  deleteBook,
  saveParsedBook,
  getParsedBook,
  saveProgress,
  getProgress,
  setWordTag,
  deleteWordTag,
  getAllWordTags,
  exportBackupData,
  importBackupData
} from './storage.js';

// --- State ---
let currentBook = null;
let currentChapterIndex = 0;
let currentPageIndex = 0;
const SENTENCES_PER_PAGE = 22; // Comfortable, book-like page length

let activeWord = '';
let activeSentence = '';
let currentTheme = localStorage.getItem('kika_theme') || 'warm';
let quizEnabled = localStorage.getItem('kika_quiz_enabled') !== 'false';
let quizFrequency = localStorage.getItem('kika_quiz_freq') || 'page'; // 'page' or 'chapter'
let wordTagsMap = {}; // word -> { word, status: 'learned' | 'learning', contextSentence }

// Multi-tap detection (words)
let tapCount = 0;
let tapTimer = null;

// Temporary sentence bookmark (triple-tap on sentence space)
const TEMP_BOOKMARK_KEY = 'kika_temp_bookmark';
let tempBookmark = loadTempBookmark(); // { bookId, chapterIndex, pageIndex, sentIdx } | null
let bookmarkArmedToClear = false;
let bookmarkClearTimer = null;
let lastReaderScrollTop = 0;
let sentTapCount = 0;
let sentTapTimer = null;
let sentTapTargetIdx = -1;

function loadTempBookmark() {
  try {
    const raw = localStorage.getItem(TEMP_BOOKMARK_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveTempBookmark(bm) {
  tempBookmark = bm;
  if (bm) {
    localStorage.setItem(TEMP_BOOKMARK_KEY, JSON.stringify(bm));
  } else {
    localStorage.removeItem(TEMP_BOOKMARK_KEY);
  }
  clearTimeout(bookmarkClearTimer);
  bookmarkClearTimer = null;
}

// --- DOM Elements ---
const libraryView = document.getElementById('library-view');
const readerView = document.getElementById('reader-view');
const booksList = document.getElementById('books-list');
const epubInput = document.getElementById('epub-input');
const btnAddBook = document.getElementById('btn-add-book');
const btnLibrary = document.getElementById('btn-library');
const btnChapters = document.getElementById('btn-chapters');
const btnTheme = document.getElementById('btn-theme');
const themeIcon = document.getElementById('theme-icon');
const headerTitle = document.getElementById('header-title');
const progressBar = document.getElementById('progress-bar');
const readerContent = document.getElementById('reader-content');

// Pagination elements
const btnPrevChapter = document.getElementById('btn-prev-chapter');
const btnNextChapter = document.getElementById('btn-next-chapter');
const pageIndicator = document.getElementById('page-indicator');
const topNavArrows = document.getElementById('top-nav-arrows');
const btnTopPrev = document.getElementById('btn-top-prev');
const btnTopNext = document.getElementById('btn-top-next');

// Translation Drawer Elements
const drawer = document.getElementById('translation-drawer');
const btnCloseDrawer = document.getElementById('btn-close-drawer');
const btnCloseDrawerSent = document.getElementById('btn-close-drawer-sent');

// Drawer Mode Containers
const drawerWordMode = document.getElementById('drawer-word-mode');
const drawerSentenceMode = document.getElementById('drawer-sentence-mode');

// Word UI Elements
const trWord = document.getElementById('tr-word');
const trPos = document.getElementById('tr-pos');
const trContextSentence = document.getElementById('tr-context-sentence');
const trEnPrimary = document.getElementById('tr-en-primary');
const trEnSynonyms = document.getElementById('tr-en-synonyms');
const trEnCategories = document.getElementById('tr-en-categories');
const trPlPrimary = document.getElementById('tr-pl-primary');
const trPlSynonyms = document.getElementById('tr-pl-synonyms');
const trPlCategories = document.getElementById('tr-pl-categories');
const btnTts = document.getElementById('btn-tts');
const btnTriggerSentTr = document.getElementById('btn-trigger-sent-tr');

// Sentence / Phrase UI Elements
const sentModeLabel = document.getElementById('sent-mode-label');
const sentOrigText = document.getElementById('sent-orig-text');
const sentEnText = document.getElementById('sent-en-text');
const sentPlText = document.getElementById('sent-pl-text');
const btnSentTts = document.getElementById('btn-sent-tts');

// Chapters Modal
const chapterModal = document.getElementById('chapter-modal');
const chaptersList = document.getElementById('chapters-list');
const btnCloseChapters = document.getElementById('btn-close-chapters');

// Mini Quiz Elements
const quizModal = document.getElementById('quiz-modal');
const quizProgressText = document.getElementById('quiz-progress-text');
const quizWord = document.getElementById('quiz-word');
const quizContext = document.getElementById('quiz-context');
const quizAnswerArea = document.getElementById('quiz-answer-area');
const quizEnAnswer = document.getElementById('quiz-en-answer');
const quizEnSyns = document.getElementById('quiz-en-syns');
const quizPlAnswer = document.getElementById('quiz-pl-answer');
const quizPlSyns = document.getElementById('quiz-pl-syns');
const btnQuizTts = document.getElementById('btn-quiz-tts');
const btnQuizReveal = document.getElementById('btn-quiz-reveal');
const btnQuizNext = document.getElementById('btn-quiz-next');
const quizNextActions = document.getElementById('quiz-next-actions');
const btnSkipQuiz = document.getElementById('btn-skip-quiz');
const chkQuizEnabled = document.getElementById('chk-quiz-enabled');
const btnQuizFreqPage = document.getElementById('btn-quiz-freq-page');
const btnQuizFreqChapter = document.getElementById('btn-quiz-freq-chapter');

// Quiz State
let quizCards = [];
let quizCurrentIndex = 0;
let pendingNextAction = null;

// --- New Feature DOM Elements ---
const btnSearch = document.getElementById('btn-search');
const btnReadPage = document.getElementById('btn-read-page');
const readPageIcon = document.getElementById('read-page-icon');
const btnSettings = document.getElementById('btn-settings');

// Go to Page Modal
const jumpPageModal = document.getElementById('jump-page-modal');
const btnCloseJump = document.getElementById('btn-close-jump');
const btnCancelJump = document.getElementById('btn-cancel-jump');
const btnConfirmJump = document.getElementById('btn-confirm-jump');
const jumpSlider = document.getElementById('jump-slider');
const jumpInputNumber = document.getElementById('jump-input-number');
const jumpPreviewPage = document.getElementById('jump-preview-page');
const jumpPreviewChapter = document.getElementById('jump-preview-chapter');

// Settings Modal
const settingsModal = document.getElementById('settings-modal');
const btnCloseSettings = document.getElementById('btn-close-settings');
const btnDoneSettings = document.getElementById('btn-done-settings');
const pickerColorLearned = document.getElementById('picker-color-learned');
const pickerColorLearning = document.getElementById('picker-color-learning');
const swatchesLearned = document.getElementById('swatches-learned');
const swatchesLearning = document.getElementById('swatches-learning');
const fontSizeGroup = document.getElementById('font-size-group');
const lblFontSize = document.getElementById('lbl-font-size');
const ttsSpeedGroup = document.getElementById('tts-speed-group');
const lblTtsSpeed = document.getElementById('lbl-tts-speed');
const btnExportBackup = document.getElementById('btn-export-backup');
const btnImportBackup = document.getElementById('btn-import-backup');
const importBackupInput = document.getElementById('import-backup-input');
const backupStatus = document.getElementById('backup-status');

// Search Modal
const searchModal = document.getElementById('search-modal');
const btnCloseSearch = document.getElementById('btn-close-search');
const searchInput = document.getElementById('search-input');
const btnRunSearch = document.getElementById('btn-run-search');
const searchStatus = document.getElementById('search-status');
const searchResultsList = document.getElementById('search-results-list');

// Auto-read page state
let isAutoReading = false;
let autoReadToken = 0;

// Translation SVG Icon (Bilingual A / 文 Glyph)
const TRANSLATE_ICON_SVG = `
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4 5h7M7 2v3M9 5c0 4.5-2.5 8-6 8"/>
    <path d="M5 9c1.5 2 3.5 3.5 5 4.5"/>
    <path d="M12 20l4-9 4 9M13.8 16h4.4"/>
  </svg>
`;

// --- Initialization ---
async function init() {
  applyTheme(currentTheme);
  applySavedPreferences();
  chkQuizEnabled.checked = quizEnabled;
  updateQuizFreqButtons();
  wordTagsMap = await getAllWordTags();

  wireEvents();
  // Preload cached words & sentences into RAM in parallel so repeat taps render on frame 0
  warmTranslationCaches();
  await loadLibrary();

  // Auto-open the last opened book on app startup (uses cached parsed chapters)
  const lastBookId = localStorage.getItem('kika_last_book_id');
  if (lastBookId) {
    const cached = await getParsedBook(lastBookId);
    if (cached) {
      await openBook(lastBookId);
    } else {
      const exists = await getBookData(lastBookId).catch(() => null);
      if (exists && exists.data) {
        await openBook(lastBookId);
      } else {
        localStorage.removeItem('kika_last_book_id');
      }
    }
  }
}

function updateQuizFreqButtons() {
  if (quizFrequency === 'page') {
    btnQuizFreqPage.classList.add('active');
    btnQuizFreqChapter.classList.remove('active');
  } else {
    btnQuizFreqChapter.classList.add('active');
    btnQuizFreqPage.classList.remove('active');
  }
}

function setQuizFrequency(freq) {
  quizFrequency = freq;
  localStorage.setItem('kika_quiz_freq', freq);
  updateQuizFreqButtons();
}

function cycleTheme() {
  let nextTheme = 'warm';
  if (currentTheme === 'warm') nextTheme = 'dark';
  else if (currentTheme === 'dark') nextTheme = 'light';
  else nextTheme = 'warm';
  applyTheme(nextTheme);
}

function applyTheme(theme) {
  currentTheme = theme;
  document.body.setAttribute('data-theme', theme);
  localStorage.setItem('kika_theme', theme);

  if (theme === 'dark') {
    themeIcon.innerHTML = '<path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"/>';
    btnTheme.title = 'Current: Dark Mode (Click for Light)';
  } else if (theme === 'light') {
    themeIcon.innerHTML = '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>';
    btnTheme.title = 'Current: Clean Light (Click for Warm Paper)';
  } else {
    themeIcon.innerHTML = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
    btnTheme.title = 'Current: Warm Paper (Click for Dark)';
  }
}

function wireEvents() {
  btnTheme.addEventListener('click', cycleTheme);

  // Open EPUB Picker
  btnAddBook.addEventListener('click', () => epubInput.click());
  epubInput.addEventListener('change', handleEpubUpload);

  // Return to Library
  btnLibrary.addEventListener('click', showLibrary);

  // Chapter Modal Toggle
  btnChapters.addEventListener('click', () => chapterModal.classList.add('open'));
  if (btnCloseChapters) {
    btnCloseChapters.addEventListener('click', () => chapterModal.classList.remove('open'));
  }
  chapterModal.addEventListener('click', (e) => {
    if (e.target === chapterModal) chapterModal.classList.remove('open');
  });

  // Go to Page Modal (clicking page counter at bottom)
  pageIndicator.addEventListener('click', openJumpPageModal);
  if (btnCloseJump) btnCloseJump.addEventListener('click', () => jumpPageModal.classList.remove('open'));
  if (btnCancelJump) btnCancelJump.addEventListener('click', () => jumpPageModal.classList.remove('open'));
  if (jumpPageModal) {
    jumpPageModal.addEventListener('click', (e) => {
      if (e.target === jumpPageModal) jumpPageModal.classList.remove('open');
    });
  }
  if (jumpSlider) {
    jumpSlider.addEventListener('input', () => {
      const p = Number(jumpSlider.value);
      jumpInputNumber.value = p;
      updateJumpPreview(p);
    });
  }
  if (jumpInputNumber) {
    jumpInputNumber.addEventListener('input', () => {
      if (!currentBook) return;
      const clamped = Math.max(1, Math.min(currentBook.totalBookPages, Number(jumpInputNumber.value) || 1));
      jumpSlider.value = clamped;
      updateJumpPreview(clamped);
    });
  }
  if (btnConfirmJump) {
    btnConfirmJump.addEventListener('click', () => {
      if (!currentBook) return;
      const target = Math.max(1, Math.min(currentBook.totalBookPages, Number(jumpInputNumber.value) || 1));
      jumpToGlobalPage(target);
      jumpPageModal.classList.remove('open');
    });
  }

  // Search Modal
  if (btnSearch) btnSearch.addEventListener('click', openSearchModal);
  if (btnCloseSearch) btnCloseSearch.addEventListener('click', () => searchModal.classList.remove('open'));
  if (searchModal) {
    searchModal.addEventListener('click', (e) => {
      if (e.target === searchModal) searchModal.classList.remove('open');
    });
  }
  if (btnRunSearch) btnRunSearch.addEventListener('click', runBookSearch);
  if (searchInput) {
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') runBookSearch();
    });
  }

  // Auto-read current page
  if (btnReadPage) btnReadPage.addEventListener('click', toggleAutoReadPage);

  // Settings Modal & Customizations
  wireSettingsEvents();

  // Page Navigation buttons (bottom & top)
  btnPrevChapter.addEventListener('click', prevPage);
  btnNextChapter.addEventListener('click', nextPage);
  btnTopPrev.addEventListener('click', prevPage);
  btnTopNext.addEventListener('click', nextPage);

  // Keyboard navigation on PC (Arrow Left / Right)
  window.addEventListener('keydown', (e) => {
    if (readerView.style.display !== 'block' || quizModal.classList.contains('open')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') {
      nextPage();
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      prevPage();
    }
  });

  // Touch Swipe navigation on mobile
  let touchStartX = 0;
  let touchStartY = 0;
  readerView.addEventListener('touchstart', (e) => {
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
  }, { passive: true });

  readerView.addEventListener('touchend', (e) => {
    if (quizModal.classList.contains('open')) return;
    const touchEndX = e.changedTouches[0].screenX;
    const touchEndY = e.changedTouches[0].screenY;
    const diffX = touchEndX - touchStartX;
    const diffY = touchEndY - touchStartY;
    if (Math.abs(diffX) > 75 && Math.abs(diffY) < 60) {
      if (diffX < 0) {
        nextPage();
      } else {
        prevPage();
      }
    }
  }, { passive: true });

  // Single delegated click handler for the reader (replaces hundreds of per-word listeners)
  readerContent.addEventListener('click', (e) => {
    const expandBtn = e.target.closest('.sentence-expand-btn');
    if (expandBtn) {
      e.stopPropagation();
      const sentBlock = expandBtn.closest('.sentence-block');
      if (!sentBlock) return;
      const sentIdx = Number(sentBlock.dataset.sentIdx);
      const ch = currentBook && currentBook.chapters[currentChapterIndex];
      const sent = ch && ch.sentences[sentIdx];
      if (sent) openSentenceMode(sent, sentBlock);
      return;
    }

    const tokenEl = e.target.closest('.word-token');
    if (tokenEl) {
      e.stopPropagation();
      if (suppressNextClick) {
        suppressNextClick = false;
        return;
      }
      const sentBlock = tokenEl.closest('.sentence-block');
      if (!sentBlock) return;
      const sentIdx = Number(sentBlock.dataset.sentIdx);
      const ch = currentBook && currentBook.chapters[currentChapterIndex];
      const sent = ch && ch.sentences[sentIdx];
      if (sent) handleWordTap(tokenEl.textContent, sent, tokenEl, sentBlock);
      return;
    }

    const sentBlock = e.target.closest('.sentence-block');
    if (sentBlock) {
      const globalSentIdx = Number(sentBlock.dataset.sentIdx);
      if (sentTapTargetIdx !== globalSentIdx) {
        sentTapTargetIdx = globalSentIdx;
        sentTapCount = 0;
      }
      sentTapCount++;
      clearTimeout(sentTapTimer);
      if (sentTapCount >= 3) {
        sentTapCount = 0;
        sentTapTargetIdx = -1;
        toggleTempBookmark(globalSentIdx, sentBlock);
        return;
      }
      sentTapTimer = setTimeout(() => {
        sentTapCount = 0;
        sentTapTargetIdx = -1;
      }, 360);
    }
  });

  // Close Drawer buttons
  if (btnCloseDrawer) btnCloseDrawer.addEventListener('click', closeDrawer);
  if (btnCloseDrawerSent) btnCloseDrawerSent.addEventListener('click', closeDrawer);

  // Diagonal wave flick-to-close gesture on translation drawer
  setupDrawerSwipeDismiss();

  // Hold-and-drag multi-word phrase selection
  setupPhraseSelection();

  readerView.addEventListener('click', (e) => {
    if (!e.target.closest('.word-token') && !e.target.closest('.sentence-expand-btn') && !e.target.closest('.translation-drawer')) {
      closeDrawer();
    }
  });

  // TTS audio buttons
  btnTts.addEventListener('click', () => {
    if (activeWord) speakGerman(activeWord);
  });

  btnSentTts.addEventListener('click', () => {
    if (activeSentence) speakGerman(activeSentence);
  });

  // Trigger Sentence Translation from word mode
  btnTriggerSentTr.addEventListener('click', () => {
    if (activeSentence) {
      openSentenceMode(activeSentence);
    }
  });

  // Quiz Event Listeners
  btnQuizTts.addEventListener('click', () => {
    const card = quizCards[quizCurrentIndex];
    if (card) speakGerman(card.word);
  });

  btnQuizReveal.addEventListener('click', revealQuizAnswer);
  btnQuizNext.addEventListener('click', advanceQuiz);
  btnSkipQuiz.addEventListener('click', finishQuiz);

  chkQuizEnabled.addEventListener('change', (e) => {
    quizEnabled = e.target.checked;
    localStorage.setItem('kika_quiz_enabled', quizEnabled);
  });

  btnQuizFreqPage.addEventListener('click', () => setQuizFrequency('page'));
  btnQuizFreqChapter.addEventListener('click', () => setQuizFrequency('chapter'));

  // Reader Scroll Tracking (debounced) + immediate save when app backgrounds
  let scrollTimeout;
  readerView.addEventListener('scroll', () => {
    const st = readerView.scrollTop;
    if (bookmarkArmedToClear && tempBookmark && !bookmarkClearTimer && st > lastReaderScrollTop + 2) {
      bookmarkClearTimer = setTimeout(() => {
        if (bookmarkArmedToClear && tempBookmark) {
          document.querySelectorAll('.sentence-block.temp-bookmark').forEach(el => el.classList.remove('temp-bookmark'));
          saveTempBookmark(null);
          bookmarkArmedToClear = false;
        }
        bookmarkClearTimer = null;
      }, 3000);
    }
    lastReaderScrollTop = st;
    clearTimeout(scrollTimeout);
    scrollTimeout = setTimeout(handleScrollProgress, 120);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') handleScrollProgress();
  });
  window.addEventListener('pagehide', handleScrollProgress);
}

// --- Library & Book Handling ---
async function loadLibrary() {
  const books = await getAllBooks();
  booksList.innerHTML = '';

  if (!books || books.length === 0) {
    booksList.innerHTML = `
      <div style="text-align:center; padding: 40px 20px; color: var(--text-faint);">
        No books loaded yet. Tap "Open EPUB Book" above to load any German EPUB!
      </div>
    `;
    return;
  }

  books.forEach(b => {
    const card = document.createElement('div');
    card.className = 'book-card';
    card.innerHTML = `
      <div class="book-info">
        <h3>${escapeHtml(b.title)}</h3>
        <p>${escapeHtml(b.author || 'Unknown Author')}</p>
      </div>
      <div style="display:flex; align-items:center; gap:8px;">
        <button class="icon-btn delete-btn" title="Delete Book" style="color:var(--text-faint);">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    `;

    card.addEventListener('click', (e) => {
      if (e.target.closest('.delete-btn')) {
        e.stopPropagation();
        if (confirm(`Remove "${b.title}" from library?`)) {
          if (localStorage.getItem('kika_last_book_id') === b.id) {
            localStorage.removeItem('kika_last_book_id');
          }
          deleteBook(b.id).then(loadLibrary);
        }
        return;
      }
      openBook(b.id);
    });

    booksList.appendChild(card);
  });
}

async function handleEpubUpload(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  try {
    btnAddBook.innerHTML = '<span>⏳</span> Parsing Book...';
    btnAddBook.disabled = true;

    const arrayBuffer = await file.arrayBuffer();
    const bookData = await parseEpub(arrayBuffer);
    const bookId = 'book_' + Date.now();

    await saveBook(bookId, bookData.title, bookData.author, arrayBuffer);
    await saveParsedBook(bookId, bookData, PARSE_VERSION);
    await loadLibrary();
    await openBook(bookId, bookData);
  } catch (err) {
    alert('Failed to parse EPUB: ' + err.message);
    console.error(err);
  } finally {
    btnAddBook.innerHTML = `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 5v14M5 12h14"/>
      </svg>
      Open EPUB Book
    `;
    btnAddBook.disabled = false;
    epubInput.value = '';
  }
}

async function openBook(bookId, preParsedBook = null) {
  let parsed = preParsedBook;

  // Fast path: load cached parsed chapters (skips ZIP unzipping & DOMParser on startup)
  if (!parsed) {
    const cached = await getParsedBook(bookId);
    if (cached && cached.parseVersion === PARSE_VERSION && Array.isArray(cached.chapters)) {
      parsed = cached;
    }
  }

  // Fallback: unzip & parse once from raw EPUB, then cache it
  if (!parsed) {
    const record = await getBookData(bookId);
    if (!record || !record.data) {
      alert('Book data not found');
      return;
    }
    try {
      parsed = await parseEpub(record.data);
      saveParsedBook(bookId, parsed, PARSE_VERSION);
    } catch (err) {
      alert('Error loading book: ' + err.message);
      console.error(err);
      return;
    }
  }

  try {
    currentBook = parsed;
    currentBook.id = bookId;

    // Calculate total pages across entire book
    currentBook.chapterPageCounts = currentBook.chapters.map(ch =>
      Math.max(1, Math.ceil(ch.sentences.length / SENTENCES_PER_PAGE))
    );
    currentBook.totalBookPages = currentBook.chapterPageCounts.reduce((a, b) => a + b, 0);

    headerTitle.textContent = currentBook.title;
    btnChapters.style.display = 'flex';
    topNavArrows.style.display = 'flex';
    if (btnSearch) btnSearch.style.display = 'flex';
    if (btnReadPage) btnReadPage.style.display = 'flex';

    buildChapterMenu();

    const prog = await getProgress(bookId);
    currentChapterIndex = Math.min(prog.chapterIndex || 0, currentBook.chapters.length - 1);
    const chLen = currentBook.chapters[currentChapterIndex].sentences.length;
    const savedSent = Math.min(prog.sentenceIndex || 0, Math.max(0, chLen - 1));
    currentPageIndex = Math.floor(savedSent / SENTENCES_PER_PAGE);

    localStorage.setItem('kika_last_book_id', bookId);

    libraryView.style.display = 'none';
    readerView.style.display = 'block';

    // Arm temp bookmark auto-clear when reopening the book it belongs to
    bookmarkArmedToClear = Boolean(tempBookmark && tempBookmark.bookId === bookId);
    lastReaderScrollTop = 0;

    renderPage();

    // Restore exact sentence/line scroll position once layout settles
    restoreScrollPosition(savedSent, prog.scrollPct || 0);
  } catch (err) {
    alert('Error loading book: ' + err.message);
    console.error(err);
  }
}

function restoreScrollPosition(targetSentIdx, fallbackPct) {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (!currentBook) return;
      const targetEl = readerContent.querySelector(`.sentence-block[data-sent-idx="${targetSentIdx}"]`);
      const pageStart = currentPageIndex * SENTENCES_PER_PAGE;
      if (targetEl && targetSentIdx > pageStart) {
        const headerOffset = 62;
        const containerTop = readerView.getBoundingClientRect().top;
        const elTop = targetEl.getBoundingClientRect().top;
        const delta = elTop - containerTop - headerOffset;
        readerView.scrollTop = Math.max(0, readerView.scrollTop + delta);
      } else if (fallbackPct > 0) {
        const maxScroll = Math.max(0, readerView.scrollHeight - readerView.clientHeight);
        readerView.scrollTop = maxScroll * fallbackPct;
      } else {
        readerView.scrollTop = 0;
      }
      lastReaderScrollTop = readerView.scrollTop;
      updateProgressBar();
    });
  });
}

function showLibrary() {
  stopAutoReadPage();
  stopSpeech();
  closeDrawer();
  currentBook = null;
  readerView.style.display = 'none';
  libraryView.style.display = 'block';
  btnChapters.style.display = 'none';
  topNavArrows.style.display = 'none';
  if (btnSearch) btnSearch.style.display = 'none';
  if (btnReadPage) btnReadPage.style.display = 'none';
  headerTitle.textContent = 'Kika Reader';
  progressBar.style.width = '0%';
  loadLibrary();
}

function buildChapterMenu() {
  chaptersList.innerHTML = '';
  currentBook.chapters.forEach((ch, idx) => {
    const item = document.createElement('div');
    item.className = 'chapter-item' + (idx === currentChapterIndex ? ' active' : '');
    item.textContent = ch.title;
    item.addEventListener('click', () => {
      stopAutoReadPage();
      currentChapterIndex = idx;
      currentPageIndex = 0;
      renderPage();
      chapterModal.classList.remove('open');
      buildChapterMenu();
      readerView.scrollTop = 0;
      saveProgress(currentBook.id, currentChapterIndex, 0, 0);
    });
    chaptersList.appendChild(item);
  });
}

// --- Bite-sized Pagination Controller with Quiz Trigger ---
function nextPage() {
  if (!currentBook) return;
  const ch = currentBook.chapters[currentChapterIndex];
  const totalPagesInCh = currentBook.chapterPageCounts[currentChapterIndex];

  // 1. Sentences on the page currently being viewed
  const startIdx = currentPageIndex * SENTENCES_PER_PAGE;
  const endIdx = Math.min(startIdx + SENTENCES_PER_PAGE, ch.sentences.length);
  const currentPageSentences = ch.sentences.slice(startIdx, endIdx);

  // Check for yellow "learning" words on this page
  const pageWords = new Set();
  currentPageSentences.forEach(s => {
    tokenizeSentence(s).forEach(t => {
      if (t.type === 'word') pageWords.add(cleanToken(t.text).toLowerCase());
    });
  });

  const yellowOnPage = Object.values(wordTagsMap).filter(t =>
    t.status === 'learning' && pageWords.has(t.word)
  );

  // A. IF QUIZ FREQUENCY IS "EVERY PAGE":
  if (quizEnabled && quizFrequency === 'page' && yellowOnPage.length > 0) {
    pendingNextAction = () => executeAdvancePage();
    startMiniQuiz(yellowOnPage);
    return;
  }

  // B. IF QUIZ FREQUENCY IS "END OF CHAPTER":
  const isLastPageInCh = currentPageIndex >= totalPagesInCh - 1;
  if (quizEnabled && quizFrequency === 'chapter' && isLastPageInCh && currentChapterIndex < currentBook.chapters.length - 1) {
    const chapterWords = new Set();
    ch.sentences.forEach(s => {
      tokenizeSentence(s).forEach(t => {
        if (t.type === 'word') chapterWords.add(cleanToken(t.text).toLowerCase());
      });
    });
    const yellowInChapter = Object.values(wordTagsMap).filter(t =>
      t.status === 'learning' && chapterWords.has(t.word)
    );
    if (yellowInChapter.length > 0) {
      pendingNextAction = () => executeAdvancePage();
      startMiniQuiz(yellowInChapter);
      return;
    }
  }

  executeAdvancePage();
}

function executeAdvancePage() {
  stopAutoReadPage();
  const ch = currentBook.chapters[currentChapterIndex];
  const totalPagesInCh = currentBook.chapterPageCounts[currentChapterIndex];

  if (currentPageIndex < totalPagesInCh - 1) {
    currentPageIndex++;
    renderPage();
    readerView.scrollTop = 0;
    saveProgress(currentBook.id, currentChapterIndex, currentPageIndex * SENTENCES_PER_PAGE, 0);
  } else if (currentChapterIndex < currentBook.chapters.length - 1) {
    currentChapterIndex++;
    currentPageIndex = 0;
    renderPage();
    buildChapterMenu();
    readerView.scrollTop = 0;
    saveProgress(currentBook.id, currentChapterIndex, 0, 0);
  }
}

function prevPage() {
  if (!currentBook) return;
  stopAutoReadPage();

  if (currentPageIndex > 0) {
    currentPageIndex--;
    renderPage();
    readerView.scrollTop = 0;
    saveProgress(currentBook.id, currentChapterIndex, currentPageIndex * SENTENCES_PER_PAGE, 0);
  } else if (currentChapterIndex > 0) {
    currentChapterIndex--;
    const prevTotalPages = currentBook.chapterPageCounts[currentChapterIndex];
    currentPageIndex = prevTotalPages - 1;
    renderPage();
    buildChapterMenu();
    readerView.scrollTop = 0;
    saveProgress(currentBook.id, currentChapterIndex, currentPageIndex * SENTENCES_PER_PAGE, 0);
  }
}

// --- Mini Quiz Implementation ---
async function startMiniQuiz(wordsList) {
  quizCards = wordsList;
  quizCurrentIndex = 0;
  renderCurrentQuizCard();
  quizModal.classList.add('open');
}

async function renderCurrentQuizCard() {
  const card = quizCards[quizCurrentIndex];
  if (!card) {
    finishQuiz();
    return;
  }

  quizProgressText.textContent = `Review Marked Words (${quizCurrentIndex + 1} of ${quizCards.length})`;
  quizWord.textContent = card.original || card.word;

  let contextHtml = escapeHtml(card.contextSentence || '');
  if (contextHtml) {
    const regex = new RegExp(`\\b(${escapeHtml(card.original || card.word)})\\b`, 'gi');
    contextHtml = contextHtml.replace(regex, '<mark>$1</mark>');
    quizContext.innerHTML = `"${contextHtml}"`;
    quizContext.style.display = 'block';
  } else {
    quizContext.style.display = 'none';
  }

  quizAnswerArea.style.display = 'none';
  btnQuizReveal.style.display = 'block';
  quizNextActions.style.display = 'none';

  const tr = await translateWord(card.word);
  if (tr) {
    quizEnAnswer.textContent = tr.en.primary || '—';
    quizEnSyns.textContent = (tr.en.synonyms && tr.en.synonyms.length) ? `Synonyms: ${tr.en.synonyms.join(', ')}` : '';
    quizPlAnswer.textContent = tr.pl.primary || '—';
    quizPlSyns.textContent = (tr.pl.synonyms && tr.pl.synonyms.length) ? `Synonimy: ${tr.pl.synonyms.join(', ')}` : '';
  }
}

function revealQuizAnswer() {
  quizAnswerArea.style.display = 'flex';
  btnQuizReveal.style.display = 'none';
  quizNextActions.style.display = 'flex';
  btnQuizNext.textContent = (quizCurrentIndex >= quizCards.length - 1) ? 'Finish & Continue →' : 'Next Word →';
}

function advanceQuiz() {
  quizCurrentIndex++;
  if (quizCurrentIndex < quizCards.length) {
    renderCurrentQuizCard();
  } else {
    finishQuiz();
  }
}

function finishQuiz() {
  quizModal.classList.remove('open');
  if (pendingNextAction) {
    const action = pendingNextAction;
    pendingNextAction = null;
    action();
  }
}

// --- Rendering Reader Page (Shorter, comfortable page chunks) ---
function renderPage() {
  if (!currentBook || !currentBook.chapters[currentChapterIndex]) return;

  const ch = currentBook.chapters[currentChapterIndex];
  const totalPagesInCh = currentBook.chapterPageCounts[currentChapterIndex];
  currentPageIndex = Math.min(currentPageIndex, totalPagesInCh - 1);

  const frag = document.createDocumentFragment();

  // Chapter Header (shown on page 1 of chapter)
  if (currentPageIndex === 0) {
    const h = document.createElement('div');
    h.className = 'chapter-header';
    h.textContent = ch.title;
    frag.appendChild(h);
  }

  // Slice sentences for the current page
  const startIdx = currentPageIndex * SENTENCES_PER_PAGE;
  const endIdx = Math.min(startIdx + SENTENCES_PER_PAGE, ch.sentences.length);
  const pageSentences = ch.sentences.slice(startIdx, endIdx);

  pageSentences.forEach((sent, localIdx) => {
    const globalSentIdx = startIdx + localIdx;
    const sentBlock = document.createElement('div');
    sentBlock.className = 'sentence-block';
    sentBlock.dataset.sentIdx = globalSentIdx;

    if (
      tempBookmark &&
      tempBookmark.bookId === currentBook.id &&
      tempBookmark.chapterIndex === currentChapterIndex &&
      tempBookmark.sentIdx === globalSentIdx
    ) {
      sentBlock.classList.add('temp-bookmark');
    }

    const tokens = tokenizeSentence(sent);
    let wordCounter = 0;
    tokens.forEach(tok => {
      if (tok.type === 'word') {
        const span = document.createElement('span');
        span.className = 'word-token';
        const cleaned = cleanToken(tok.text).toLowerCase();
        span.dataset.word = cleaned;
        span.dataset.wordIdx = wordCounter++;
        span.textContent = tok.text;

        // Apply saved tags if present
        const tag = wordTagsMap[cleaned];
        if (tag) {
          if (tag.status === 'learned') span.classList.add('tag-learned');
          else if (tag.status === 'learning') span.classList.add('tag-learning');
        }

        sentBlock.appendChild(span);
      } else {
        sentBlock.appendChild(document.createTextNode(tok.text));
      }
    });

    // Expand full sentence button with clean bilingual translation icon
    const expandBtn = document.createElement('button');
    expandBtn.className = 'sentence-expand-btn';
    expandBtn.innerHTML = TRANSLATE_ICON_SVG;
    expandBtn.title = 'Translate Sentence';

    sentBlock.appendChild(expandBtn);
    frag.appendChild(sentBlock);
  });

  readerContent.innerHTML = '';
  readerContent.appendChild(frag);

  // Calculate Global Page across whole book (Page X of Y)
  let globalPage = 1;
  for (let i = 0; i < currentChapterIndex; i++) {
    globalPage += currentBook.chapterPageCounts[i] || 1;
  }
  globalPage += currentPageIndex;

  const isFirstPage = currentChapterIndex === 0 && currentPageIndex === 0;
  const isLastPage = (currentChapterIndex >= currentBook.chapters.length - 1) && (currentPageIndex >= totalPagesInCh - 1);

  btnPrevChapter.disabled = isFirstPage;
  btnNextChapter.disabled = isLastPage;
  btnTopPrev.disabled = isFirstPage;
  btnTopNext.disabled = isLastPage;

  pageIndicator.innerHTML = `
    <strong>Page ${globalPage} of ${currentBook.totalBookPages}</strong>
    <span>Chapter ${currentChapterIndex + 1}: ${escapeHtml(ch.title)}</span>
  `;

  updateProgressBar();
}

function toggleTempBookmark(sentIdx, sentBlock) {
  const isSame =
    tempBookmark &&
    tempBookmark.bookId === currentBook.id &&
    tempBookmark.chapterIndex === currentChapterIndex &&
    tempBookmark.sentIdx === sentIdx;

  document.querySelectorAll('.sentence-block.temp-bookmark').forEach(el => el.classList.remove('temp-bookmark'));

  if (isSame) {
    saveTempBookmark(null);
    bookmarkArmedToClear = false;
  } else {
    sentBlock.classList.add('temp-bookmark');
    saveTempBookmark({
      bookId: currentBook.id,
      chapterIndex: currentChapterIndex,
      pageIndex: currentPageIndex,
      sentIdx,
    });
    // Don't auto-clear until the app is reopened next time
    bookmarkArmedToClear = false;
    if (navigator.vibrate) navigator.vibrate(15);
  }
}

// --- Multi-Tap Word Handler (Single / Double / Triple) ---
function handleWordTap(rawWord, sentenceText, tokenEl, sentBlock) {
  tapCount++;
  clearTimeout(tapTimer);

  // Start prefetching on tap 1 so uncached words don't waste the multi-tap window
  if (tapCount === 1 && !getCachedWordSync(rawWord)) {
    translateWord(rawWord).catch(() => {});
  }

  tapTimer = setTimeout(() => {
    if (tapCount === 1) {
      // SINGLE TAP -> Open Word Translation
      openWordMode(rawWord, sentenceText, tokenEl, sentBlock);
    } else if (tapCount === 2) {
      // DOUBLE TAP -> When already tagged (yellow OR green), reverses to neutral!
      // When neutral -> tags as learned (cedar deep green)
      handleDoubleTap(rawWord, sentenceText);
    } else if (tapCount >= 3) {
      // TRIPLE TAP -> Tag as to-learn (warm amber yellow)
      handleTripleTap(rawWord, sentenceText);
    }
    tapCount = 0;
  }, 220);
}

// Double tap: ANY tagged word (yellow OR green) reverses to neutral!
async function handleDoubleTap(rawWord, sentenceText) {
  const word = cleanToken(rawWord).toLowerCase();
  if (!word) return;

  const current = wordTagsMap[word];
  if (current) {
    // Already yellow or green -> reverse to neutral!
    delete wordTagsMap[word];
    await deleteWordTag(word);
    updateWordDomTags(word, null);
  } else {
    // Neutral -> tag as learned (cedar deep green)
    await applyWordTag(word, rawWord, 'learned', sentenceText);
  }
}

// Triple tap: Tag as to-learn (warm amber yellow) or undo if already yellow
async function handleTripleTap(rawWord, sentenceText) {
  const word = cleanToken(rawWord).toLowerCase();
  if (!word) return;

  const current = wordTagsMap[word];
  if (current && current.status === 'learning') {
    // Already yellow -> reverse to neutral
    delete wordTagsMap[word];
    await deleteWordTag(word);
    updateWordDomTags(word, null);
  } else {
    // Neutral or green -> tag as learning (warm amber yellow)
    await applyWordTag(word, rawWord, 'learning', sentenceText);
  }
}

async function applyWordTag(word, rawWord, status, sentenceText) {
  const tagData = {
    word,
    original: cleanToken(rawWord),
    status,
    contextSentence: sentenceText,
    bookId: currentBook ? currentBook.id : '',
  };
  wordTagsMap[word] = tagData;
  await setWordTag(word, status, sentenceText, tagData.bookId);
  updateWordDomTags(word, status);
}

function updateWordDomTags(word, status) {
  const safe = (window.CSS && CSS.escape) ? CSS.escape(word) : word.replace(/"/g, '\\"');
  document.querySelectorAll(`.word-token[data-word="${safe}"]`).forEach(el => {
    el.classList.remove('tag-learned', 'tag-learning');
    if (status === 'learned') el.classList.add('tag-learned');
    else if (status === 'learning') el.classList.add('tag-learning');
  });
}

// --- Translation Drawer Modes ---

function fillWordDrawerResult(wordRes) {
  trEnPrimary.classList.remove('lang-loading');
  trPlPrimary.classList.remove('lang-loading');

  // 1. English Results (First)
  trEnPrimary.textContent = wordRes.en.primary || '[No translation]';
  trEnSynonyms.innerHTML = (wordRes.en.synonyms && wordRes.en.synonyms.length > 0)
    ? `<span>Synonyms:</span> ${wordRes.en.synonyms.join(', ')}`
    : '';
  renderCategories(wordRes.en.categories, trEnCategories);

  // 2. Polish Results (Second)
  trPlPrimary.textContent = wordRes.pl.primary || '[Brak tłumaczenia]';
  trPlSynonyms.innerHTML = (wordRes.pl.synonyms && wordRes.pl.synonyms.length > 0)
    ? `<span>Synonimy:</span> ${wordRes.pl.synonyms.join(', ')}`
    : '';
  renderCategories(wordRes.pl.categories, trPlCategories);

  if (wordRes.pos) {
    trPos.textContent = wordRes.pos;
    trPos.style.display = 'inline-block';
  }
}

// 1. Word Mode (Shows word, TTS, translate-sentence icon, X, German sentence context, English 1st, Polish 2nd)
async function openWordMode(rawWord, sentenceText, tokenEl, sentBlock) {
  const word = cleanToken(rawWord);
  if (!word) return;

  document.querySelectorAll('.word-token.selected, .word-token.phrase-selected').forEach(el => {
    el.classList.remove('selected', 'phrase-selected');
  });
  document.querySelectorAll('.sentence-block.active-sentence').forEach(el => el.classList.remove('active-sentence'));

  tokenEl.classList.add('selected');
  sentBlock.classList.add('active-sentence');

  activeWord = word;
  activeSentence = sentenceText;

  // Switch Drawer to Word Mode (flex so header pins and body scrolls inside fixed sheet)
  drawerWordMode.style.display = 'flex';
  drawerSentenceMode.style.display = 'none';
  const scrollBody = drawerWordMode.querySelector('.drawer-scroll-body');
  if (scrollBody) scrollBody.scrollTop = 0;

  trWord.textContent = word;
  trPos.style.display = 'none';

  // Show full German sentence inside drawer with the tapped word highlighted (untranslated)
  if (trContextSentence) {
    if (sentenceText) {
      const escapedSent = escapeHtml(sentenceText);
      const escapedWord = escapeHtml(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(?<![\\p{L}])(${escapedWord})(?![\\p{L}])`, 'giu');
      trContextSentence.innerHTML = escapedSent.replace(regex, '<mark>$1</mark>');
      trContextSentence.style.display = 'block';
    } else {
      trContextSentence.style.display = 'none';
    }
  }

  // Fast path: synchronous RAM cache hit populates DOM BEFORE frame 0 of the slide!
  const ramHit = getCachedWordSync(word);
  if (ramHit) {
    fillWordDrawerResult(ramHit);
    openDrawer();
    return;
  }

  // Uncached: lightweight placeholder while in-flight request finishes
  trEnPrimary.textContent = '…';
  trEnPrimary.classList.add('lang-loading');
  trEnSynonyms.textContent = '';
  trEnCategories.innerHTML = '';

  trPlPrimary.textContent = '…';
  trPlPrimary.classList.add('lang-loading');
  trPlSynonyms.textContent = '';
  trPlCategories.innerHTML = '';

  const wordPromise = translateWord(word);
  openDrawer();

  try {
    const wordRes = await wordPromise;
    if (wordRes && activeWord === word) {
      fillWordDrawerResult(wordRes);
    }
  } catch (err) {
    trEnPrimary.classList.remove('lang-loading');
    trPlPrimary.classList.remove('lang-loading');
    trEnPrimary.textContent = '[Connection error]';
    trPlPrimary.textContent = '[Błąd połączenia]';
  }
}

// 2. Sentence / Phrase Mode (ONLY displays the sentence or selected phrase translation)
async function openSentenceMode(sentenceText, sentBlock = null, label = 'Sentence Context') {
  if (label === 'Sentence Context') {
    document.querySelectorAll('.word-token.selected, .word-token.phrase-selected').forEach(el => {
      el.classList.remove('selected', 'phrase-selected');
    });
  }
  document.querySelectorAll('.sentence-block.active-sentence').forEach(el => el.classList.remove('active-sentence'));
  if (sentBlock) sentBlock.classList.add('active-sentence');

  activeWord = '';
  activeSentence = sentenceText;

  // Switch Drawer to Sentence/Phrase Mode
  drawerWordMode.style.display = 'none';
  drawerSentenceMode.style.display = 'flex';
  const scrollBody = drawerSentenceMode.querySelector('.drawer-scroll-body');
  if (scrollBody) scrollBody.scrollTop = 0;
  if (sentModeLabel) sentModeLabel.textContent = label;

  sentOrigText.textContent = `"${sentenceText}"`;

  // Fast path: synchronous RAM cache hit populates DOM BEFORE frame 0 of the slide!
  const ramHit = getCachedSentenceSync(sentenceText);
  if (ramHit) {
    sentEnText.classList.remove('lang-loading');
    sentPlText.classList.remove('lang-loading');
    sentEnText.textContent = ramHit.en;
    sentPlText.textContent = ramHit.pl;
    openDrawer();
    return;
  }

  sentEnText.textContent = '…';
  sentEnText.classList.add('lang-loading');
  sentPlText.textContent = '…';
  sentPlText.classList.add('lang-loading');

  const sentPromise = translateSentence(sentenceText);
  openDrawer();

  try {
    const sentRes = await sentPromise;
    if (sentRes && activeSentence === sentenceText) {
      sentEnText.classList.remove('lang-loading');
      sentPlText.classList.remove('lang-loading');
      sentEnText.textContent = sentRes.en;
      sentPlText.textContent = sentRes.pl;
    }
  } catch (err) {
    sentEnText.classList.remove('lang-loading');
    sentPlText.classList.remove('lang-loading');
    sentEnText.textContent = '[Sentence error]';
    sentPlText.textContent = '[Błąd zdania]';
  }
}

function renderCategories(categories, containerEl) {
  if (!containerEl) return;
  containerEl.innerHTML = '';
  if (!categories || !categories.length) return;

  categories.forEach(cat => {
    const row = document.createElement('div');
    row.className = 'pos-group';
    row.innerHTML = `
      <span class="pos-tag">${escapeHtml(cat.pos)}</span>
      <span class="pos-synonyms-list">${escapeHtml(cat.synonyms.join(', '))}</span>
    `;
    containerEl.appendChild(row);
  });
}

let drawerDismissTimer = null;

function resetDrawerToHidden() {
  drawer.classList.add('dragging');
  drawer.classList.remove('open', 'wave-out-left', 'wave-out-right');
  drawer.style.transform = '';
  drawer.style.opacity = '';
  drawer.setAttribute('aria-hidden', 'true');
  void drawer.offsetHeight;
  drawer.classList.remove('dragging');
}

function openDrawer() {
  clearTimeout(drawerDismissTimer);
  if (drawer.classList.contains('wave-out-left') || drawer.classList.contains('wave-out-right')) {
    resetDrawerToHidden();
  }
  drawer.classList.remove('dragging');
  drawer.style.transform = '';
  drawer.style.opacity = '';
  drawer.setAttribute('aria-hidden', 'false');
  drawer.classList.add('open');
}

function clearReaderSelections() {
  document.querySelectorAll('.word-token.selected, .word-token.phrase-selected').forEach(el => {
    el.classList.remove('selected', 'phrase-selected');
  });
  document.querySelectorAll('.sentence-block.active-sentence').forEach(el => {
    el.classList.remove('active-sentence');
  });
}

function closeDrawer() {
  clearTimeout(drawerDismissTimer);
  drawer.classList.remove('open', 'dragging', 'wave-out-left', 'wave-out-right');
  drawer.style.transform = '';
  drawer.style.opacity = '';
  drawer.setAttribute('aria-hidden', 'true');
  clearReaderSelections();
}

function waveCloseDrawer(direction) {
  clearTimeout(drawerDismissTimer);
  drawer.classList.remove('dragging');
  drawer.style.transform = '';
  drawer.style.opacity = '';
  drawer.classList.add(direction < 0 ? 'wave-out-left' : 'wave-out-right');
  clearReaderSelections();

  drawerDismissTimer = setTimeout(() => {
    resetDrawerToHidden();
  }, 210);
}

// GPU-only flick-to-side diagonal wave dismiss + swipe down
function setupDrawerSwipeDismiss() {
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let mode = null; // null | 'horizontal' | 'vertical'
  let active = false;
  let startedInHeader = false;

  function getActiveScrollTop() {
    const pane = drawerSentenceMode.style.display === 'flex' ? drawerSentenceMode : drawerWordMode;
    const body = pane ? pane.querySelector('.drawer-scroll-body') : null;
    return body ? body.scrollTop : 0;
  }

  function onStart(clientX, clientY, target) {
    if (!drawer.classList.contains('open')) return;
    if (target.closest('button')) return;
    startX = clientX;
    startY = clientY;
    startTime = performance.now();
    startedInHeader = Boolean(target.closest('.drawer-header'));
    mode = null;
    active = true;
  }

  function onMove(clientX, clientY, e) {
    if (!active) return;
    const dx = clientX - startX;
    const dy = clientY - startY;

    if (!mode) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dx) >= Math.abs(dy) * 0.85) {
        mode = 'horizontal';
        drawer.classList.add('dragging');
      } else if (dy > 8 && (startedInHeader || getActiveScrollTop() <= 0)) {
        mode = 'vertical';
        drawer.classList.add('dragging');
      } else {
        active = false;
        return;
      }
    }

    if (mode === 'horizontal') {
      if (e && e.cancelable) e.preventDefault();
      const waveY = Math.abs(dx) * 0.24 + Math.max(0, dy * 0.35);
      const rot = Math.max(-10, Math.min(10, dx * 0.032));
      const fade = Math.max(0.25, 1 - Math.abs(dx) / 360);
      drawer.style.transform = `translate3d(${dx}px, ${waveY}px, 0) rotate(${rot}deg)`;
      drawer.style.opacity = String(fade);
    } else if (mode === 'vertical' && dy > 0) {
      if (e && e.cancelable) e.preventDefault();
      const fade = Math.max(0.35, 1 - dy / 320);
      drawer.style.transform = `translate3d(0, ${dy}px, 0)`;
      drawer.style.opacity = String(fade);
    }
  }

  function onEnd(clientX, clientY) {
    if (!active) return;
    active = false;
    const dx = clientX - startX;
    const dy = clientY - startY;
    const dt = Math.max(1, performance.now() - startTime);
    const vx = Math.abs(dx) / dt;
    const vy = dy / dt;

    if (mode === 'horizontal' && (Math.abs(dx) > 65 || vx > 0.38)) {
      waveCloseDrawer(dx < 0 ? -1 : 1);
    } else if (mode === 'vertical' && (dy > 60 || vy > 0.42)) {
      closeDrawer();
    } else if (mode) {
      drawer.classList.remove('dragging');
      drawer.style.transform = '';
      drawer.style.opacity = '';
    }
    mode = null;
  }

  drawer.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    onStart(t.clientX, t.clientY, e.target);
  }, { passive: true });
  drawer.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    onMove(t.clientX, t.clientY, e);
  }, { passive: false });
  drawer.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0];
    onEnd(t.clientX, t.clientY);
  }, { passive: true });

  // Pointer fallback for PC mouse testing
  drawer.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    onStart(e.clientX, e.clientY, e.target);
  });
  window.addEventListener('mousemove', (e) => {
    if (active) onMove(e.clientX, e.clientY, e);
  });
  window.addEventListener('mouseup', (e) => {
    if (active) onEnd(e.clientX, e.clientY);
  });
}

// Hold a word briefly (220ms) and drag across words to translate a phrase
let suppressNextClick = false;

function setupPhraseSelection() {
  const HOLD_MS = 220;
  let holdTimer = null;
  let startX = 0;
  let startY = 0;
  let selecting = false;
  let anchorSentBlock = null;
  let anchorWordIdx = -1;
  let currentEndIdx = -1;

  function highlightRange(sentBlock, idxA, idxB) {
    const lo = Math.min(idxA, idxB);
    const hi = Math.max(idxA, idxB);
    sentBlock.querySelectorAll('.word-token').forEach(el => {
      const wi = Number(el.dataset.wordIdx);
      el.classList.toggle('phrase-selected', wi >= lo && wi <= hi);
    });
  }

  function extractPhrase(sentBlock, idxA, idxB) {
    const lo = Math.min(idxA, idxB);
    const hi = Math.max(idxA, idxB);
    const words = Array.from(sentBlock.querySelectorAll('.word-token'));
    const startEl = words.find(el => Number(el.dataset.wordIdx) === lo);
    const endEl = words.find(el => Number(el.dataset.wordIdx) === hi);
    if (!startEl || !endEl) return '';

    const range = document.createRange();
    range.setStartBefore(startEl);
    range.setEndAfter(endEl);
    return range.toString().replace(/\s+/g, ' ').trim();
  }

  function cancelHold() {
    clearTimeout(holdTimer);
    holdTimer = null;
  }

  function startTracking(clientX, clientY, target) {
    const tokenEl = target.closest('.word-token');
    if (!tokenEl) return;
    const sentBlock = tokenEl.closest('.sentence-block');
    if (!sentBlock) return;

    startX = clientX;
    startY = clientY;
    anchorSentBlock = sentBlock;
    anchorWordIdx = Number(tokenEl.dataset.wordIdx);
    currentEndIdx = anchorWordIdx;

    cancelHold();
    holdTimer = setTimeout(() => {
      selecting = true;
      suppressNextClick = true;
      clearTimeout(tapTimer);
      tapCount = 0;
      clearReaderSelections();
      readerView.classList.add('selecting-phrase');
      highlightRange(anchorSentBlock, anchorWordIdx, anchorWordIdx);
      if (navigator.vibrate) navigator.vibrate(15);
    }, HOLD_MS);
  }

  function moveTracking(clientX, clientY, e) {
    if (!selecting) {
      if (holdTimer && (Math.abs(clientX - startX) > 10 || Math.abs(clientY - startY) > 10)) {
        cancelHold();
      }
      return;
    }

    if (e && e.cancelable) e.preventDefault();
    const hit = document.elementFromPoint(clientX, clientY);
    const tokenEl = hit && hit.closest ? hit.closest('.word-token') : null;
    if (!tokenEl || tokenEl.closest('.sentence-block') !== anchorSentBlock) return;

    const newIdx = Number(tokenEl.dataset.wordIdx);
    if (newIdx !== currentEndIdx) {
      currentEndIdx = newIdx;
      highlightRange(anchorSentBlock, anchorWordIdx, currentEndIdx);
    }
  }

  function endTracking() {
    cancelHold();
    if (!selecting) return;
    selecting = false;
    readerView.classList.remove('selecting-phrase');

    const sentIdx = Number(anchorSentBlock.dataset.sentIdx);
    const ch = currentBook && currentBook.chapters[currentChapterIndex];
    const fullSentence = (ch && ch.sentences[sentIdx]) ? ch.sentences[sentIdx] : '';

    if (anchorWordIdx === currentEndIdx) {
      const singleEl = anchorSentBlock.querySelector(`.word-token[data-word-idx="${anchorWordIdx}"]`);
      if (singleEl) openWordMode(singleEl.textContent, fullSentence, singleEl, anchorSentBlock);
    } else {
      const phrase = extractPhrase(anchorSentBlock, anchorWordIdx, currentEndIdx);
      if (phrase) {
        openSentenceMode(phrase, anchorSentBlock, 'Selected Phrase');
      }
    }

    // Reset trailing click guard shortly after touchend
    setTimeout(() => { suppressNextClick = false; }, 350);
  }

  readerContent.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    startTracking(t.clientX, t.clientY, e.target);
  }, { passive: true });
  readerContent.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    moveTracking(t.clientX, t.clientY, e);
  }, { passive: false });
  readerContent.addEventListener('touchend', endTracking, { passive: true });
  readerContent.addEventListener('touchcancel', endTracking, { passive: true });

  // Pointer/mouse support on PC
  readerContent.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    startTracking(e.clientX, e.clientY, e.target);
  });
  window.addEventListener('mousemove', (e) => {
    if (selecting || holdTimer) moveTracking(e.clientX, e.clientY, e);
  });
  window.addEventListener('mouseup', () => {
    if (selecting || holdTimer) endTracking();
  });
}

// --- Reading Progress (exact first visible sentence + scrollPct) ---
function handleScrollProgress() {
  if (!currentBook) return;
  const maxScroll = Math.max(0, readerView.scrollHeight - readerView.clientHeight);
  const scrollPct = maxScroll > 0 ? readerView.scrollTop / maxScroll : 0;

  let topSentIdx = currentPageIndex * SENTENCES_PER_PAGE;
  const headerOffset = 62;
  const cutoffY = readerView.getBoundingClientRect().top + headerOffset;
  const blocks = readerContent.querySelectorAll('.sentence-block');
  for (const b of blocks) {
    const rect = b.getBoundingClientRect();
    if (rect.bottom > cutoffY + 4) {
      topSentIdx = Number(b.dataset.sentIdx);
      break;
    }
  }

  updateProgressBar();
  saveProgress(currentBook.id, currentChapterIndex, topSentIdx, scrollPct);
}

function updateProgressBar() {
  if (!currentBook || !currentBook.totalBookPages) return;

  let globalPage = 1;
  for (let i = 0; i < currentChapterIndex; i++) {
    globalPage += currentBook.chapterPageCounts[i] || 1;
  }
  globalPage += currentPageIndex;

  const overall = ((globalPage - 1) / currentBook.totalBookPages) * 100;
  progressBar.style.width = Math.min(100, Math.max(0, overall)) + '%';
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// --- Settings, Font Size, TTS Speed, Highlight Colors & Backup ---
function applySavedPreferences() {
  const learnedColor = localStorage.getItem('kika_color_learned');
  const learningColor = localStorage.getItem('kika_color_learning');
  if (learnedColor) {
    document.documentElement.style.setProperty('--color-tag-learned', learnedColor);
    if (pickerColorLearned) pickerColorLearned.value = learnedColor;
  }
  if (learningColor) {
    document.documentElement.style.setProperty('--color-tag-learning', learningColor);
    if (pickerColorLearning) pickerColorLearning.value = learningColor;
  }

  const savedSize = Number(localStorage.getItem('kika_font_size')) || 18;
  applyFontSize(savedSize);

  const savedRate = getSpeechRate();
  updateTtsRateUI(savedRate);
}

function applyFontSize(px) {
  const size = Math.max(14, Math.min(28, Number(px) || 18));
  readerContent.style.fontSize = `${size}px`;
  localStorage.setItem('kika_font_size', String(size));
  const label = size <= 15 ? 'Small' : size <= 18 ? 'Medium' : size <= 21 ? 'Large' : 'XL';
  if (lblFontSize) lblFontSize.textContent = `${label} (${size}px)`;
  if (fontSizeGroup) {
    fontSizeGroup.querySelectorAll('.pill-btn').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.size) === size);
    });
  }
}

function updateTtsRateUI(rate) {
  const r = Number(rate) || 0.95;
  const label = r <= 0.78 ? 'Slow' : r <= 0.88 ? 'Relaxed' : r <= 1.0 ? 'Natural' : 'Fast';
  if (lblTtsSpeed) lblTtsSpeed.textContent = `${r.toFixed(2).replace(/0$/, '')}x (${label})`;
  if (ttsSpeedGroup) {
    ttsSpeedGroup.querySelectorAll('.pill-btn').forEach(btn => {
      btn.classList.toggle('active', Math.abs(Number(btn.dataset.rate) - r) < 0.02);
    });
  }
}

function setTagColor(kind, hex) {
  const cssVar = kind === 'learned' ? '--color-tag-learned' : '--color-tag-learning';
  const key = kind === 'learned' ? 'kika_color_learned' : 'kika_color_learning';
  const picker = kind === 'learned' ? pickerColorLearned : pickerColorLearning;
  const row = kind === 'learned' ? swatchesLearned : swatchesLearning;

  document.documentElement.style.setProperty(cssVar, hex);
  localStorage.setItem(key, hex);
  if (picker) picker.value = hex;
  if (row) {
    row.querySelectorAll('.swatch-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.color.toLowerCase() === hex.toLowerCase());
    });
  }
}

function wireSettingsEvents() {
  if (btnSettings) btnSettings.addEventListener('click', () => settingsModal.classList.add('open'));
  if (btnCloseSettings) btnCloseSettings.addEventListener('click', () => settingsModal.classList.remove('open'));
  if (btnDoneSettings) btnDoneSettings.addEventListener('click', () => settingsModal.classList.remove('open'));
  if (settingsModal) {
    settingsModal.addEventListener('click', (e) => {
      if (e.target === settingsModal) settingsModal.classList.remove('open');
    });
  }

  if (pickerColorLearned) {
    pickerColorLearned.addEventListener('input', (e) => setTagColor('learned', e.target.value));
  }
  if (pickerColorLearning) {
    pickerColorLearning.addEventListener('input', (e) => setTagColor('learning', e.target.value));
  }
  if (swatchesLearned) {
    swatchesLearned.addEventListener('click', (e) => {
      const btn = e.target.closest('.swatch-btn');
      if (btn) setTagColor('learned', btn.dataset.color);
    });
  }
  if (swatchesLearning) {
    swatchesLearning.addEventListener('click', (e) => {
      const btn = e.target.closest('.swatch-btn');
      if (btn) setTagColor('learning', btn.dataset.color);
    });
  }

  if (fontSizeGroup) {
    fontSizeGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('.pill-btn');
      if (btn) applyFontSize(Number(btn.dataset.size));
    });
  }
  if (ttsSpeedGroup) {
    ttsSpeedGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('.pill-btn');
      if (btn) {
        const rate = Number(btn.dataset.rate);
        setSpeechRate(rate);
        updateTtsRateUI(rate);
      }
    });
  }

  if (btnExportBackup) btnExportBackup.addEventListener('click', handleExportBackup);
  if (btnImportBackup && importBackupInput) {
    btnImportBackup.addEventListener('click', () => importBackupInput.click());
    importBackupInput.addEventListener('change', handleImportBackup);
  }
}

async function handleExportBackup() {
  try {
    if (backupStatus) backupStatus.textContent = 'Preparing backup...';
    const data = await exportBackupData();
    if (!data) throw new Error('Database unavailable');
    data.settings = {
      theme: localStorage.getItem('kika_theme'),
      quizEnabled: localStorage.getItem('kika_quiz_enabled'),
      quizFreq: localStorage.getItem('kika_quiz_freq'),
      fontSize: localStorage.getItem('kika_font_size'),
      ttsRate: localStorage.getItem('kika_tts_rate'),
      colorLearned: localStorage.getItem('kika_color_learned'),
      colorLearning: localStorage.getItem('kika_color_learning'),
    };
    const json = JSON.stringify(data);
    const fileName = `kika-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const blob = new Blob([json], { type: 'application/json' });

    // Use native Android share sheet when available so saving to Drive/Files works cleanly
    const file = typeof File !== 'undefined' ? new File([blob], fileName, { type: 'application/json' }) : null;
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Kika Reader Backup' });
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    if (backupStatus) {
      backupStatus.textContent = `Exported ${data.word_tags.length} word tags, ${data.word_cache.length} cached words.`;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    if (backupStatus) backupStatus.textContent = `Export failed: ${err.message}`;
  }
}

async function handleImportBackup(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const payload = JSON.parse(text);
    await importBackupData(payload);

    if (payload.settings) {
      const s = payload.settings;
      if (s.theme) applyTheme(s.theme);
      if (s.quizEnabled != null) {
        quizEnabled = s.quizEnabled !== 'false';
        localStorage.setItem('kika_quiz_enabled', String(quizEnabled));
        chkQuizEnabled.checked = quizEnabled;
      }
      if (s.quizFreq) setQuizFrequency(s.quizFreq);
      if (s.fontSize) applyFontSize(Number(s.fontSize));
      if (s.ttsRate) {
        setSpeechRate(Number(s.ttsRate));
        updateTtsRateUI(Number(s.ttsRate));
      }
      if (s.colorLearned) setTagColor('learned', s.colorLearned);
      if (s.colorLearning) setTagColor('learning', s.colorLearning);
    }

    wordTagsMap = await getAllWordTags();
    await warmTranslationCaches();
    if (currentBook) renderPage();
    if (backupStatus) {
      const tagCount = Array.isArray(payload.word_tags) ? payload.word_tags.length : 0;
      backupStatus.textContent = `Imported ${tagCount} word tags successfully.`;
    }
  } catch (err) {
    if (backupStatus) backupStatus.textContent = `Import failed: ${err.message}`;
  } finally {
    importBackupInput.value = '';
  }
}

// --- Go to Page (Global Page Slider) ---
function getCurrentGlobalPage() {
  if (!currentBook) return 1;
  let globalPage = 1;
  for (let i = 0; i < currentChapterIndex; i++) {
    globalPage += currentBook.chapterPageCounts[i] || 1;
  }
  return globalPage + currentPageIndex;
}

function resolveGlobalPage(globalPage) {
  let rem = Math.max(1, Math.min(currentBook.totalBookPages, globalPage));
  for (let i = 0; i < currentBook.chapters.length; i++) {
    const count = currentBook.chapterPageCounts[i] || 1;
    if (rem <= count) {
      return { chapterIndex: i, pageIndex: rem - 1 };
    }
    rem -= count;
  }
  const lastCh = currentBook.chapters.length - 1;
  return { chapterIndex: lastCh, pageIndex: Math.max(0, currentBook.chapterPageCounts[lastCh] - 1) };
}

function updateJumpPreview(globalPage) {
  if (!currentBook) return;
  const { chapterIndex } = resolveGlobalPage(globalPage);
  const ch = currentBook.chapters[chapterIndex];
  if (jumpPreviewPage) jumpPreviewPage.textContent = `Page ${globalPage} of ${currentBook.totalBookPages}`;
  if (jumpPreviewChapter) jumpPreviewChapter.textContent = `Chapter ${chapterIndex + 1}: ${ch ? ch.title : ''}`;
}

function openJumpPageModal() {
  if (!currentBook) return;
  const gp = getCurrentGlobalPage();
  jumpSlider.min = 1;
  jumpSlider.max = currentBook.totalBookPages;
  jumpSlider.value = gp;
  jumpInputNumber.min = 1;
  jumpInputNumber.max = currentBook.totalBookPages;
  jumpInputNumber.value = gp;
  updateJumpPreview(gp);
  jumpPageModal.classList.add('open');
}

function jumpToGlobalPage(globalPage) {
  if (!currentBook) return;
  stopAutoReadPage();
  const { chapterIndex, pageIndex } = resolveGlobalPage(globalPage);
  currentChapterIndex = chapterIndex;
  currentPageIndex = pageIndex;
  renderPage();
  buildChapterMenu();
  readerView.scrollTop = 0;
  saveProgress(currentBook.id, currentChapterIndex, currentPageIndex * SENTENCES_PER_PAGE, 0);
}

// --- In-Book Search (instant across cached chapters) ---
function openSearchModal() {
  if (!currentBook) return;
  searchModal.classList.add('open');
  setTimeout(() => searchInput && searchInput.focus(), 80);
}

function runBookSearch() {
  if (!currentBook || !searchInput) return;
  const query = searchInput.value.trim();
  searchResultsList.innerHTML = '';
  if (!query || query.length < 2) {
    searchStatus.textContent = 'Enter at least 2 characters.';
    return;
  }

  const qLower = query.toLowerCase();
  const safePattern = escapeHtml(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hlRegex = new RegExp(`(${safePattern})`, 'gi');
  const matches = [];
  let pagesBefore = 0;
  const MAX_RESULTS = 60;

  for (let ci = 0; ci < currentBook.chapters.length && matches.length < MAX_RESULTS; ci++) {
    const ch = currentBook.chapters[ci];
    for (let si = 0; si < ch.sentences.length && matches.length < MAX_RESULTS; si++) {
      const sent = ch.sentences[si];
      if (sent.toLowerCase().includes(qLower)) {
        const pi = Math.floor(si / SENTENCES_PER_PAGE);
        matches.push({
          chapterIndex: ci,
          pageIndex: pi,
          sentIdx: si,
          globalPage: pagesBefore + pi + 1,
          chapterTitle: ch.title,
          sent,
        });
      }
    }
    pagesBefore += currentBook.chapterPageCounts[ci] || 1;
  }

  if (matches.length === 0) {
    searchStatus.textContent = `No matches found for "${query}".`;
    return;
  }

  searchStatus.textContent = matches.length >= MAX_RESULTS
    ? `Showing first ${MAX_RESULTS} matches:`
    : `${matches.length} match${matches.length === 1 ? '' : 'es'} found:`;

  const frag = document.createDocumentFragment();
  matches.forEach(m => {
    const item = document.createElement('div');
    item.className = 'search-result-item';
    const snippet = escapeHtml(m.sent).replace(hlRegex, '<mark>$1</mark>');
    item.innerHTML = `
      <div class="search-result-meta">Page ${m.globalPage} • ${escapeHtml(m.chapterTitle)}</div>
      <div class="search-result-snippet">${snippet}</div>
    `;
    item.addEventListener('click', () => {
      searchModal.classList.remove('open');
      stopAutoReadPage();
      currentChapterIndex = m.chapterIndex;
      currentPageIndex = m.pageIndex;
      renderPage();
      buildChapterMenu();
      restoreScrollPosition(m.sentIdx, 0);
      const targetEl = readerContent.querySelector(`.sentence-block[data-sent-idx="${m.sentIdx}"]`);
      if (targetEl) {
        targetEl.classList.add('active-sentence');
        setTimeout(() => targetEl.classList.remove('active-sentence'), 2200);
      }
      saveProgress(currentBook.id, currentChapterIndex, m.sentIdx, 0);
    });
    frag.appendChild(item);
  });
  searchResultsList.appendChild(frag);
}

// --- Auto-Read Current Page Aloud ---
function setAutoReadIcon(playing) {
  if (!btnReadPage || !readPageIcon) return;
  btnReadPage.classList.toggle('active-toggle', playing);
  readPageIcon.innerHTML = playing
    ? '<rect x="6" y="6" width="12" height="12" rx="2"/>'
    : '<polygon points="5 3 19 12 5 21 5 3"/>';
  btnReadPage.title = playing ? 'Stop reading aloud' : 'Read page aloud';
}

function stopAutoReadPage() {
  if (!isAutoReading) return;
  isAutoReading = false;
  autoReadToken++;
  setAutoReadIcon(false);
  document.querySelectorAll('.sentence-block.reading-sentence').forEach(el => el.classList.remove('reading-sentence'));
  stopSpeech();
}

async function toggleAutoReadPage() {
  if (isAutoReading) {
    stopAutoReadPage();
    return;
  }
  if (!currentBook) return;

  const ch = currentBook.chapters[currentChapterIndex];
  if (!ch) return;

  const startIdx = currentPageIndex * SENTENCES_PER_PAGE;
  const endIdx = Math.min(startIdx + SENTENCES_PER_PAGE, ch.sentences.length);
  if (startIdx >= endIdx) return;

  isAutoReading = true;
  const myToken = ++autoReadToken;
  setAutoReadIcon(true);

  for (let si = startIdx; si < endIdx; si++) {
    if (!isAutoReading || myToken !== autoReadToken) break;
    document.querySelectorAll('.sentence-block.reading-sentence').forEach(el => el.classList.remove('reading-sentence'));
    const el = readerContent.querySelector(`.sentence-block[data-sent-idx="${si}"]`);
    if (el) {
      el.classList.add('reading-sentence');
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    await speakGerman(ch.sentences[si]);
  }

  if (myToken === autoReadToken) {
    isAutoReading = false;
    setAutoReadIcon(false);
    document.querySelectorAll('.sentence-block.reading-sentence').forEach(el => el.classList.remove('reading-sentence'));
  }
}

// Android swipe-back / hardware back button handler (called from MainActivity.java)
window.__kikaHandleBack = () => {
  if (drawer.classList.contains('open')) {
    closeDrawer();
    return true;
  }
  if (searchModal && searchModal.classList.contains('open')) {
    searchModal.classList.remove('open');
    return true;
  }
  if (settingsModal && settingsModal.classList.contains('open')) {
    settingsModal.classList.remove('open');
    return true;
  }
  if (jumpPageModal && jumpPageModal.classList.contains('open')) {
    jumpPageModal.classList.remove('open');
    return true;
  }
  if (chapterModal && chapterModal.classList.contains('open')) {
    chapterModal.classList.remove('open');
    return true;
  }
  return false;
};

// Start
init();
