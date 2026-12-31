// Getting the bells to the speakers.
export class Sound {
  constructor() {
    this.queue = [];
    this.state = 'silent';
  }

  // Browsers only allow sound after a click or a key press, so this runs on the first one.
  start() {
    if (this.starting) {
      if (this.context && this.context.state !== 'running') this.context.resume().catch(() => {});
      return this.starting;
    }
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) {
      this.state = 'none';
      return (this.starting = Promise.resolve(false));
    }
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch {
      /* iPhones: play even with the ring switch off */
    }
    let c;
    try {
      c = this.context = new Context({ latencyHint: 'interactive' });
    } catch {
      this.state = 'none';
      return (this.starting = Promise.resolve(false));
    }
    this.out = c.createGain();
    this.out.connect(c.destination);
    c.resume().catch(() => {});
    c.onstatechange = () => {
      if (c.state === 'interrupted') c.resume().catch(() => {});
    };
    return (this.starting = this.open(c).then(
      () => {
        this.state = 'ready';
        this.send(...this.queue.splice(0));
        return true;
      },
      () => {
        this.state = 'none';
        return false;
      },
    ));
  }

  async open(c) {
    if (c.audioWorklet) {
      await c.audioWorklet.addModule(new URL('./ring.js', import.meta.url).href);
      const node = new AudioWorkletNode(c, 'ring', { numberOfInputs: 0, outputChannelCount: [2] });
      node.connect(this.out);
      this.post = list => node.port.postMessage(list);
      return;
    }
    // no worklet (a page opened without https): the same code on the page's own thread
    const { Ring } = await import('./ring.js'),
      ring = new Ring(c.sampleRate),
      node = c.createScriptProcessor(1024, 0, 2);
    node.onaudioprocess = e =>
      ring.process(e.outputBuffer.getChannelData(0), e.outputBuffer.getChannelData(1));
    node.connect(this.out);
    this.post = list => {
      for (const m of list) ring.handle(m);
    };
  }

  send(...messages) {
    if (!messages.length) return;
    if (this.post) this.post(messages);
    else {
      this.queue.push(...messages);
      if (this.queue.length > 300) this.queue.splice(0, 100);
    }
  }
}
