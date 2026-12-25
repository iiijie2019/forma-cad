type PageName = "cad" | "ski";

const navButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".main-nav-btn"));
const pages = Array.from(document.querySelectorAll<HTMLElement>("[data-page-panel]"));

function pageFromHash(): PageName {
  return window.location.hash === "#ski" ? "ski" : "cad";
}

function activatePage(page: PageName, updateHash = false): void {
  document.documentElement.dataset.page = page;

  for (const button of navButtons) {
    const active = button.dataset.page === page;
    button.classList.toggle("active", active);
    button.setAttribute("aria-current", active ? "page" : "false");
  }

  for (const panel of pages) {
    panel.hidden = panel.dataset.pagePanel !== page;
  }

  if (updateHash && window.location.hash !== `#${page}`) {
    window.history.replaceState(null, "", `#${page}`);
  }

  window.dispatchEvent(new CustomEvent("forma:pagechange", { detail: { page } }));
}

for (const button of navButtons) {
  button.addEventListener("click", () => {
    const page = button.dataset.page;
    if (page === "cad" || page === "ski") activatePage(page, true);
  });
}

window.addEventListener("hashchange", () => activatePage(pageFromHash()));

activatePage(pageFromHash(), true);
