// Contact page: load the Calendly scheduler only when it is asked for, so its scripts stay off the page until then.
// Arriving on /contact/#book (old /book links, the redirect, the home page link) opens it straight away.
(() => {
  const trigger = document.querySelector("[data-calendly-url]");
  if (!trigger) return;

  const open = () => {
    const widget = document.createElement("div");
    widget.className = "calendly-inline-widget";
    widget.dataset.url = trigger.dataset.calendlyUrl;
    widget.dataset.resize = "true";
    widget.tabIndex = -1;
    trigger.replaceWith(widget);

    const script = document.createElement("script");
    script.src = "https://assets.calendly.com/assets/external/widget.js";
    script.async = true;
    document.head.appendChild(script);

    widget.focus({ preventScroll: true });
  };

  trigger.addEventListener("click", (event) => {
    event.preventDefault();
    open();
  });

  if (location.hash === "#book") open();
})();
