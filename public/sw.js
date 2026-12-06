// Pass-through worker: Chrome only offers "Install app" for a site with a fetch handler. Nothing is cached,
// so staff always get the live dashboard. ponytail: add offline caching here if the dashboard ever needs it.
self.addEventListener('fetch', () => {});
