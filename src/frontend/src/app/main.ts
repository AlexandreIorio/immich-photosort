import "@angular/compiler";
import {
  Component,
  ChangeDetectorRef,
  inject,
  HostListener,
} from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import { FormsModule } from "@angular/forms";
import { CommonModule } from "@angular/common";
import { HubConnectionBuilder, HubConnection } from "@microsoft/signalr";
import { translate } from "./i18n";
import { Hint } from "./hint";
import template from "./app.html";

type PendingPhoto = {
  id: string;
  album: string;
  albumName: string;
  name: string;
  mine: boolean;
  at: string;
};
type Row = {
  id: string;
  ownerId: string;
  fileCreatedAt: string;
  isImage: boolean;
  restricted?: boolean;

  latitude?: number;
  longitude?: number;
  livePhotoVideoId?: string;
};
const defaults = () => ({
  lang: navigator.language.startsWith("fr") ? "fr" : "en",
  theme: "system",
  dateFormat: Intl.DateTimeFormat().resolvedOptions().locale,
  keyPromptSeen: false,
  reverse: false,
  Suggestions: true,
  Gap: 5,
  Duration: 60,
  GPS: true,
  Distance: 100,
  Multiple: true,
});
@Component({
  selector: "photo-sort",
  imports: [FormsModule, CommonModule, Hint],
  template,
})
class App {
  cd = inject(ChangeDetectorRef);
  prefs = defaults();
  tab = crypto
    .getRandomValues(new Uint8Array(16))
    .reduce((s, b) => s + b.toString(16).padStart(2, "0"), "")
    .replace(/^(........)(....)(....)(....)/, "$1-$2-$3-$4-");
  email = "";
  password = "";
  secret = "";
  consent = false;
  err = "";
  notice = "";
  busy = false;
  offline = false;
  loading = true;
  me: any;
  status: any;
  album: any;
  sync: any = {};
  info: any;
  albums: any[] = [];
  users: { name: string; me: boolean; online: boolean }[] = [];
  private dashboardSequence = 0;
  async loadDashboard() {
    const sequence = ++this.dashboardSequence;
    const data = await this.api("albums?withPresence=true");
    if (sequence !== this.dashboardSequence || this.album) return;
    this.albums = data.albums;
    this.users = data.users;
  }
  settings = false;
  query = "";
  category = "All";
  rows: Row[] = [];
  list: Row[] = [];
  selected: Row[] = [];
  group: Row[] = [];
  saved: Row[] = [];
  suggest: Row[] = [];
  current?: Row;
  filter = "all";
  filters = ["all", "none", "keep", "reject", "blocked", "hourglasses"];
  counts: Record<string, number> = {};
  history: { id: string; rev: number; value: string }[][] = [];
  grid = true;
  review = false;
  summary: any[] = [];
  details = false;
  controls = true;
  linked = false;
  zoom: Record<string, number> = {};
  video = false;
  failed = false;
  offset = 0;
  cols = 4;
  connection?: HubConnection;
  sequence = 0;
  timer = 0;
  t = (key: string) => translate(this.prefs.lang, key);
  mark = (r: Row) => this.sync.marks?.[r.id] || {};
  value = (r: Row) => this.mark(r).value || "none";
  keyPrompt = false;
  generating = false;
  journal = false;
  dateExample = new Date(2026, 10, 23, 16, 30);
  dateFormats = [
    ...new Set([
      Intl.DateTimeFormat().resolvedOptions().locale,
      "fr-CH",
      "fr-FR",
      "en-GB",
      "en-US",
      "sv-SE",
    ]),
  ];
  private formatters = new Map<string, Intl.DateTimeFormat>();
  date(input: string | Date, locale = this.prefs.dateFormat) {
    let format = this.formatters.get(locale);
    if (!format) {
      format = new Intl.DateTimeFormat(locale, {
        dateStyle: "short",
        timeStyle: "short",
      });
      this.formatters.set(locale, format);
    }
    return format.format(new Date(input));
  }
  dismissKey() {
    this.keyPrompt = false;
    this.consent = false;
    this.prefs.keyPromptSeen = true;
    this.save();
  }
  get processing() {
    return this.rows.filter((r) => this.mark(r).result === "queued").length;
  }
  get entries() {
    return this.rows.filter((r) => this.mark(r).blocked || this.mark(r).result);
  }
  reason(r: Row) {
    const result = this.mark(r).result;
    if (result === "missing" && this.hasKey(r)) return "revalidate";
    if (result === "disabled" && this.status?.enabled) return "revalidate";
    return result || (!this.hasKey(r) ? "missing" : "restricted");
  }
  hasKey = (r: Row) => this.sync.owners?.includes(r.ownerId);
  gridDetails = false;
  modifier = false;
  touchSelect = false;
  anchor?: Row;
  holdTimer = 0;
  holdStart?: PointerEvent;
  held?: Row;
  metadata: Record<string, any> = {};
  expanded = new Set<string>();
  get rowHeight() {
    return this.gridDetails ? 216 : 160;
  }
  owner(r: Row) {
    return (
      this.metadata[r.id]?.owner || this.album.names?.[r.ownerId] || r.ownerId
    );
  }
  author(r: Row) {
    return this.value(r) === "none" ? "" : this.mark(r).name;
  }
  frozen = (r: Row) =>
    !!this.mark(r).locked ||
    ["queued", "uncertain"].includes(this.mark(r).result);
  lockReason(r: Row) {
    const m = this.mark(r);
    if (m.locked) return "locked";
    if (this.frozen(r)) return m.result;
    if (r.restricted || m.restricted || this.metadata[r.id]?.restricted)
      return "restricted";
    if (!this.hasKey(r)) return "missing";
    if (m.blocked) return this.reason(r);
    return "";
  }
  renew = false;
  get selecting() {
    return this.modifier || this.touchSelect || this.selected.length > 0;
  }
  clearSelection() {
    this.selected = [];
    this.anchor = undefined;
    this.touchSelect = false;
    this.held = undefined;
    this.cancelHold();
  }
  select(r: Row, range = false, add = false) {
    const start = this.anchor ? this.list.indexOf(this.anchor) : -1;
    if (range && start >= 0) {
      const end = this.list.indexOf(r);
      const slice = this.list.slice(
        Math.min(start, end),
        Math.max(start, end) + 1,
      );
      this.selected = add ? [...new Set([...this.selected, ...slice])] : slice;
    } else {
      this.toggle(this.selected, r);
      this.anchor = this.selected.includes(r) ? r : this.selected.at(-1);
    }
    if (!this.selected.length) this.clearSelection();
  }
  tileClick(e: MouseEvent, r: Row) {
    if (this.held === r) {
      this.held = undefined;
      return;
    }
    if (e.shiftKey || e.ctrlKey || e.metaKey || this.touchSelect)
      this.select(r, e.shiftKey, e.ctrlKey || e.metaKey);
    else this.pick(r);
  }
  startHold(e: PointerEvent, r: Row) {
    this.held = undefined;
    this.cancelHold();
    if (e.pointerType === "mouse" || !e.isPrimary) return;
    this.holdStart = e;
    this.holdTimer = window.setTimeout(() => {
      this.select(r);
      this.touchSelect = this.selected.length > 0;
      this.held = r;
      this.cd.markForCheck();
    }, 480);
  }
  holdMove(e: PointerEvent) {
    const a = this.holdStart;
    if (a && Math.hypot(e.clientX - a.clientX, e.clientY - a.clientY) > 10)
      this.cancelHold();
  }
  cancelHold() {
    clearTimeout(this.holdTimer);
    this.holdStart = undefined;
  }
  @HostListener("window:keyup", ["$event"])
  modifiers(e: KeyboardEvent) {
    this.modifier = e.ctrlKey || e.shiftKey || e.metaKey;
  }
  @HostListener("window:blur")
  resetInput() {
    this.modifier = false;
    this.cancelHold();
    this.pan = undefined;
  }
  @HostListener("window:resize")
  resizeGrid() {
    this.cols = Math.max(
      2,
      Math.floor((Math.min(innerWidth, 1200) - 40) / 155),
    );
    this.measureGrid();
  }
  measureGrid() {
    const el = document.querySelector(".tiles");
    this.offset =
      Math.max(0, Math.floor((el?.scrollTop || 0) / this.rowHeight) - 1) *
      this.cols;
  }
  async loadInfo(r: Row) {
    const cache = this.metadata;
    const data = await this.api("info/" + r.id);
    cache[r.id] = data;
    return data;
  }
  toggleDetails(r: Row) {
    if (this.expanded.delete(r.id)) return;
    this.expanded.add(r.id);
    this.run(async () => {
      await this.loadInfo(r);
    });
  }

  private pan?: { x: number; y: number; left: number; top: number; id: number };
  private dragged = false;
  private lastPane?: HTMLElement;
  private targets = new WeakMap<HTMLElement, [number, number]>();
  startPan(e: PointerEvent, r: Row) {
    this.dragged = false;
    if (e.pointerType !== "mouse" || e.button !== 0 || this.zoom[r.id] !== 2)
      return;
    const pane = e.currentTarget as HTMLElement;
    pane.setPointerCapture(e.pointerId);
    this.pan = {
      x: e.clientX,
      y: e.clientY,
      left: pane.scrollLeft,
      top: pane.scrollTop,
      id: e.pointerId,
    };
  }
  movePan(e: PointerEvent) {
    const p = this.pan;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    if (!this.dragged && Math.hypot(dx, dy) < 4) return;
    this.dragged = true;
    (e.currentTarget as HTMLElement).scrollTo(p.left - dx, p.top - dy);
  }
  endPan() {
    this.pan = undefined;
  }
  compareZoom(e: MouseEvent, r: Row) {
    if (this.dragged) {
      this.dragged = false;
      return;
    }
    this.lastPane = e.currentTarget as HTMLElement;
    this.magnify(r);
  }
  setLinked(enabled: boolean) {
    this.linked = enabled;
    if (!enabled) return;
    const source =
      this.lastPane || document.querySelector<HTMLElement>(".compare .zoom");
    if (!source) return;
    const level = this.zoom[source.dataset["asset"]!] || 1;
    for (const x of this.group) this.zoom[x.id] = level;
    requestAnimationFrame(() => this.follow(source));
  }
  scrollPane(e: Event) {
    const source = e.currentTarget as HTMLElement;
    const expected = this.targets.get(source);
    this.targets.delete(source);
    if (
      expected &&
      Math.abs(expected[0] - source.scrollLeft) < 1 &&
      Math.abs(expected[1] - source.scrollTop) < 1
    )
      return;
    this.lastPane = source;
    this.follow(source);
  }
  private follow(source: HTMLElement) {
    if (!this.linked || !source.isConnected) return;
    const x =
      source.scrollLeft / Math.max(1, source.scrollWidth - source.clientWidth);
    const y =
      source.scrollTop / Math.max(1, source.scrollHeight - source.clientHeight);
    for (const pane of document.querySelectorAll<HTMLElement>(
      ".compare .zoom",
    )) {
      if (pane === source) continue;
      const left = x * (pane.scrollWidth - pane.clientWidth),
        top = y * (pane.scrollHeight - pane.clientHeight);
      pane.scrollTo(left, top);
      this.targets.set(pane, [pane.scrollLeft, pane.scrollTop]);
    }
  }
  get height() {
    return this.rowHeight * Math.ceil(this.list.length / this.cols);
  }

  get mineCount() {
    return this.summary.filter((i) => this.sync.marks[i.id]?.mine).length;
  }
  get votes() {
    return this.sync.people?.filter((p: any) => p.vote).length;
  }
  get editable() {
    return (
      ["owner", "editor"].includes(this.sync.role) &&
      !this.offline &&
      !this.busy
    );
  }
  get waiting() {
    return this.sync.people?.find((p: any) => p.me && p.vote);
  }
  get unsafe() {
    return !this.me?.guard || !this.status?.trash;
  }
  get slice() {
    return this.list.slice(this.offset, this.offset + this.cols * 10);
  }
  async api(path: string, data?: unknown) {
    let res: Response;
    try {
      res = await fetch(
        "/api/" + path,
        data === undefined
          ? {}
          : {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Requested-With": "XMLHttpRequest",
              },
              body: JSON.stringify(data),
            },
      );
    } catch {
      this.offline = true;
      throw Error("offline");
    }
    const json = await res.text();
    const obj = json ? JSON.parse(json) : null;
    if (!res.ok) {
      if (res.status === 401) {
        if (!this.me && path === "me") return Promise.reject(Error("initial"));
        this.me = null;
        this.album = null;
        void this.connection?.stop();
      }
      throw Error(obj?.error || "remote");
    }
    return obj;
  }
  async run(fn: () => Promise<void>) {
    this.err = "";
    try {
      await fn();
    } catch (e) {
      this.err =
        e instanceof Error && /^[a-z]+$/.test(e.message) ? e.message : "remote";
    } finally {
      if (this.err === "initial") this.err = "";
      this.loading = false;
      this.cd.markForCheck();
    }
  }
  pendingView = false;
  pendingFilter = "all";
  pendingPhotos: PendingPhoto[] = [];
  pendingLoading = false;
  private pendingSequence = 0;
  private fetchingPending = false;
  private tick = 0;
  private checkAt = Infinity;
  seconds(p: any) {
    return Math.max(0, Math.ceil((p.until - this.tick) / 1000));
  }
  filteredPending(filter: string) {
    return this.pendingPhotos.filter(
      (p) => filter === "all" || p.mine === (filter === "myPending"),
    );
  }
  async loadPending() {
    if (this.fetchingPending) return;
    this.fetchingPending = true;
    const seq = ++this.pendingSequence;
    try {
      const photos = await this.api("hourglasses");
      if (seq !== this.pendingSequence || this.album) return;
      this.pendingPhotos = photos;
      this.offline = false;
    } finally {
      if (seq === this.pendingSequence) {
        this.pendingLoading = false;
        this.fetchingPending = false;
      }
    }
  }
  runPendingRefresh() {
    this.run(() => this.loadPending());
  }
  showPending() {
    this.pendingView = true;
    this.pendingFilter = "all";
    this.run(() => this.loadPending());
  }
  resumePending(photo: PendingPhoto) {
    const album = this.albums.find((a) => a.id === photo.album);
    if (album) this.open(album, false, photo.id);
    else
      this.run(async () => {
        this.albums = await this.api("albums");
        const a = this.albums.find((x) => x.id === photo.album);
        if (a) this.open(a, false, photo.id);
        else throw Error("changed");
      });
  }
  @HostListener("window:pagehide")
  leavePage() {
    if (this.album)
      navigator.sendBeacon(
        "/api/leave/" + this.album.id,
        new Blob([JSON.stringify({ tab: this.tab })], {
          type: "application/json",
        }),
      );
  }
  ngOnInit() {
    setInterval(() => {
      if (!this.album || !this.review || !Number.isFinite(this.checkAt)) return;
      this.tick = performance.now();
      this.cd.markForCheck();
      if (this.tick >= this.checkAt && !this.busy && !this.offline) {
        this.checkAt = Infinity;
        this.pulse();
      }
    }, 250);
    this.init();
    setInterval(() => {
      if (this.me && !this.busy)
        this.run(async () => {
          if (this.album) await this.refresh();
          else if (this.offline && !this.pendingView) await this.home();
          else if (!this.settings && !this.keyPrompt) {
            if (!this.pendingView && this.connection?.state !== "Connected")
              await this.loadDashboard();
            await this.loadPending();
          }
        });
    }, 8000);
  }
  init() {
    this.run(async () => {
      this.status = await this.api("status");
      this.err = "";
      await this.home();
      if (!this.me) return;
      if (!this.connection || this.connection.state === "Disconnected") {
        const c = (this.connection = new HubConnectionBuilder()
          .withUrl("/updates")
          .withAutomaticReconnect()
          .build());
        c.on("presence", () => {
          if (this.me && !this.album && !this.settings && !this.pendingView)
            this.run(() => this.loadDashboard());
        });
        c.on("refresh", () => {
          clearTimeout(this.timer);
          this.timer = window.setTimeout(
            () =>
              this.run(async () => {
                if (this.album) await this.refresh();
                else if (this.pendingView && !this.settings)
                  await this.loadPending();
                else if (!this.settings && !this.keyPrompt && this.me)
                  await this.home();
              }),
            130,
          );
        });
        c.onreconnected(() => this.reconnect());
        await c.start().catch(() => {});
      }
    });
  }
  @HostListener("window:offline") lost() {
    this.offline = true;
  }
  @HostListener("window:online") reconnect() {
    if (this.album) this.open(this.album, true);
    else if (this.pendingView) this.run(() => this.loadPending());
    else this.init();
  }
  async home() {
    this.album = null;
    this.pendingView = false;
    this.pendingPhotos = [];
    this.pendingLoading = true;
    this.fetchingPending = false;
    this.pendingSequence++;
    this.settings = false;
    this.renew = false;
    this.group = [];
    this.review = false;
    this.notice = "";
    this.secret = "";
    this.consent = false;
    this.me = await this.api("me");
    if (!this.me) return;
    this.prefs = { ...defaults(), ...this.me.prefs };
    if (!this.dateFormats.includes(this.prefs.dateFormat))
      this.dateFormats.unshift(this.prefs.dateFormat);
    this.keyPrompt = !this.me.key && !this.prefs.keyPromptSeen;
    if (!this.me.prefs?.dateFormat) {
      if (this.me.key) this.prefs.keyPromptSeen = true;
      await this.api("preferences", this.prefs);
    }
    this.theme();
    await this.loadDashboard();
    this.offline = false;
    if (!this.album) this.runPendingRefresh();
  }
  back() {
    this.run(async () => {
      if (this.album) await this.release();
      await this.home();
    });
  }
  login() {
    this.run(async () => {
      let password = this.password;
      this.password = "";
      await this.api("login", { email: this.email, password });
      this.init();
    });
  }
  logout() {
    this.run(async () => {
      try {
        await this.api("logout", {});
      } finally {
        location.reload();
      }
    });
  }
  theme() {
    document.documentElement.lang = this.prefs.lang;
    document.documentElement.dataset["theme"] =
      this.prefs.theme === "system" ? "" : this.prefs.theme;
  }
  save() {
    this.theme();
    this.run(async () => {
      await this.api("preferences", this.prefs);
      if (this.album) this.build();
    });
  }
  guard() {
    if (this.me.guard && !confirm(this.t("unsafe"))) return;
    this.run(async () => {
      await this.api("guard/" + !this.me.guard, {});
      this.me = await this.api("me");
    });
  }
  key(mode: string) {
    if (this.generating) return;
    this.generating = true;
    this.run(async () => {
      try {
        let data = { secret: this.secret, consent: this.consent };
        this.secret = "";
        let result = await this.api("key/" + mode, data);
        if (
          result?.warning &&
          confirm(result.warning + " — " + this.t("extra"))
        )
          await this.api("key/" + mode, { ...data, accept: result.warning });
        this.me = await this.api("me");
        this.consent = false;
        this.renew = false;
        if (this.keyPrompt && this.me.key) this.dismissKey();
      } finally {
        this.generating = false;
      }
    });
  }
  detailId: string | null = null;
  get detailAlbum() {
    return this.detailId && this.albums.find((a) => a.id === this.detailId);
  }
  get visible() {
    return this.albums.filter(
      (a) =>
        a.name.toLowerCase().includes(this.query.toLowerCase()) &&
        (this.category === "All" ||
          (this.category === "Owned" ? a.role === "owner" : a.shared)),
    );
  }
  open(a: any, resume = false, focusId?: string) {
    this.run(async () => {
      this.loading = true;
      this.album = a;
      this.pendingView = false;
      this.pendingSequence++;
      this.sync = {};
      this.metadata = {};
      this.expanded.clear();
      this.review = false;
      this.group = [];
      this.clearSelection();
      this.history = [];
      this.offset = 0;
      this.grid = true;
      this.cols = Math.max(
        2,
        Math.floor((Math.min(innerWidth, 1200) - 40) / 155),
      );
      this.journal = false;
      this.rows = [];
      this.list = [];
      this.notice = "";
      if (!resume) {
        this.filter = "all";
        this.current = undefined;
      }
      const data = await this.api("album/" + a.id);
      if (this.album !== a) return;
      this.rows = data.rows;
      for (const r of this.rows)
        if (!/(Z|[+-]\d\d:?\d\d)$/.test(r.fileCreatedAt))
          r.fileCreatedAt += "Z";
      a.names = data.names;
      await this.refresh();
      if (focusId && this.album === a) {
        const target = this.list.find((r) => r.id === focusId);
        if (target) {
          this.grid = false;
          this.show(target);
        } else this.notice = "changed";
      }
      await this.refresh();
    });
  }
  owners() {
    return [...new Set(this.rows.map((r) => r.ownerId))];
  }
  async release() {
    const album = this.album;
    this.album = null;
    this.sequence++;
    await this.api("leave/" + album.id, { tab: this.tab });
  }
  async refresh() {
    if (!this.album) return;
    const seq = ++this.sequence,
      a = this.album;
    const data = await this.api("sync/" + a.id, {
      tab: this.tab,
      owners: this.owners(),
      connection: this.connection?.connectionId,
      id:
        !this.grid &&
        !this.group.length &&
        !this.review &&
        !this.journal &&
        this.filter === "none"
          ? this.current?.id
          : null,
    });
    if (this.album !== a || seq !== this.sequence) return;
    const removed = this.rows.length;
    this.rows = this.rows.filter((r) => data.marks[r.id]);
    a.count -= removed - this.rows.length;
    this.group = this.group.filter((r) => data.marks[r.id]);
    this.selected = this.selected.filter((r) => data.marks[r.id]);
    this.saved = this.saved.filter((r) => data.marks[r.id]);
    const before = this.current;
    this.tick = performance.now();
    this.checkAt = Infinity;
    for (const p of data.people) {
      if (p.presence.online || p.presence.expired) continue;
      p.until = this.tick + p.presence.remainingMs;
      this.checkAt = Math.min(this.checkAt, p.until);
    }
    this.sync = data;
    if (this.review) this.updateSummary();
    this.me.guard = data.guard;
    this.offline = false;
    this.build();
    if (
      before !== this.current &&
      this.current &&
      this.filter === "none" &&
      this.editable
    )
      this.pulse();
  }
  build() {
    const index = this.current ? this.list.indexOf(this.current) : 0;
    const matches = (r: Row, f: string) => {
      if (f === "hourglasses") return this.mark(r).hourglass;
      if (f === "blocked") return this.mark(r).blocked;
      return f === "all" || this.value(r) === f;
    };
    for (const f of this.filters)
      this.counts[f] = this.rows.filter((r) => matches(r, f)).length;
    this.list = this.rows
      .filter((r) => matches(r, this.filter))
      .sort(
        (a, b) =>
          (Date.parse(a.fileCreatedAt) - Date.parse(b.fileCreatedAt) ||
            a.id.localeCompare(b.id)) * (this.prefs.reverse ? -1 : 1),
      );
    if (this.grid || this.group.length) return;
    const free = (r: Row) =>
      this.filter !== "none" ||
      !this.mark(r).locked ||
      this.sync.role === "viewer";
    if (
      !this.current ||
      !this.list.includes(this.current) ||
      !free(this.current)
    ) {
      this.show(
        this.list.slice(Math.max(index, 0)).find(free) || this.list.find(free),
      );
    } else this.suggestions();
  }
  show(r?: Row) {
    this.current = r;
    this.details = false;
    this.info = null;
    this.zoom = {};
    this.video = false;
    this.failed = false;
    this.controls = true;
    this.suggestions();
    if (r)
      this.run(async () => {
        const info = await this.loadInfo(r);
        if (this.current === r) this.info = info;
      });
  }
  pick(r: Row) {
    this.grid = false;
    this.show(r);
    this.pulse();
  }
  pulse() {
    this.run(() => this.refresh());
  }
  change(f: string) {
    this.filter = f;
    this.offset = 0;
    this.clearSelection();
    this.build();
    this.pulse();
  }
  move(n: number) {
    if (!this.current) return;
    let i = this.list.indexOf(this.current) + n;
    while (
      this.list[i] &&
      this.mark(this.list[i]).locked &&
      this.filter === "none"
    )
      i += n;
    if (this.list[i]) this.pick(this.list[i]);
  }
  mosaic() {
    this.cols = Math.max(
      2,
      Math.floor((Math.min(innerWidth, 1200) - 40) / 155),
    );
    this.grid = !this.grid;
    if (this.grid) {
      const top =
        Math.floor(Math.max(0, this.list.indexOf(this.current!)) / this.cols) *
        this.rowHeight;
      setTimeout(() => {
        const el = document.querySelector(".tiles");
        if (el) el.scrollTop = top;
      });
    } else this.build();
    this.pulse();
  }
  toggle(arr: Row[], r: Row) {
    const i = arr.indexOf(r);
    if (i < 0) arr.push(r);
    else arr.splice(i, 1);
  }
  compare(rows: Row[]) {
    this.lastPane = undefined;
    this.expanded.clear();
    this.dragged = false;
    this.group = [...rows];
    this.saved = [];
    this.zoom = {};
    this.pulse();
  }
  magnify(r: Row) {
    const n = this.zoom[r.id] === 2 ? 1 : 2;
    for (const x of this.linked && this.group.length ? this.group : [r])
      this.zoom[x.id] = n;
  }
  dismissed = "";
  suggestions() {
    this.suggest = [];
    if (this.dismissed === this.current?.id) return;
    const p = this.prefs,
      r = this.current;
    if (!r || !p.Suggestions) return;
    let last = Date.parse(r.fileCreatedAt),
      start = last,
      anchor: Row | undefined;
    for (const x of this.list.slice(this.list.indexOf(r))) {
      if (!p.Multiple && x.ownerId !== r.ownerId) continue;
      const time = Date.parse(x.fileCreatedAt);
      if (
        !Number.isFinite(time) ||
        Math.abs(time - last) > p.Gap * 1000 ||
        Math.abs(time - start) > p.Duration * 1000
      )
        break;
      if (p.GPS && x.latitude != null && x.longitude != null) {
        anchor ??= x;
        const rad = Math.PI / 180;
        const d =
          12742000 *
          Math.asin(
            Math.sqrt(
              Math.sin(((x.latitude - anchor.latitude!) * rad) / 2) ** 2 +
                Math.cos(anchor.latitude! * rad) *
                  Math.cos(x.latitude * rad) *
                  Math.sin(((x.longitude - anchor.longitude!) * rad) / 2) ** 2,
            ),
          );
        if (d > p.Distance) break;
      }
      this.suggest.push(x);
      last = time;
    }
  }
  items(rows: Row[], value: string) {
    return rows.map((r) => ({
      id: r.id,
      rev: this.mark(r).rev || 0,
      value:
        value === "batch"
          ? this.saved.includes(r)
            ? "keep"
            : "reject"
          : value,
    }));
  }
  decide(rows: Row[], value: string) {
    if (!rows.length || !this.editable) return;
    if (rows.some(this.frozen)) {
      this.err = "locked";
      return;
    }
    if (
      ((value === "none" && rows.length > 1) || value === "batch") &&
      !confirm(
        this.t("global") +
          " " +
          this.t("Reject") +
          " " +
          (value === "batch" ? rows.length - this.saved.length : rows.length),
      )
    )
      return;
    this.notice = rows.some(
      (r) =>
        !this.hasKey(r) &&
        (value === "reject" || (value === "batch" && !this.saved.includes(r))),
    )
      ? "missing"
      : "";
    this.action("edit", this.items(rows, value));
  }
  undo() {
    if (this.history.length) this.action("edit", this.history.pop()!, true);
  }
  updateSummary() {
    this.summary = this.items(
      this.rows.filter((r) => this.value(r) === "reject"),
      "reject",
    );
  }
  finish() {
    this.journal = false;
    this.notice = "";
    this.updateSummary();
    this.review = true;
    this.pulse();
  }
  vote(mode: string) {
    if (
      mode === "cancel" ||
      confirm(this.t("global") + " " + this.t("approve") + " ?")
    )
      this.action(mode, this.summary);
  }
  action(
    mode: string,
    items: { id: string; rev: number; value: string }[],
    undo = false,
  ) {
    if (!this.editable) return;
    this.busy = true;
    this.run(async () => {
      try {
        const old = items.map((i) => ({
          ...i,
          value: this.sync.marks[i.id]?.value || "none",
        }));
        const revs = await this.api("action/" + this.album.id + "/" + mode, {
          items,
          tab: this.tab,
          connection: this.connection?.connectionId,
        });
        if (mode === "edit" && !undo)
          this.history.push(old.map((x, i) => ({ ...x, rev: revs[i] })));
        this.clearSelection();
        this.review = mode === "all" || mode === "mine";
        this.notice = mode === "edit" ? this.notice || "save" : "";
      } finally {
        this.busy = false;
        await this.refresh();
      }
    });
  }
  full() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  }
  start?: PointerEvent;
  dy = 0;
  lastTap = 0;
  down(e: PointerEvent, r: Row) {
    if (!e.isPrimary || this.zoom[r.id] === 2) {
      this.start = undefined;
      return;
    }
    this.start = e;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }
  drag(e: PointerEvent) {
    if (this.start) this.dy = e.clientY - this.start.clientY;
  }
  up(e: PointerEvent, r: Row) {
    const a = this.start;
    this.start = undefined;
    this.dy = 0;
    if (!a) return;
    const x = e.clientX - a.clientX,
      y = e.clientY - a.clientY;
    if (Math.max(Math.abs(x), Math.abs(y)) < 10) {
      if (e.timeStamp - this.lastTap < 300) this.magnify(r);
      else if (e.timeStamp - a.timeStamp > 500) this.details = true;
      else this.controls = !this.controls;
      this.lastTap = e.timeStamp;
    } else if (Math.abs(x) > Math.abs(y) && Math.abs(x) > 65)
      this.move(x < 0 ? 1 : -1);
    else if (Math.abs(y) > Math.abs(x) && Math.abs(y) > 75)
      this.decide([r], y < 0 ? "keep" : "reject");
  }
  @HostListener("window:keydown", ["$event"]) keyboard(e: KeyboardEvent) {
    this.modifiers(e);
    if (this.grid && e.key === "Escape") this.clearSelection();
    const r = this.current;
    if (
      !r ||
      !this.album ||
      this.grid ||
      this.review ||
      this.journal ||
      this.group.length ||
      this.zoom[r.id] === 2 ||
      /INPUT|SELECT|VIDEO|TEXTAREA/.test((e.target as HTMLElement).tagName)
    )
      return;
    if (e.ctrlKey && e.key === "z") this.undo();
    else if (e.key === "ArrowLeft") this.move(-1);
    else if (e.key === "ArrowRight") this.move(1);
    else if (e.key === "ArrowUp" || e.key === "ArrowDown")
      this.decide([r], e.key === "ArrowUp" ? "keep" : "reject");
    else if (e.key === "i") this.details = !this.details;
    else if (e.key === "f") this.full();
    else if (e.key === " ") {
      const v = document.querySelector("video");
      if (v) v.paused ? v.play() : v.pause();
    } else return;
    e.preventDefault();
  }
}
bootstrapApplication(App);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
