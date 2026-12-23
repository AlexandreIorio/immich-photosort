import {
  Directive,
  ElementRef,
  HostListener,
  Injectable,
  Input,
  inject,
} from "@angular/core";

// A single overlay avoids clipping inside scrollable grids and cards.
@Injectable({ providedIn: "root" })
class Tooltip {
  private active?: HTMLElement;
  private cleanup?: AbortController;
  private bubble = document.createElement("div");
  constructor() {
    this.bubble.id = "app-tip";
    this.bubble.setAttribute("role", "tooltip");
  }
  hide(anchor?: HTMLElement) {
    if (anchor && anchor !== this.active) return;
    this.cleanup?.abort();
    this.active?.removeAttribute("aria-describedby");
    this.bubble.remove();
    this.active = undefined;
  }
  show(anchor: HTMLElement, text: string) {
    this.hide();
    if (!text || !anchor.isConnected) return;
    this.active = anchor;
    const box = anchor.getBoundingClientRect();
    const tip = this.bubble;
    tip.textContent = text;
    document.body.append(tip);
    anchor.setAttribute("aria-describedby", tip.id);
    const x = box.left + (box.width - tip.offsetWidth) / 2;
    const y = box.top - tip.offsetHeight - 8;
    tip.style.left =
      Math.max(12, Math.min(innerWidth - tip.offsetWidth - 12, x)) + "px";
    tip.style.top =
      (y >= 8
        ? y
        : Math.min(box.bottom + 8, innerHeight - tip.offsetHeight - 8)) + "px";
    this.cleanup = new AbortController();
    const options = { signal: this.cleanup.signal, capture: true };
    window.addEventListener("scroll", () => this.hide(), options);
    window.addEventListener("resize", () => this.hide(), options);
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") this.hide();
      },
      options,
    );
    window.addEventListener(
      "pointerdown",
      (e) => {
        if (!anchor.contains(e.target as Node)) this.hide();
      },
      options,
    );
  }
}

@Directive({ selector: "[hint]" })
export class Hint {
  private tooltip = inject(Tooltip);
  private anchor: HTMLElement = inject(ElementRef).nativeElement;
  private timer?: number;
  @Input() hint = "";
  @HostListener("mouseenter")
  hover() {
    this.timer = window.setTimeout(() => this.show(), 300);
  }
  @HostListener("focusin")
  show() {
    clearTimeout(this.timer);
    this.tooltip.show(this.anchor, this.hint);
  }
  @HostListener("click")
  click() {
    if (this.anchor.matches(".lock,.help-dot")) this.show();
    else this.hide();
  }
  @HostListener("mouseleave")
  @HostListener("focusout")
  hide() {
    clearTimeout(this.timer);
    this.tooltip.hide(this.anchor);
  }
  ngOnChanges() {
    this.hide();
  }
  ngOnDestroy() {
    this.hide();
  }
}
