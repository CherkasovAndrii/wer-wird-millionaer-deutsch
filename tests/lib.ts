// Minimal WebSocket test client for the WWM server
export const BASE = process.env.BASE || "http://localhost:3460";
export const WS_URL = BASE.replace(/^http/, "ws") + "/ws";

export class Client {
  ws!: WebSocket;
  msgs: any[] = [];
  last: any = null;
  closed = false;
  waiters: { pred: (m: any) => boolean; res: (m: any) => void }[] = [];
  static async open(): Promise<Client> {
    const c = new Client();
    c.ws = new WebSocket(WS_URL);
    c.ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      c.msgs.push(m);
      if (m.t === "state") c.last = m;
      c.waiters = c.waiters.filter(w => { if (w.pred(m)) { w.res(m); return false; } return true; });
    };
    c.ws.onclose = () => { c.closed = true; };
    await new Promise<void>((res, rej) => { c.ws.onopen = () => res(); c.ws.onerror = () => rej(new Error("ws error")); });
    return c;
  }
  send(o: any) { this.ws.send(typeof o === "string" ? o : JSON.stringify(o)); }
  wait(pred: (m: any) => boolean, ms = 5000): Promise<any> {
    const hit = this.msgs.find(pred);
    if (hit) { this.msgs.splice(this.msgs.indexOf(hit), 1); return Promise.resolve(hit); }
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error("timeout waiting")), ms);
      this.waiters.push({ pred, res: (m) => { clearTimeout(t); this.msgs.splice(this.msgs.indexOf(m), 1); res(m); } });
    });
  }
  waitState(phase: string, ms = 5000) { return this.wait(m => m.t === "state" && m.phase === phase, ms); }
  async noMessage(pred: (m: any) => boolean, ms = 600) {
    await Bun.sleep(ms);
    return !this.msgs.some(pred);
  }
  clear() { this.msgs = []; }
  close() { try { this.ws.close(); } catch {} }
}

export async function host(quiz = "a2", count = 10) {
  const h = await Client.open();
  h.send({ t: "host", quiz, count });
  const hosted = await h.wait(m => m.t === "hosted");
  await h.waitState("lobby");
  return { h, pin: hosted.pin as string, hostKey: hosted.hostKey as string };
}
export async function join(pin: string, name: string) {
  const p = await Client.open();
  p.send({ t: "join", pin, name });
  const r = await p.wait(m => m.t === "joined" || m.t === "error");
  return { p, r };
}

let pass = 0, fail = 0;
export const results: { name: string; ok: boolean; info?: string }[] = [];
export async function test(name: string, fn: () => Promise<void>) {
  const t0 = performance.now();
  try { await fn(); pass++; results.push({ name, ok: true }); console.log(`  ✔ ${name} (${Math.round(performance.now() - t0)} ms)`); }
  catch (e: any) { fail++; results.push({ name, ok: false, info: String(e?.message || e) }); console.log(`  ✘ ${name}: ${e?.message || e}`); }
}
export function expect(cond: any, msg: string) { if (!cond) throw new Error(msg); }
export function summary(label: string) { console.log(`\n${label}: ${pass} passed, ${fail} failed`); return fail; }
