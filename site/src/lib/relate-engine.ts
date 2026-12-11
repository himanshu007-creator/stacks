/* Client side of the Relate WASM engine. Spawns the module worker, loads a pack,
   and runs Cypher. All queries go to the worker. If the worker fails to start,
   the caller falls back to the JS engine (labelled "fallback, not Relate"). */
export class RelateEngine {
  private worker: Worker;
  private seq = 0;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();
  private onProgress?: (pct: number, label: string, bytes: number) => void;
  version = "";
  counts = { nodes: 0, rels: 0, bytes: 0 };

  constructor() {
    this.worker = new Worker(new URL("./relate-worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (e: MessageEvent) => {
      const d = e.data;
      if (d.type === "progress") { this.onProgress?.(d.pct, d.label, d.bytes); return; }
      const p = this.pending.get(d.id); if (!p) return;
      this.pending.delete(d.id);
      d.ok ? p.resolve(d) : p.reject(new Error(d.error));
    };
  }

  private send(type: string, extra: any = {}): Promise<any> {
    const id = ++this.seq;
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.worker.postMessage({ id, type, ...extra }); });
  }

  async init(): Promise<string> { const r = await this.send("init"); this.version = r.version; return r.version; }

  /** Terminate the worker (frees the old WASM instance when switching packs). */
  dispose(): void { try { this.worker.terminate(); } catch {} this.pending.clear(); }

  async loadPack(base: string, onProgress?: (pct: number, label: string, bytes: number) => void): Promise<void> {
    this.onProgress = onProgress;
    const r = await this.send("loadPack", { base });
    this.counts = { nodes: r.nodes, rels: r.rels, bytes: r.bytes };
  }

  /** Run Cypher in the worker. Returns {rows, columns, elapsed}. */
  async query(statement: string, params?: any): Promise<{ rows: any[]; columns: string[]; elapsed: number | null }> {
    return this.send("exec", { statement, params });
  }

  terminate() { this.worker.terminate(); }
}
