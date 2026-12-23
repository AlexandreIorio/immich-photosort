self.addEventListener("fetch", (event) => {
  if (
    ["/app.js", "/app.css", "/icon.svg"].includes(
      new URL(event.request.url).pathname,
    )
  )
    event.respondWith(fetch(event.request));
});
