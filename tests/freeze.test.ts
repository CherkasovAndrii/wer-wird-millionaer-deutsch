// Simulates a phone in a dead zone: the TCP connection stays open but no data flows any more
import { Client } from "./lib";
let frozen = false;
const conns: any[] = [];
const proxy = Bun.listen({
  hostname: "127.0.0.1", port: 3471,
  socket: {
    async open(client) {
      (client as any).q = [];
      const upstream = await Bun.connect({ hostname: "127.0.0.1", port: 3460, socket: {
        data(_s, d) { if (!frozen) client.write(d); }, close() { client.end(); } } });
      (client as any).up = upstream; conns.push(client);
      for (const d of (client as any).q) upstream.write(d);
    },
    data(client, d) { if (frozen) return; const up = (client as any).up; if (up) up.write(d); else (client as any).q.push(d); },
    close(client) { try { (client as any).up.end(); } catch {} },
  },
});
const h = await Client.open(); h.send({ t: "host", quiz: "a2", count: 10 });
const { pin } = await h.wait(m => m.t === "hosted");
console.error("hosted", pin); const ws = new WebSocket("ws://127.0.0.1:3471/ws");
await new Promise(r => ws.onopen = r);
ws.send(JSON.stringify({ t: "join", pin, name: "Funkloch" }));
await h.wait(m => m.t === "state" && m.players.length === 1 && m.players[0].online);
console.error("joined, freezing"); frozen = true; const t0 = Date.now();
const st = await h.wait(m => m.t === "state" && m.players.length === 1 && !m.players[0].online, 120000);
console.error(`Server detects frozen connection after ${Math.round((Date.now() - t0) / 1000)} s`);
h.send({ t: "close" }); h.close(); proxy.stop(true); process.exit(0);
