// Runs only on the same-origin response to a successful password submission.
(() => {
  const { key, next } = document.body.dataset;
  if (!key) return;
  document.body.removeAttribute("data-key");
  const target = new URL(next || "/", location.origin);
  try {
    localStorage.setItem("staker.sessionKey", key);
    location.replace(target.origin === location.origin ? target.href : "/");
  } catch {
    document.body.textContent =
      "Enable browser storage for this console, then return to the login screen.";
  }
})();
