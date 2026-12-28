/** Waits for something that comes onto the page by itself, but not forever. */
export async function until(there: () => boolean, most = 1000) {
  for (const end = performance.now() + most; !there() && performance.now() < end;) await new Promise((r) => requestAnimationFrame(r))
}
