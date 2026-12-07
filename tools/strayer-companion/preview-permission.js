document.getElementById("grant").addEventListener("click", async () => {
  // Chrome requires this call directly inside the extension page's user gesture.
  try {
    const granted = await chrome.permissions.request({ origins: ["<all_urls>"] });
    document.getElementById("status").textContent = granted ? "Optional permission granted. Return to Teaching Assistant and refresh the intended thumbnail." : "Permission was not granted. You can use a toolbar click on the intended tab instead.";
  } catch { document.getElementById("status").textContent = "Chrome could not grant permission. Use the companion toolbar on the intended tab instead."; }
});
document.getElementById("revoke").addEventListener("click", async () => {
  await chrome.permissions.remove({ origins: ["<all_urls>"] });
  document.getElementById("status").textContent = "Optional all-sites permission removed. Opening windows and the toolbar alternative remain available.";
});
