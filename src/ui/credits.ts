import { ICONS } from './icons';

export interface CreditsModalOptions {
  onClose?: () => void;
  onOpenFeedback?: () => void;
}

const MODAL_ID = 'credits-modal-backdrop';
let activeOnClose: (() => void) | null = null;

function createExternalLink(href: string, label: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.className = 'modal-link';
  a.textContent = label;
  return a;
}

function createSection(title: string): HTMLElement {
  const sec = document.createElement('section');
  sec.className = 'credits-section';
  const h = document.createElement('h3');
  h.className = 'credits-section-title';
  h.textContent = title;
  sec.appendChild(h);
  return sec;
}

function createEntryCard(heading: string, licenseBadge: string): { card: HTMLElement; body: HTMLElement } {
  const card = document.createElement('div');
  card.className = 'credits-item';
  const head = document.createElement('div');
  head.className = 'credits-item-head';
  const name = document.createElement('span');
  name.className = 'credits-item-title';
  name.textContent = heading;
  const badge = document.createElement('span');
  badge.className = 'credits-badge';
  badge.textContent = licenseBadge;
  head.append(name, badge);
  const body = document.createElement('p');
  body.className = 'credits-item-desc';
  card.append(head, body);
  return { card, body };
}

export function isCreditsModalOpen(): boolean {
  return Boolean(document.getElementById(MODAL_ID));
}

export function closeCreditsModal(): void {
  const el = document.getElementById(MODAL_ID);
  if (el) el.remove();
  if (activeOnClose) {
    const cb = activeOnClose;
    activeOnClose = null;
    cb();
  }
}

export function openCreditsModal(opts: CreditsModalOptions = {}): HTMLElement {
  const existing = document.getElementById(MODAL_ID);
  if (existing) existing.remove();
  activeOnClose = opts.onClose ?? null;

  const backdrop = document.createElement('div');
  backdrop.id = MODAL_ID;
  backdrop.className = 'modal-backdrop';
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) closeCreditsModal();
  });

  const dialog = document.createElement('div');
  dialog.className = 'modal-card modal-card-wide';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'credits-modal-title');
  dialog.addEventListener('click', (ev) => ev.stopPropagation());

  const header = document.createElement('div');
  header.className = 'modal-header';
  const titleWrap = document.createElement('div');
  const title = document.createElement('h2');
  title.id = 'credits-modal-title';
  title.className = 'modal-title';
  title.textContent = 'About & Licenses';
  const subtitle = document.createElement('div');
  subtitle.className = 'modal-subtitle';
  subtitle.textContent = 'lingua-franca v0.2.1 — Progressive Diglot Ebook Reader';
  titleWrap.append(title, subtitle);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-ghost btn-icon modal-close-btn';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.innerHTML = ICONS.x;
  closeBtn.addEventListener('click', () => closeCreditsModal());
  header.append(titleWrap, closeBtn);

  const body = document.createElement('div');
  body.className = 'modal-body';

  // About section
  const aboutSec = createSection('About');
  const aboutP = document.createElement('p');
  aboutP.className = 'credits-copy';
  aboutP.textContent =
    'lingua-franca is a client-side progressive diglot ebook reader that weaves target-language vocabulary directly into your own DRM-free ebooks (.epub, .mobi, .prc, .azw, .html, .txt, and .md). Language packs (currently Spanish and Russian) are opt-in downloads cached locally on your device. Books, progress, and custom dictionary entries remain stored strictly on your device.';
  aboutSec.appendChild(aboutP);
  body.appendChild(aboutSec);

  // Dictionary & Model Attributions
  const attrSec = createSection('Lexicon, Frequency & Model Attributions');

  // 0. Kaikki / Wiktionary Spanish
  const esEntry = createEntryCard('Wiktionary / Kaikki (Spanish Pack)', 'CC BY-SA 4.0');
  esEntry.body.append(
    document.createTextNode('Spanish vocabulary, gender, plurals, glosses, and verb conjugations derived from '),
    createExternalLink('https://kaikki.org/dictionary/Spanish/', 'Kaikki.org (English Wiktionary extract)'),
    document.createTextNode(', licensed under '),
    createExternalLink('https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA 4.0'),
    document.createTextNode('. Adapted via frequency ranking, gloss filtering, and compact inflection packing ('),
    (() => {
      const c = document.createElement('code');
      c.textContent = 'packs/es.json';
      return c;
    })(),
    document.createTextNode(').')
  );
  attrSec.appendChild(esEntry.card);

  // 1. OpenRussian
  const orEntry = createEntryCard('OpenRussian Dictionary', 'CC BY-SA 4.0');
  orEntry.body.append(
    document.createTextNode('Core vocabulary, glosses, stress positions, and inflection data sourced from '),
    createExternalLink('https://en.openrussian.org', 'OpenRussian'),
    document.createTextNode(' ('),
    createExternalLink('https://github.com/Badestrand/russian-dictionary', 'Badestrand/russian-dictionary'),
    document.createTextNode('), licensed under '),
    createExternalLink('https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA 4.0'),
    document.createTextNode(
      '. Adapted by lingua-franca via stress conversion, frequency ranking, gloss filtering, and inflection-table packing. The adapted datasets ('
    )
  );
  const dictCode = document.createElement('code');
  dictCode.textContent = 'packs/ru.json';
  orEntry.body.append(
    dictCode,
    document.createTextNode(') remains licensed under CC BY-SA 4.0.')
  );
  attrSec.appendChild(orEntry.card);

  // 2. FrequencyWords
  const fwEntry = createEntryCard('FrequencyWords (OpenSubtitles 2018)', 'CC BY-SA 4.0 / MIT');
  fwEntry.body.append(
    document.createTextNode('Word frequency rankings derived from '),
    createExternalLink('https://github.com/hermitdave/FrequencyWords', 'hermitdave/FrequencyWords'),
    document.createTextNode(' (OpenSubtitles 2018). Word frequency lists are licensed under '),
    createExternalLink('https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA 4.0'),
    document.createTextNode('; repository scripts are licensed under the MIT License.')
  );
  attrSec.appendChild(fwEntry.card);

  // 3. Helsinki-NLP / OPUS-MT
  const mtEntry = createEntryCard('Helsinki-NLP / OPUS-MT (Optional Neural AI)', 'CC-BY 4.0');
  mtEntry.body.append(
    document.createTextNode('On-device full-sentence translation uses the quantized '),
    createExternalLink('https://huggingface.co/Xenova/opus-mt-en-es', 'Xenova/opus-mt-en-es'),
    document.createTextNode(' and '),
    createExternalLink('https://huggingface.co/Xenova/opus-mt-en-ru', 'Xenova/opus-mt-en-ru'),
    document.createTextNode(' models, converted from '),
    createExternalLink('https://huggingface.co/Helsinki-NLP/opus-mt-en-ru', 'Helsinki-NLP OPUS-MT'),
    document.createTextNode(
      ' by the Language Technology Research Group at the University of Helsinki, licensed under '
    ),
    createExternalLink('https://creativecommons.org/licenses/by/4.0/', 'CC-BY 4.0'),
    document.createTextNode('. Each model (~110 MB) is downloaded only on request and cached locally.')
  );
  attrSec.appendChild(mtEntry.card);

  body.appendChild(attrSec);

  // Bundled Sample Books
  const booksSec = createSection('Bundled Sample Books');
  const booksEntry = createEntryCard('Public-Domain Literature Samples', 'Public Domain');
  booksEntry.body.append(
    document.createTextNode(
      "Alice's Adventures in Wonderland (Lewis Carroll), The Call of the Wild (Jack London), and Pride and Prejudice (Jane Austen) — Public Domain works."
    )
  );
  booksSec.appendChild(booksEntry.card);
  body.appendChild(booksSec);

  // Application License & Privacy
  const legalSec = createSection('Software License & Privacy');
  const appEntry = createEntryCard('Application Source Code', 'Proprietary');
  appEntry.body.append(
    document.createTextNode(
      'All rights reserved. Application source code is proprietary and separate from the CC BY-SA 4.0 and CC-BY 4.0 third-party datasets and models listed above. See LICENSE and THIRD_PARTY_NOTICES.md in the distribution for full terms.'
    )
  );
  legalSec.appendChild(appEntry.card);

  const privacyRow = document.createElement('div');
  privacyRow.className = 'credits-privacy-row';

  const privacyLink = document.createElement('a');
  privacyLink.href = './privacy.html';
  privacyLink.target = '_blank';
  privacyLink.rel = 'noopener noreferrer';
  privacyLink.className = 'btn modal-secondary-btn';
  privacyLink.textContent = 'Privacy Policy';
  privacyRow.appendChild(privacyLink);

  if (opts.onOpenFeedback) {
    const fbBtn = document.createElement('button');
    fbBtn.type = 'button';
    fbBtn.className = 'btn modal-secondary-btn';
    fbBtn.textContent = 'Report Bug / Feature';
    fbBtn.addEventListener('click', () => {
      closeCreditsModal();
      opts.onOpenFeedback?.();
    });
    privacyRow.appendChild(fbBtn);
  }

  legalSec.appendChild(privacyRow);
  body.appendChild(legalSec);

  const footer = document.createElement('div');
  footer.className = 'modal-footer';
  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'btn btn-primary';
  doneBtn.textContent = 'Close';
  doneBtn.addEventListener('click', () => closeCreditsModal());
  footer.appendChild(doneBtn);

  dialog.append(header, body, footer);
  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);

  return backdrop;
}
