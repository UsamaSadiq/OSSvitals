(function () {
  var stored = null;
  var tenantCss = null;
  try {
    stored = window.localStorage.getItem("ossvitals-theme");
    tenantCss = window.localStorage.getItem("ossvitals-tenant-theme");
  } catch (e) {}
  var prefersLight = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
  var theme = stored === "light" || stored === "dark" ? stored : prefersLight ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", theme);
  // The tenant colours and font the app saved last visit (src/theme/tenantTheme.ts), painted before it loads. Only
  // declarations of the form the app writes are accepted.
  var colours = ':root:root\\[data-theme="(dark|light)"\\] \\{( --[a-z0-9-]+: #[0-9a-fA-F]{6};)+ \\}';
  var font = ":root:root:root \\{ --font-sans: var\\(--font-[a-z0-9-]+\\); \\}";
  if (tenantCss && new RegExp("^((" + colours + "|" + font + ")\\n?)+$").test(tenantCss)) {
    var style = document.createElement("style");
    style.id = "tenant-theme";
    style.textContent = tenantCss;
    document.head.appendChild(style);
  }
})();
