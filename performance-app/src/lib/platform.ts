/** iPhone and iPad. iPads say they are a Mac, but only they have a touch screen. */
export const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

/** Opened from the home screen, so there is no address bar. */
export const installed = () => matchMedia('(display-mode: standalone)').matches
