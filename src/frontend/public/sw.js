self.addEventListener("fetch", (event) => {
  if (
    [
      "/app.js",
      "/app.css",
      "/immish-48.png",
      "/immish-192.png",
      "/immish-512.png",
    ].includes(new URL(event.request.url).pathname)
  )
    event.respondWith(fetch(event.request));
});
