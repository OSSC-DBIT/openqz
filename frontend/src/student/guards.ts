/* Browser checks for the quiz guards in useIntegrity: a second screen, a window made small
   (split screen, a floating window), and dev tools. All best effort: a browser shows a page
   only so much of the device. */
import { useEffect, useState } from 'react';

/** A second monitor is connected (Chrome and Edge on computers; elsewhere unknown, so false). */
export function hasSecondScreen(): boolean {
  return (screen as Screen & { isExtended?: boolean }).isExtended === true;
}

/** True while a second monitor is connected, kept in sync. */
export function useSecondScreen(): boolean {
  const [ext, setExt] = useState(hasSecondScreen);
  useEffect(() => {
    const check = () => setExt(hasSecondScreen());
    // Chrome fires `change` on screen when a monitor is plugged in or out
    const scr = screen as unknown as Partial<EventTarget>;
    scr.addEventListener?.('change', check);
    const t = setInterval(check, 2000);
    return () => {
      scr.removeEventListener?.('change', check);
      clearInterval(t);
    };
  }, []);
  return ext;
}

const touch = () => matchMedia('(pointer: coarse)').matches;

/**
 * The quiz takes much less than the screen: split screen, a floating or small window. Measured on
 * the layout viewport (pinch zoom and the phone keyboard do not change it). On phones and tablets
 * the address bar and system bars take part of the height, so only under 45% counts there (a split
 * screen on an upright phone halves it).
 */
export function windowTooSmall(): boolean {
  const w = document.documentElement.clientWidth;
  const h = document.documentElement.clientHeight;
  const sw = Math.min(screen.width, screen.availWidth || screen.width);
  const sh = Math.min(screen.height, screen.availHeight || screen.height);
  if (!sw || !sh) return false;
  // a landscape phone reports its portrait width on some browsers: compare the same side
  const across = w >= h ? Math.max(sw, sh) : Math.min(sw, sh);
  const down = w >= h ? Math.min(sw, sh) : Math.max(sw, sh);
  if (w < across * 0.75) return true;
  return h < down * (touch() ? 0.45 : 0.6);
}

/** The browser's own panels take a large part of the window (dev tools docked to the side or bottom). Log only. */
export function devtoolsLikelyOpen(): boolean {
  if (touch() || document.fullscreenElement) return false;
  return window.outerWidth - window.innerWidth > 240 || window.outerHeight - window.innerHeight > 320;
}
