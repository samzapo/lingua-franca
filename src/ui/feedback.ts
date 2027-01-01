import { ICONS } from './icons';

export const FEEDBACK_EMAIL = 'samzapo+lf@gmail.com';
const MODAL_ID = 'feedback-modal-backdrop';
const MAX_ERRORS = 8;

type FeedbackKind = 'bug' | 'feature';

export interface FeedbackContextData {
  appVersion: string;
  buildId: string;
  platform: string;
  activeLanguage: string | null;
  installedLanguages: string[];
  bookLoaded: boolean;
  bookFormat?: string;
  chapterIndex?: number;
  chapterCount?: number;
  bookPercent: number;
  neuralMode: boolean;
  layout: string;
  theme: string;
}

export interface FeedbackModalOptions {
  defaultKind?: FeedbackKind;
  getContext: () => FeedbackContextData;
  onClose?: () => void;
}

interface CapturedError {
  time: string;
  message: string;
}

const recentErrors: CapturedError[] = [];
let errorCaptureInstalled = false;
let activeOnClose: (() => void) | null = null;
let activeScreenshotUrl: string | null = null;

function pushError(raw: string): void {
  const msg = raw.replace(/\s+/g, ' ').trim().slice(0, 240);
  if (!msg) return;
  recentErrors.push({
    time: new Date().toISOString().slice(11, 19) + 'Z',
    message: msg,
  });
  if (recentErrors.length > MAX_ERRORS) {
    recentErrors.splice(0, recentErrors.length - MAX_ERRORS);
  }
}

export function installErrorCapture(): void {
  if (errorCaptureInstalled || typeof window === 'undefined') return;
  errorCaptureInstalled = true;

  window.addEventListener('error', (ev) => {
    const loc = ev.filename ? ` (${ev.filename.split('/').pop()}:${ev.lineno})` : '';
    pushError(`${ev.message || 'Runtime error'}${loc}`);
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason;
    const msg = reason instanceof Error ? reason.message : String(reason ?? 'Unhandled promise rejection');
    pushError(`Promise rejection: ${msg}`);
  });
}

export function isFeedbackModalOpen(): boolean {
  return Boolean(document.getElementById(MODAL_ID));
}

function revokePreviewUrl(): void {
  if (activeScreenshotUrl) {
    try {
      URL.revokeObjectURL(activeScreenshotUrl);
    } catch {
      // Ignore revoke errors
    }
    activeScreenshotUrl = null;
  }
}

export function closeFeedbackModal(): void {
  revokePreviewUrl();
  const el = document.getElementById(MODAL_ID);
  if (el) el.remove();
  if (activeOnClose) {
    const cb = activeOnClose;
    activeOnClose = null;
    cb();
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function buildContextSummary(ctx: FeedbackContextData, kind: FeedbackKind): string {
  const payload: Record<string, unknown> = {
    version: ctx.appVersion,
    build: ctx.buildId,
    platform: ctx.platform,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    activeLanguage: ctx.activeLanguage ?? 'none',
    installedLanguages: ctx.installedLanguages,
    bookLoaded: ctx.bookLoaded,
    ...(ctx.bookLoaded
      ? {
          bookFormat: ctx.bookFormat,
          chapter: `${(ctx.chapterIndex ?? 0) + 1}/${ctx.chapterCount ?? 0}`,
        }
      : {}),
    coveragePct: ctx.bookPercent,
    neuralMode: ctx.neuralMode,
    layout: ctx.layout,
    theme: ctx.theme,
  };
  if (kind === 'bug' && recentErrors.length > 0) {
    payload.recentErrors = recentErrors;
  }
  return JSON.stringify(payload, null, 2);
}

function buildReportText(
  kind: FeedbackKind,
  message: string,
  includeContext: boolean,
  ctx: FeedbackContextData,
  screenshotFile: File | null
): string {
  const parts: string[] = [];
  parts.push(message.trim() || '(No message entered)');
  if (screenshotFile) {
    parts.push('', `Screenshot attached: ${screenshotFile.name} (${formatBytes(screenshotFile.size)})`);
  }
  if (includeContext) {
    parts.push('', '--- App Context (no book text included) ---', buildContextSummary(ctx, kind));
  }
  return parts.join('\n');
}

function canCaptureDisplay(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function')
  );
}

async function captureCurrentScreenPng(): Promise<File> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { preferCurrentTab: true } as MediaTrackConstraints,
    audio: false,
  });
  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    const w = Math.max(1, video.videoWidth);
    const h = Math.max(1, video.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('Could not initialize canvas for screenshot.');
    g.drawImage(video, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Screenshot encoding failed.');
    return new File([blob], `lingua-franca-screenshot-${Date.now()}.png`, { type: 'image/png' });
  } finally {
    for (const t of stream.getTracks()) t.stop();
  }
}

export function openFeedbackModal(opts: FeedbackModalOptions): HTMLElement {
  closeFeedbackModal();
  activeOnClose = opts.onClose ?? null;

  let kind: FeedbackKind = opts.defaultKind ?? 'bug';
  let includeContext = true;
  let screenshotFile: File | null = null;
  let statusMessage = '';

  const backdrop = document.createElement('div');
  backdrop.id = MODAL_ID;
  backdrop.className = 'modal-backdrop';
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) closeFeedbackModal();
  });

  const dialog = document.createElement('div');
  dialog.className = 'modal-card modal-card-wide';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'feedback-modal-title');
  dialog.addEventListener('click', (ev) => ev.stopPropagation());

  const header = document.createElement('div');
  header.className = 'modal-header';
  const titleWrap = document.createElement('div');
  const title = document.createElement('h2');
  title.id = 'feedback-modal-title';
  title.className = 'modal-title';
  title.textContent = 'Report a Bug or Request a Feature';
  const subtitle = document.createElement('div');
  subtitle.className = 'modal-subtitle';
  subtitle.textContent = `Sends directly to ${FEEDBACK_EMAIL} — no background tracking`;
  titleWrap.append(title, subtitle);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-ghost btn-icon modal-close-btn';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.innerHTML = ICONS.x;
  closeBtn.addEventListener('click', () => closeFeedbackModal());
  header.append(titleWrap, closeBtn);

  const body = document.createElement('div');
  body.className = 'modal-body feedback-body';

  // Type segmented toggle
  const kindSeg = document.createElement('div');
  kindSeg.className = 'segmented';
  const bugBtn = document.createElement('button');
  bugBtn.type = 'button';
  bugBtn.textContent = 'Bug Report';
  const featBtn = document.createElement('button');
  featBtn.type = 'button';
  featBtn.textContent = 'Feature Request';
  kindSeg.append(bugBtn, featBtn);

  // Message field
  const msgLabel = document.createElement('label');
  msgLabel.className = 'feedback-label';
  const msgText = document.createElement('textarea');
  msgText.className = 'feedback-textarea';
  msgText.rows = 5;

  // Context checkbox + collapsible preview
  const ctxCheckLabel = document.createElement('label');
  ctxCheckLabel.className = 'setting-check feedback-check';
  const ctxCheckSpan = document.createElement('span');
  ctxCheckSpan.textContent = 'Include app context (version, language, layout, recent errors — never book text)';
  const ctxCheck = document.createElement('input');
  ctxCheck.type = 'checkbox';
  ctxCheck.checked = includeContext;
  ctxCheckLabel.append(ctxCheckSpan, ctxCheck);

  const ctxDetails = document.createElement('details');
  ctxDetails.className = 'feedback-context-details';
  const ctxSummary = document.createElement('summary');
  ctxSummary.textContent = 'Preview attached context';
  const ctxPre = document.createElement('pre');
  ctxPre.className = 'feedback-context-pre';
  ctxDetails.append(ctxSummary, ctxPre);

  // Screenshot attachment controls
  const shotBox = document.createElement('div');
  shotBox.className = 'feedback-shot-box';
  const shotHeader = document.createElement('div');
  shotHeader.className = 'feedback-label';
  shotHeader.textContent = 'Screenshot (optional)';

  const shotRow = document.createElement('div');
  shotRow.className = 'feedback-shot-actions';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.className = 'hidden';

  const attachBtn = document.createElement('button');
  attachBtn.type = 'button';
  attachBtn.className = 'btn modal-secondary-btn';
  attachBtn.textContent = 'Attach Image';
  attachBtn.addEventListener('click', () => fileInput.click());
  shotRow.append(fileInput, attachBtn);

  if (canCaptureDisplay()) {
    const capBtn = document.createElement('button');
    capBtn.type = 'button';
    capBtn.className = 'btn modal-secondary-btn';
    capBtn.textContent = 'Capture Screen';
    capBtn.addEventListener('click', () => {
      capBtn.disabled = true;
      statusMessage = 'Selecting screen to capture…';
      syncUI();
      void captureCurrentScreenPng()
        .then((file) => {
          setScreenshot(file);
          statusMessage = 'Screenshot captured and attached.';
        })
        .catch((err) => {
          statusMessage = err instanceof Error ? err.message : 'Screen capture canceled.';
        })
        .finally(() => {
          capBtn.disabled = false;
          syncUI();
        });
    });
    shotRow.appendChild(capBtn);
  }

  const shotPreview = document.createElement('div');
  shotPreview.className = 'feedback-shot-preview';
  shotBox.append(shotHeader, shotRow, shotPreview);

  const statusLine = document.createElement('div');
  statusLine.className = 'feedback-status';

  const setScreenshot = (file: File | null): void => {
    revokePreviewUrl();
    screenshotFile = file;
    if (file) {
      activeScreenshotUrl = URL.createObjectURL(file);
    }
    syncUI();
  };

  fileInput.addEventListener('change', () => {
    const f = fileInput.files?.[0] ?? null;
    if (f) {
      setScreenshot(f);
      statusMessage = `Attached ${f.name} (${formatBytes(f.size)}).`;
    }
    fileInput.value = '';
    syncUI();
  });

  // Footer action buttons
  const footer = document.createElement('div');
  footer.className = 'modal-footer feedback-footer';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn modal-secondary-btn';
  copyBtn.textContent = 'Copy Report';

  const downloadShotBtn = document.createElement('button');
  downloadShotBtn.type = 'button';
  downloadShotBtn.className = 'btn modal-secondary-btn';
  downloadShotBtn.textContent = 'Download Screenshot';

  const shareBtn = document.createElement('button');
  shareBtn.type = 'button';
  shareBtn.className = 'btn btn-primary';
  shareBtn.textContent = 'Share Report + Screenshot';

  const mailBtn = document.createElement('button');
  mailBtn.type = 'button';
  mailBtn.className = 'btn btn-primary';
  mailBtn.textContent = 'Open Email App';

  const getSubject = (): string => {
    const ctx = opts.getContext();
    const tag = kind === 'bug' ? 'Bug Report' : 'Feature Request';
    return `[lingua-franca ${tag}] v${ctx.appVersion}`;
  };

  const syncUI = (): void => {
    bugBtn.className = `seg-btn ${kind === 'bug' ? 'active' : ''}`;
    featBtn.className = `seg-btn ${kind === 'feature' ? 'active' : ''}`;
    msgLabel.textContent = kind === 'bug' ? 'What went wrong?' : 'What feature would you like?';
    msgText.placeholder =
      kind === 'bug'
        ? 'Describe the issue and how to reproduce it…'
        : 'Describe the feature or improvement you have in mind…';

    const ctx = opts.getContext();
    ctxPre.textContent = buildContextSummary(ctx, kind);
    ctxDetails.style.display = includeContext ? '' : 'none';

    shotPreview.innerHTML = '';
    if (screenshotFile && activeScreenshotUrl) {
      const img = document.createElement('img');
      img.src = activeScreenshotUrl;
      img.alt = 'Attached screenshot preview';
      img.className = 'feedback-shot-thumb';
      const meta = document.createElement('div');
      meta.className = 'feedback-shot-meta';
      const name = document.createElement('span');
      name.textContent = `${screenshotFile.name} (${formatBytes(screenshotFile.size)})`;
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'tiny-toggle off';
      rmBtn.textContent = 'Remove';
      rmBtn.addEventListener('click', () => {
        setScreenshot(null);
        statusMessage = 'Screenshot removed.';
        syncUI();
      });
      meta.append(name, rmBtn);
      shotPreview.append(img, meta);
    }

    const canNativeShareWithFile =
      Boolean(screenshotFile) &&
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      (() => {
        try {
          return navigator.canShare({ files: [screenshotFile!] });
        } catch {
          return false;
        }
      })();

    downloadShotBtn.style.display = screenshotFile ? '' : 'none';
    shareBtn.style.display = canNativeShareWithFile ? '' : 'none';
    mailBtn.className = canNativeShareWithFile ? 'btn modal-secondary-btn' : 'btn btn-primary';
    statusLine.textContent =
      statusMessage ||
      (screenshotFile && !canNativeShareWithFile
        ? 'Tip: standard email links cannot auto-attach files — click Download Screenshot, then attach it in your email app.'
        : '');
  };

  bugBtn.addEventListener('click', () => {
    kind = 'bug';
    statusMessage = '';
    syncUI();
  });
  featBtn.addEventListener('click', () => {
    kind = 'feature';
    statusMessage = '';
    syncUI();
  });
  ctxCheck.addEventListener('change', () => {
    includeContext = ctxCheck.checked;
    syncUI();
  });

  copyBtn.addEventListener('click', () => {
    const report = buildReportText(kind, msgText.value, includeContext, opts.getContext(), screenshotFile);
    void navigator.clipboard
      ?.writeText(`To: ${FEEDBACK_EMAIL}\nSubject: ${getSubject()}\n\n${report}`)
      .then(() => {
        statusMessage = 'Report copied to clipboard.';
        syncUI();
      })
      .catch(() => {
        statusMessage = 'Could not copy automatically — select the text above to copy.';
        syncUI();
      });
  });

  downloadShotBtn.addEventListener('click', () => {
    if (!screenshotFile || !activeScreenshotUrl) return;
    const a = document.createElement('a');
    a.href = activeScreenshotUrl;
    a.download = screenshotFile.name;
    a.click();
    statusMessage = `Downloaded ${screenshotFile.name} — attach it to your email.`;
    syncUI();
  });

  shareBtn.addEventListener('click', () => {
    if (!screenshotFile || !msgText.value.trim()) {
      statusMessage = 'Please enter a short message before sharing.';
      syncUI();
      return;
    }
    const report = buildReportText(kind, msgText.value, includeContext, opts.getContext(), screenshotFile);
    void navigator
      .share({
        title: getSubject(),
        text: `To: ${FEEDBACK_EMAIL}\n\n${report}`,
        files: [screenshotFile],
      })
      .then(() => {
        statusMessage = 'Opened share sheet.';
        syncUI();
      })
      .catch((err) => {
        if (err && typeof err === 'object' && 'name' in err && (err as Error).name === 'AbortError') {
          return;
        }
        statusMessage = 'Share failed — use Open Email App instead.';
        syncUI();
      });
  });

  mailBtn.addEventListener('click', () => {
    if (!msgText.value.trim()) {
      statusMessage = 'Please enter a short message first.';
      msgText.focus();
      syncUI();
      return;
    }
    const report = buildReportText(kind, msgText.value, includeContext, opts.getContext(), screenshotFile);
    // Keep mailto URL safely under platform length limits (~1800 chars encoded)
    const clipped = report.length > 1400 ? report.slice(0, 1400) + '\n…[truncated]' : report;
    const url = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(getSubject())}&body=${encodeURIComponent(clipped)}`;
    window.location.href = url;
    statusMessage = screenshotFile
      ? `Opened email draft to ${FEEDBACK_EMAIL}. Remember to attach ${screenshotFile.name}!`
      : `Opened email draft to ${FEEDBACK_EMAIL}.`;
    syncUI();
  });

  body.append(kindSeg, msgLabel, msgText, ctxCheckLabel, ctxDetails, shotBox, statusLine);
  footer.append(copyBtn, downloadShotBtn, shareBtn, mailBtn);
  dialog.append(header, body, footer);
  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);
  syncUI();
  return backdrop;
}
