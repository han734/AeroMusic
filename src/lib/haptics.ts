/**
 * Subtle tactile haptic feedback for mobile actions (Android WebView / supported browsers).
 * No-ops gracefully on desktop or devices without vibration support.
 */
export function triggerHaptic(pattern: number | number[] = 12): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported or blocked vibration calls
  }
}
