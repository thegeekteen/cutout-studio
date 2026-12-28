/** A phone or a small tablet: little memory, and the page is closed when it takes too much. */
export function small(): boolean {
  const n = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile: boolean } }
  return n.userAgentData?.mobile || /Android|iPhone|iPad|iPod/.test(n.userAgent) || (n.deviceMemory ?? 8) <= 4
}
