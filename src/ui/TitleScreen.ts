import type { Board, TitleStage } from '../world/TitleStage';
import { SIGN_HEAD } from './sign/sign';

export type TitleChoice = 'continue' | 'naturalist' | 'expedition' | 'sandbox';

/** Opening screen shown while the 3D world streams in behind it. */
export class TitleScreen {
  private readonly root: HTMLElement;
  private readonly ending = new AbortController();

  constructor(parent: HTMLElement, hasSave: boolean) {
    this.root = document.createElement('div');
    this.root.className = 'title-screen';
    this.root.innerHTML = `
      <div class="title-card signpost">
        ${SIGN_HEAD}
        <div class="title-actions boards">
          ${hasSave ? '<button data-choice="continue" class="primary"><span class="cut">Continue</span></button>' : ''}
          <button data-choice="naturalist" class="${hasSave ? '' : 'primary'}"><span class="cut">Begin the field book</span>
            <small>Explore, identify and solve the valley's seventeen mysteries. No deadlines.</small></button>
          <button data-choice="expedition"><span class="cut">Restoration challenge</span>
            <small>Heal the stream against the clock: storms, invasives, beavers, seven deadlines.</small></button>
          <button data-choice="sandbox"><span class="cut">Sandbox</span>
            <small>Seasons only. Wander and experiment.</small></button>
        </div>
        <div class="trail-notice"><div>
          <p>For forty years Maren Thorne kept the logbook of one New England valley, from the brook to the bald summit.
          She left her pages where she stopped, and one question she never answered. Learn to read the land, write down what you find,
          and work out what silenced the brook.</p>
          <p>Everything you carry is in your pack, on <b>B</b>. Best with headphones.</p>
          ${matchMedia('(any-pointer: fine)').matches ? '' : '<p class="needs-keys">You will need a keyboard, and a mouse or trackpad, to walk here. It will not work on a phone or tablet alone.</p>'}
        </div></div>
        <p class="loading-note">Loading 3D watershed…</p>
      </div>`;
    parent.appendChild(this.root);
  }

  /** How much the page enlarges or shrinks the sign to suit the window. */
  get zoom(): number {
    return (this.root.querySelector('.title-card')?.getBoundingClientRect().width ?? 600) / 600;
  }

  /** Where the sign's boards lie, for building them in the round. */
  boards(): Board[] {
    const { zoom } = this;
    const at = (el: Element, art: Board['art'], row = 0): Board => {
      const r = el.getBoundingClientRect();
      return { art, row, x: (r.left + r.width / 2 - innerWidth / 2) / zoom, y: (r.top + r.height / 2 - innerHeight / 2) / zoom, w: r.width / zoom, h: r.height / zoom };
    };
    const one = (selector: string) => this.root.querySelector(selector)!;
    return [at(one('.sign-head img'), 'title'), ...[...this.root.querySelectorAll('.boards button')].map((b, i) => at(b, 'long', i % 4)), at(one('.trail-notice'), 'panel')];
  }

  /** The valley is drawing the trailhead: lets the painted one fade, leaving only the lettering on the page. */
  enliven(stage: TitleStage, sound: () => void): void {
    const { signal } = this.ending;
    this.root.classList.add('live');
    window.addEventListener('pointermove', (e) => stage.point(e.clientX, e.clientY), { signal });
    window.addEventListener('resize', () => stage.fit(this.zoom), { signal });
    // Browsers keep a page silent until it has been clicked or typed at.
    for (const gesture of ['pointerdown', 'keydown']) window.addEventListener(gesture, sound, { signal, once: true });
    if (navigator.userActivation?.hasBeenActive) sound();
    Object.assign(window, { trailhead: stage });
  }

  setLoaded(backend: string): void {
    const note = this.root.querySelector('.loading-note');
    if (note) note.textContent = `Renderer ready · ${backend}`;
  }

  /** The valley cannot be drawn, so there is nothing to choose. */
  setFailed(): void {
    const note = this.root.querySelector('.loading-note');
    note?.classList.add('failed');
    if (note) note.textContent = 'The valley could not be loaded. Reload the page to try again. If it still fails, use an up-to-date Chrome or Edge on a laptop or desktop, with hardware acceleration switched on.';
    this.root.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach((b) => (b.disabled = true));
  }

  choose(): Promise<TitleChoice> {
    return new Promise((resolve) => {
      this.root.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach((b) =>
        b.addEventListener('click', () => {
          this.ending.abort();
          this.root.classList.add('leaving');
          setTimeout(() => this.root.remove(), 450);
          resolve(b.dataset.choice as TitleChoice);
        }),
      );
    });
  }
}
