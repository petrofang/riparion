import { readingTime } from './Notices';
import { SaveStore } from './SaveStore';

export type TutorialEvent = 'look' | 'pack' | 'ready' | 'place' | 'answer' | 'move' | 'soil' | 'kicknet' | 'plant:speckled_alder' | 'riffle' | 'journal' | 'sleep';

interface Step {
  title: string;
  body: string;
  /** Event that completes the step; steps without one turn over by themselves once read, or with Enter. */
  until?: TutorialEvent;
  /** What is left on screen once the step has been read. */
  cue?: string;
  /** From this step on, the question in hand is worth showing in full. */
  asks?: boolean;
  /** Seconds after which an undone step is let go: a good idea, but not the only one. */
  lapse?: number;
}

const STEPS: Step[] = [
  {
    title: 'A borrowed notebook',
    body: 'The field station is yours for a year. The last naturalist here, Maren Thorne, left a field book with most of its pages missing. Nobody remembers this valley as it was. The land does.',
  },
  {
    title: 'Go and look',
    body: 'Click to look around. <b>WASD</b> to walk, <b>Shift</b> to stride, <b>C</b> to crouch. Head down toward the sound of water.',
    until: 'move',
    cue: '<b>WASD</b> to walk, down toward the water',
  },
  {
    title: 'Look closely',
    body: 'Walk up to a tree or a flower. Hold <b>V</b> (or the right mouse button) with the dot on it until the ring fills. What you recognise goes into your field book. Animals take longer: watch one until you have noted enough to say what it is.',
    until: 'look',
    cue: 'Hold <b>V</b> on a tree or a flower',
  },
  {
    title: 'Your pack',
    body: 'Press <b>B</b> for your pack. Everything you carry is in it: point at a thing to see what it is for, and click to take it out. The letter or number on each is its own key, for when you know it. The empty loops will fill.',
    until: 'pack',
    cue: '<b>B</b> opens your pack',
  },
  {
    title: 'Ask the water',
    body: 'Take the <b>kick-net</b> out of your pack, or press <b>2</b>. Aim at the brook and press <b>E</b>. What lives in the water tells you how the water is, and the thermometer on the frame tells you how warm.',
    until: 'kicknet',
    cue: 'Kick-net <b>2</b>, then <b>E</b> at the brook',
  },
  {
    title: 'Ask the land',
    body: 'Something shaded this brook once. Look closely at the odd things along its banks. The question you are working on stands above, with what there is still to do. When it has folded away, <b>Enter</b> opens it again.',
    until: 'ready',
    cue: 'Look closely at whatever is odd along the banks',
    asks: true,
  },
  {
    title: 'Make your case',
    body: 'When you have enough clues, press <b>Tab</b> to open your field book. The question is on its first page. Choose what you think happened and pin the evidence that supports it. You can be wrong; you will learn why.',
    until: 'answer',
    cue: '<b>Tab</b>, then the question, when you have enough clues',
  },
  {
    title: 'Begin to mend it',
    body: 'There is a <b>planting kit</b> in your pack now. Take it out and it lies open in front of you: choose <b>Speckled Alder</b>, and plant it with <b>E</b> on the bank, close in to the water. Shade is slow to come, so it is worth starting before you know everything.',
    until: 'plant:speckled_alder',
    cue: '<b>B</b>, then the planting kit: an alder on the bank',
    lapse: 150,
  },
  {
    title: 'The brook answers',
    body: 'Give it days, not minutes. Press <b>J</b> for the brook’s own page: how it is, who lives in it, and what it needs next. River cobbles, laid in the channel, put air in the water. Nothing here can be late.',
  },
  {
    title: 'One place leads to the next',
    body: 'What you find out at one place gives you what you need for another. Your <b>soil corer</b> is for the old farm, where there is ground worth using it on. You may come to a story you cannot read yet. Leave it. You will be back with the right tool.',
  },
  {
    title: 'Let time pass',
    body: 'Some things only show themselves at dusk, in the rain, or for nine days in May. By the campfire: <b>R</b> sleeps until dawn, <b>T</b> waits for evening, <b>Y</b> rests five days. To wake somewhere else, press <b>K</b> to pitch your tent.',
  },
  {
    title: 'The valley is open',
    body: 'There is a compass in your pack: press <b>N</b>. <b>Q</b> and <b>E</b> turn its ring. Put the N on the red end, and the letter at the arrow is the way you face. The map is on <b>M</b>. It will not tell you where you are, but you can write on it, and your field book copies what you write. The rest is in the written directions, the sun and the shape of the land. Go slowly near animals; crouching helps. And look in on the brook now and then. It is what she would have wanted.',
  },
];

/** Seconds a finished reader is given before a step folds to its cue, or turns over. */
const LINGER = 5;

/** The opening lessons, one at a time in the margin. Each folds to a short cue once read, and steps aside for anything else. */
export class Tutorial {
  private readonly root: HTMLElement;
  private index = -1;
  private readonly done = new Set<string>();
  private left = 0;
  /** Seconds before the current step is let go undone. */
  private patience = Infinity;
  /** The current step has not been written on the page yet. */
  private due = false;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'tutorial hidden';
    parent.appendChild(this.root);
  }

  get active(): boolean {
    return this.index >= 0;
  }

  /** Whether the question in hand should keep to its title: the player is still learning to look, or has a lesson to read. */
  get hushes(): boolean {
    if (!this.active) return false;
    const asks = STEPS.findIndex((s) => s.asks);
    if (asks < 0 || this.index < asks) return true;
    return this.index > asks && !this.root.classList.contains('slim');
  }

  /** Whether the current step is about a tool. */
  get needsTools(): boolean {
    const until = STEPS[this.index]?.until;
    return until === 'soil' || until === 'kicknet' || until === 'riffle' || until === 'plant:speckled_alder';
  }

  start(): void {
    this.go(0);
    this.render();
  }

  /** Takes up the lessons where an earlier sitting left them. */
  resume(): void {
    const at = SaveStore.tutorialStep;
    if (SaveStore.tutorialDone || at === null || at >= STEPS.length) return;
    this.go(at);
    this.render();
  }

  notify(event: string): void {
    if (this.index < 0) return;
    this.done.add(event);
    if (STEPS[this.index].until === event) this.go(this.index + 1);
  }

  /** Turns over a step that only needs reading (bound to Enter). Returns whether it did. */
  next(): boolean {
    if (this.index < 0 || STEPS[this.index].until) return false;
    this.go(this.index + 1);
    if (this.active) this.render();
    return true;
  }

  /** Moves to a step, passing over any the player has already managed unprompted. */
  private go(to: number): void {
    let i = to;
    while (i < STEPS.length && this.done.has(STEPS[i].until ?? '')) i++;
    if (i >= STEPS.length) return this.finish();
    this.index = i;
    SaveStore.tutorialStep = i;
    this.due = true;
  }

  finish(): void {
    SaveStore.tutorialDone = true;
    this.hide();
  }

  hide(): void {
    this.index = -1;
    SaveStore.tutorialStep = null;
    this.root.classList.add('hidden');
  }

  /** @param busy the player is watching or reading something else */
  update(dt: number, busy: boolean): void {
    if (this.index < 0) return;
    this.root.classList.toggle('aside', busy);
    if (busy) return;
    if (this.due) this.render();
    this.patience -= dt;
    if (this.patience <= 0) {
      this.go(this.index + 1);
      return;
    }
    if (this.left <= 0) return;
    this.left -= dt;
    if (this.left > 0) return;
    if (STEPS[this.index].until) this.root.classList.add('slim');
    else this.next();
  }

  private render(): void {
    const step = STEPS[this.index];
    this.due = false;
    this.left = readingTime(step.body) + LINGER;
    this.patience = step.lapse ?? Infinity;
    this.root.innerHTML = `<h3>${step.title}</h3><p>${step.body}</p>${step.cue ? `<p class="cue">${step.cue}</p>` : ''}${step.until ? '' : '<p class="turn"><kbd>Enter</kbd> to go on</p>'}`;
    this.root.classList.remove('hidden', 'slim');
  }
}