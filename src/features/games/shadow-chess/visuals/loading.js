// Match the initial React fallback while the renderer and soundtrack load.
export function loadingScreen() {
  const screen = document.createElement("div");
  screen.className = "sc-chess-loader";
  screen.setAttribute("role", "status");
  const title = document.createElement("strong");
  title.textContent = "Shadow Chess";
  const track = document.createElement("i");
  track.setAttribute("aria-hidden", "true");
  track.append(document.createElement("b"));
  screen.append(title, track, "Loading…");
  return screen;
}
