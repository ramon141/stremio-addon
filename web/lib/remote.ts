// Navegação pelas setas do controle remoto de TV.
const Direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as const;
type ArrowKey = keyof typeof Direction;

const WEBOS_BACK = 461;
const FOCUSABLE = "button:not(:disabled), a[href], input, label[for], [tabindex='0']";
const SIDEWAYS_PENALTY = 3;

const isArrow = (key: string): key is ArrowKey => key in Direction;
const center = (element: Element) => {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

function onKeyDown(event: KeyboardEvent): void {
  const dialogs = document.querySelectorAll("dialog[open]");
  const dialog = dialogs[dialogs.length - 1];

  if (event.keyCode === WEBOS_BACK) {
    event.preventDefault();
    dialog?.querySelector<HTMLElement>("[aria-label^='Fechar']")?.click();
    return;
  }
  // O player usa as setas para avançar e ajustar o volume.
  if (event.defaultPrevented || !isArrow(event.key) || dialog?.querySelector("video")) return;
  const [dx, dy] = Direction[event.key];
  const active = document.activeElement;
  if (dx !== 0 && active instanceof HTMLInputElement) return;

  const targets = [...(dialog ?? document).querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) => element !== active && element.getClientRects().length > 0,
  );
  const from = active && active !== document.body ? center(active) : { x: 0, y: 0 };
  let best: HTMLElement | undefined;
  let bestScore = Infinity;
  for (const target of targets) {
    const to = center(target);
    const forward = (to.x - from.x) * dx + (to.y - from.y) * dy;
    if (forward <= 1) continue;
    const sideways = Math.abs((to.x - from.x) * dy) + Math.abs((to.y - from.y) * dx);
    const score = forward + sideways * SIDEWAYS_PENALTY;
    if (score < bestScore) [best, bestScore] = [target, score];
  }
  if (!best) return;
  event.preventDefault();
  best.focus();
  best.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
}

export function enableRemote(): () => void {
  window.addEventListener("keydown", onKeyDown);
  return () => window.removeEventListener("keydown", onKeyDown);
}
