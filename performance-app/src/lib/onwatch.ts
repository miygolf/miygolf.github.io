// The plain address on a watch opens the watch screen: nobody wants to type more than needed there.
// Imported before the router, which reads the address as soon as it loads.
if (Math.max(screen.width, screen.height) < 320 && location.pathname === import.meta.env.BASE_URL) history.replaceState(null, '', import.meta.env.BASE_URL + 'watch')
