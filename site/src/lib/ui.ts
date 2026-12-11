/* Shared vanilla UI behaviours: copy buttons, tabs, command palette, shortcuts.
   Progressive enhancement — the page is complete without any of this. */

export function wireCopy(root: ParentNode = document) {
  root.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((btn) => {
    if (btn.dataset.wired) return;
    btn.dataset.wired = "1";
    btn.addEventListener("click", async () => {
      const sel = btn.getAttribute("data-copy")!;
      const src = sel.startsWith("#") ? document.querySelector(sel) : btn.closest(sel);
      const text = src?.getAttribute("data-copy-text") ?? src?.textContent ?? "";
      try {
        await navigator.clipboard.writeText(text.trim());
        const old = btn.textContent;
        btn.textContent = "copied ✓";
        setTimeout(() => (btn.textContent = old), 1200);
      } catch { /* clipboard blocked */ }
    });
  });
}

export function wireTabs(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>("[data-tabs]").forEach((group) => {
    const tabs = [...group.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const panels = [...group.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
    const select = (i: number) => {
      tabs.forEach((t, j) => {
        t.setAttribute("aria-selected", String(j === i));
        t.tabIndex = j === i ? 0 : -1;
      });
      panels.forEach((p, j) => (p.hidden = j !== i));
    };
    tabs.forEach((t, i) => {
      t.addEventListener("click", () => select(i));
      t.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight") { select((i + 1) % tabs.length); tabs[(i + 1) % tabs.length].focus(); }
        if (e.key === "ArrowLeft") { select((i - 1 + tabs.length) % tabs.length); tabs[(i - 1 + tabs.length) % tabs.length].focus(); }
      });
    });
    select(0);
  });
}

export interface Cmd { label: string; href?: string; run?: () => void; }

export function wirePalette(commands: Cmd[]) {
  let open = false, idx = 0, filtered = commands;
  const back = document.createElement("div");
  back.className = "palette-backdrop";
  back.hidden = true;
  back.innerHTML = `<div class="palette" role="dialog" aria-modal="true" aria-label="Command palette">
    <input class="input" type="text" placeholder="jump to… (type to filter)" aria-label="Command palette filter" />
    <ul role="listbox"></ul></div>`;
  document.body.appendChild(back);
  const input = back.querySelector("input")!;
  const list = back.querySelector("ul")!;

  const render = () => {
    list.innerHTML = filtered.map((c, i) =>
      `<li role="option" aria-selected="${i === idx}" data-i="${i}">${c.label}</li>`).join("");
  };
  const show = () => { open = true; back.hidden = false; input.value = ""; filtered = commands; idx = 0; render(); input.focus(); };
  const hide = () => { open = false; back.hidden = true; };
  const choose = (c: Cmd) => { hide(); if (c.run) c.run(); else if (c.href) location.href = c.href; };

  input.addEventListener("input", () => {
    const q = input.value.toLowerCase();
    filtered = commands.filter((c) => c.label.toLowerCase().includes(q));
    idx = 0; render();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { idx = Math.min(idx + 1, filtered.length - 1); render(); e.preventDefault(); }
    if (e.key === "ArrowUp") { idx = Math.max(idx - 1, 0); render(); e.preventDefault(); }
    if (e.key === "Enter" && filtered[idx]) choose(filtered[idx]);
    if (e.key === "Escape") hide();
  });
  list.addEventListener("click", (e) => {
    const li = (e.target as HTMLElement).closest("li");
    if (li) choose(filtered[+li.dataset.i!]);
  });
  back.addEventListener("click", (e) => { if (e.target === back) hide(); });

  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); open ? hide() : show(); }
    else if (e.key === "/" && !open && !/INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName)) {
      const s = document.querySelector<HTMLInputElement>('[data-search]');
      if (s) { e.preventDefault(); s.focus(); }
    }
  });
  return { show, hide };
}
