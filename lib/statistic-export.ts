import { toCanvas } from "html-to-image";
import { encodeTiff } from "./tiff";

export async function downloadStatistic(element: HTMLElement, filename: string) {
  await document.fonts.ready;
  // The backdrop behind the card, so its rounded corners keep the page colour around them.
  let backgroundColor = "#ffffff";
  for (let ancestor: HTMLElement | null = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
    const color = getComputedStyle(ancestor).backgroundColor;
    if (color !== "transparent" && color !== "rgba(0, 0, 0, 0)") {
      backgroundColor = color;
      break;
    }
  }
  // html-to-image deep-clones SVGs without resolving their descendant CSS.
  // Freeze computed styles in a separate copy, including SVG paths and local
  // custom properties, so selectors, dark mode and animations remain accurate.
  const clone = element.cloneNode(true) as HTMLElement;
  const originals = [element, ...element.querySelectorAll<HTMLElement | SVGElement>("*")];
  const copies = [clone, ...clone.querySelectorAll<HTMLElement | SVGElement>("*")];
  // ::before/::after rules can depend on ancestors the moved clone no longer has; freeze them too.
  const pseudoRules: string[] = [];
  originals.forEach((original, index) => {
    const copy = copies[index];
    const style = getComputedStyle(original);
    for (const property of Array.from(style)) {
      copy.style.setProperty(property, style.getPropertyValue(property));
    }
    copy.style.animation = "none";
    copy.style.transition = "none";
    if (original instanceof HTMLInputElement && copy instanceof HTMLInputElement) copy.value = original.value;
    for (const pseudo of ["::before", "::after"]) {
      const pseudoStyle = getComputedStyle(original, pseudo);
      if (pseudoStyle.content === "none" || pseudoStyle.content === "normal") continue;
      copy.setAttribute("data-export-node", String(index));
      const declarations = Array.from(pseudoStyle, (property) => `${property}:${pseudoStyle.getPropertyValue(property)}`).join(";");
      pseudoRules.push(`[data-export-node="${index}"]${pseudo}{${declarations}}`);
    }
  });
  clone.querySelectorAll("[data-export-exclude]").forEach((node) => node.remove());
  clone.style.margin = "0";
  clone.style.transform = "none";
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-100000px;top:0;pointer-events:none;";
  host.setAttribute("aria-hidden", "true");
  if (pseudoRules.length) {
    const style = document.createElement("style");
    style.textContent = pseudoRules.join("\n");
    host.appendChild(style);
  }
  host.appendChild(clone);
  document.body.appendChild(host);
  let canvas: HTMLCanvasElement;
  try {
    canvas = await toCanvas(clone, { pixelRatio: 2 });
  } finally {
    host.remove();
  }
  // Composite onto the backdrop; toCanvas's backgroundColor would replace the card's own background.
  const flat = document.createElement("canvas");
  flat.width = canvas.width;
  flat.height = canvas.height;
  const context = flat.getContext("2d");
  if (!context) throw new Error("Grafik konnte nicht erstellt werden");
  context.fillStyle = backgroundColor;
  context.fillRect(0, 0, flat.width, flat.height);
  context.drawImage(canvas, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const blob = new Blob([encodeTiff(canvas.width, canvas.height, pixels.data)], { type: "image/tiff" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
