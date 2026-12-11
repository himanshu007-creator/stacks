// Plays the Relate query data-flow animation (public/lottie/relate-query.lottie) into a
// host element — used while the WASM graph is queried / the grounded answer streams, so the
// retrieval feels like watching the agent walk the graph. Lazy-loads the player; respects
// reduced motion (renders a static label instead). Returns a stop() that cleans up.
let DotLottieCtor: any = null;

export async function playFlow(host: HTMLElement, caption = "walking the graph…"): Promise<() => void> {
  host.innerHTML = `<div class="flowlot"><div class="flowlot__canvas"></div><div class="flowlot__cap readout">${caption}</div></div>`;
  const slot = host.querySelector(".flowlot__canvas") as HTMLElement;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    slot.innerHTML = `<div class="flowlot__static readout">▸▸▸ querying the graph</div>`;
    return () => { host.innerHTML = ""; };
  }
  let anim: any = null, dead = false;
  try {
    if (!DotLottieCtor) {
      const m = await import("https://esm.sh/@lottiefiles/dotlottie-web@0.33.0");
      DotLottieCtor = m.DotLottie;
    }
    if (dead) return () => {};
    const c = document.createElement("canvas");
    c.style.width = "100%"; c.style.maxWidth = "360px"; c.style.aspectRatio = "3 / 1"; c.style.display = "block"; c.style.margin = "0 auto";
    slot.appendChild(c);
    anim = new DotLottieCtor({ canvas: c, src: "/lottie/relate-query.json", autoplay: true, loop: true });
    const resize = () => { try { anim?.resize?.(); } catch { /* noop */ } };
    anim.addEventListener?.("load", resize);
    setTimeout(resize, 200);
  } catch { slot.innerHTML = `<div class="flowlot__static readout">▸▸▸ querying the graph</div>`; }
  // stop() only tears down the animation — it does NOT clear the host, so a superseded
  // caller can abort without wiping content a newer render already placed in #answer.
  return () => {
    dead = true;
    try { anim?.destroy?.(); } catch { /* noop */ }
  };
}
