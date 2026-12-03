import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  CheckCheck,
  ChevronRight,
  Clock3,
  FileCheck2,
  FileSearch,
  Files,
  FlaskConical,
  HelpCircle,
  History,
  LayoutDashboard,
  LoaderCircle,
  LockKeyhole,
  Menu,
  Plus,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
  Download,
  AlertTriangle,
  PanelLeftClose,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { UploadCard } from "../features/upload/UploadCard";
import {
  ConfigurationProvider,
  ConfigurationSection,
  useConfiguration,
} from "../features/settings/Configuration";
import { SimpleResults } from "../features/comparison/SimpleResults";
import { OCRSummary } from "../features/comparison/OCRSummary";
import {
  APP_VERSION,
  DEFAULT_SETTINGS,
  type ComparisonResult,
  type Mode,
  type Progress,
  type Settings,
} from "../types";
import { ComparisonEngine } from "../engine/comparison";
import { formatBytes, download } from "../lib/utils";
import {
  clearLocalData,
  deleteHistory,
  getRetainedDocuments,
  listHistory,
  parseResults,
  saveHistory,
} from "../storage/history";
import type { ReportFormat } from "../engine/reporting/export";
import { AlignmentOverview } from "../features/comparison/AlignmentOverview";
import type { LayoutOverride } from "../engine/layout/types";
const BodyEditor = lazy(() =>
  import("../features/document-viewer/BodyEditor").then((m) => ({
    default: m.BodyEditor,
  })),
);
const Viewer = lazy(() =>
    import("../features/document-viewer/Viewer").then((m) => ({
      default: m.Viewer,
    })),
  ),
  Requirements = lazy(() =>
    import("../features/tor-analysis/Requirements").then((m) => ({
      default: m.Requirements,
    })),
  ),
  Lab = lazy(() =>
    import("../features/ocr-lab/Lab").then((m) => ({ default: m.Lab })),
  );
type Tab =
  | "new"
  | "results"
  | "viewer"
  | "requirements"
  | "history"
  | "settings"
  | "help"
  | "lab";
const titles: Record<Tab, [string, string]> = {
  new: ["New comparison", "A clearer view of every revision."],
  results: [
    "Comparison results",
    "Verified file evidence, from bytes to requirements.",
  ],
  viewer: ["Document viewer", "Inspect the source behind every difference."],
  requirements: ["Requirement changes", "Review the details that matter."],
  history: ["Comparison history", "Your work, stored only on this device."],
  settings: ["Settings", "Make the review process your own."],
  help: ["Help & methodology", "Understand how every finding is produced."],
  lab: [
    "OCR validation lab",
    "Test local recognition with real source evidence.",
  ],
};
const modes: {
  id: Mode;
  title: string;
  label: string;
  description: string;
  icon: typeof Files;
}[] = [
  {
    id: "quick",
    title: "Quick Verify",
    label: "BYTES ONLY",
    description: "File size, SHA-256 & direct byte comparison.",
    icon: ShieldCheck,
  },
  {
    id: "standard",
    title: "Standard Comparison",
    label: "RECOMMENDED",
    description:
      "Document-wide content alignment, local OCR as needed & visual evidence.",
    icon: Files,
  },
  {
    id: "deep",
    title: "Deep Analysis",
    label: "OCR + TOR",
    description: "Local OCR, clause matching & rule-based requirement review.",
    icon: Sparkles,
  },
];
function readSettings(): Settings {
  try {
    const saved = JSON.parse(
      localStorage.getItem("docinspect-settings") ?? "{}",
    );
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      ...(saved.preferenceVersion !== 3
        ? {
            ocrEngine: "openthai",
            processingScope: "body",
            preferenceVersion: 3,
          }
        : {}),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}
export function App() {
  return (
    <ConfigurationProvider>
      <Workspace />
    </ConfigurationProvider>
  );
}
function Workspace() {
  const {
    technical,
    open: configurationOpen,
    openSettings,
    closeSettings,
    setTechnical,
  } = useConfiguration();
  const [tab, setTab] = useState<Tab>("new"),
    [sidebar, setSidebar] = useState(false),
    [original, setOriginal] = useState<File | null>(null),
    [revised, setRevised] = useState<File | null>(null),
    [settings, setSettings] = useState(readSettings),
    [result, setResult] = useState<ComparisonResult | null>(null),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState<Progress>({
      stage: "",
      detail: "",
      value: 0,
    }),
    [records, setRecords] = useState<ComparisonResult[]>([]),
    [message, setMessage] = useState(""),
    [initialPair, setInitialPair] = useState(0),
    [initialAlignment, setInitialAlignment] = useState<string | undefined>(),
    [initialView, setInitialView] = useState<"logical" | "pages">("logical"),
    [reportFormat, setReportFormat] = useState<ReportFormat>(
      technical ? "json" : "pdf",
    ),
    [selectedOnly, setSelectedOnly] = useState(false),
    [exporting, setExporting] = useState(false),
    [confirmClear, setConfirmClear] = useState(false);
  const [layoutEdits, setLayoutEdits] = useState<LayoutOverride[]>([]),
    [showLayout, setShowLayout] = useState(false);
  const engine = useRef<ComparisonEngine | null>(null),
    importInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() === "n" &&
        !configurationOpen &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !(
          event.target instanceof HTMLElement &&
          event.target.closest("input,textarea,select,[contenteditable=true]")
        )
      ) {
        setTab("new");
        setSidebar(false);
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [configurationOpen]);
  useEffect(() => {
    try {
      localStorage.setItem("docinspect-settings", JSON.stringify(settings));
    } catch {
      /* Preferences still work in memory when browser storage is unavailable. */
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)"),
      apply = () =>
        document.documentElement.classList.toggle(
          "dark",
          settings.theme === "dark" ||
            (settings.theme === "system" && media.matches),
        );
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [settings]);
  const changeTab = (next: Tab) => {
    setTab(next);
    setSidebar(false);
    if (next === "history")
      void listHistory()
        .then(setRecords)
        .catch((e) => setMessage(String(e)));
  };
  async function compare() {
    if (!original || !revised || busy) return;
    setBusy(true);
    setShowLayout(false);
    setMessage("");
    setResult(null);
    engine.current = new ComparisonEngine();
    const r = await engine.current.compare(
      original,
      revised,
      settings,
      setProgress,
      { layoutOverrides: layoutEdits },
    );
    setResult(r);
    setInitialPair(0);
    setTab("results");
    setBusy(false);
    if (settings.history)
      try {
        await saveHistory(r, [original, revised]);
      } catch (e) {
        setMessage(
          `Comparison complete; local history could not be saved: ${String(e)}`,
        );
      }
  }
  function updateResult(next: ComparisonResult) {
    setResult(next);
    if (next.settings.history)
      void saveHistory(next).catch((e) => setMessage(String(e)));
  }
  async function exportCurrent() {
    if (!result) return;
    setExporting(true);
    try {
      const { exportReport } = await import("../engine/reporting/export");
      await exportReport(result, reportFormat, selectedOnly);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  }
  const nav = [
    ["new", Plus, "New comparison"],
    ["results", LayoutDashboard, "Overview"],
    ["viewer", FileSearch, "Document viewer"],
    ["requirements", SlidersHorizontal, "Requirement changes"],
    ["history", History, "Comparison history"],
  ] as const;
  const stats = result
    ? [
        [
          "Pages",
          `${result.original?.pages.length ?? "—"} / ${result.revised?.pages.length ?? "—"}`,
        ],
        [
          "Matched",
          result.matches.filter((m) => m.original && m.revised).length,
        ],
        [
          "Modified",
          result.matches.filter((m) => m.type === "MODIFIED").length,
        ],
        ["Added", result.matches.filter((m) => m.type === "ADDED").length],
        ["Removed", result.matches.filter((m) => m.type === "REMOVED").length],
        ["Moved", result.matches.filter((m) => m.moved).length],
        ["Uncertain", result.matches.filter((m) => m.ambiguous).length],
      ]
    : [];
  const files: [File, File] | null =
    original && revised ? [original, revised] : null;
  const exportControls = result && (
    <div className="export-controls">
      <Button
        variant="outline"
        size="sm"
        disabled={exporting}
        onClick={() => void exportCurrent()}
      >
        {exporting ? (
          <LoaderCircle size={15} className="spin" />
        ) : (
          <Download size={15} />
        )}
        {technical ? "Export report" : "ดาวน์โหลดรายงาน"}
      </Button>
    </div>
  );
  return (
    <div
      className={`app-shell ${technical ? "technical-interface" : "simple-interface"}`}
    >
      <aside className={`sidebar ${sidebar ? "open" : ""}`}>
        <a
          href="#"
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            changeTab("new");
          }}
        >
          <span className="brand-mark">
            <FileCheck2 size={22} />
          </span>
          <span>
            Doc<span className="brand-light">Inspect</span>
          </span>
          <span className="version-tag">MVP</span>
        </a>
        <div className="workspace">
          <span className="workspace-icon">
            <LockKeyhole size={16} />
          </span>
          <div>
            <b>Private workspace</b>
            <span>Local document review</span>
          </div>
          <PanelLeftClose size={16} />
        </div>
        <span className="nav-label">WORKSPACE</span>
        <nav>
          {nav
            .filter(
              ([id]) => technical || ["new", "results", "history"].includes(id),
            )
            .map(([id, Icon, label]) => (
              <button
                key={id}
                onClick={() => changeTab(id)}
                className={`nav-item ${tab === id ? "active" : ""}`}
                disabled={id !== "new" && id !== "history" && !result}
              >
                <Icon size={18} />
                <span>
                  {technical
                    ? label
                    : ({
                        new: "เริ่มเปรียบเทียบ",
                        results: "ผลเปรียบเทียบ",
                        history: "ประวัติ",
                      }[id as "new" | "results" | "history"] ?? label)}
                </span>
                {id === "new" && <span className="keycap">N</span>}
                {id === "requirements" && result && (
                  <span className="nav-count">
                    {
                      result.findings.filter(
                        (f) => (f.contentChange ?? f.type) !== "UNCHANGED",
                      ).length
                    }
                  </span>
                )}
              </button>
            ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-card">
            <ShieldCheck size={23} />
            <b>Private by design.</b>
            <p>
              Your documents stay on your device. Every comparison runs in your
              browser.
            </p>
            <span>
              <Check size={13} />
              No uploads. No external AI.
            </span>
          </div>
          {technical &&
            [
              [FlaskConical, "lab", "OCR validation lab"],
              [HelpCircle, "help", "Help & methodology"],
            ].map(([Icon, id, label]) => {
              const I = Icon as typeof HelpCircle;
              return (
                <button
                  key={String(id)}
                  onClick={() => changeTab(id as Tab)}
                  className={`nav-item ${tab === id ? "active" : ""}`}
                >
                  <I size={18} />
                  <span>{String(label)}</span>
                </button>
              );
            })}
          <div className="sidebar-footer">
            <span className="local-indicator" />
            100% client-side<span>v{APP_VERSION}</span>
          </div>
        </div>
      </aside>
      <div className="app-main">
        <header className="topbar">
          <div className="inline">
            <Button
              className="mobile-menu"
              variant="ghost"
              size="icon"
              aria-label="Toggle navigation"
              onClick={() => setSidebar(!sidebar)}
            >
              <Menu size={20} />
            </Button>
            <span className="breadcrumb">Workspace</span>
            <ChevronRight size={13} />
            <b>{titles[tab][0]}</b>
          </div>
          <div className="inline">
            <span className="local-badge">
              <LockKeyhole size={13} />
              {technical ? "Processing stays local" : "เอกสารไม่ออกจากเครื่อง"}
            </span>
            <Button variant="outline" onClick={openSettings}>
              <Settings2 size={18} />
              ตั้งค่า
            </Button>
            <span className="avatar">DI</span>
          </div>
        </header>
        <main>
          <div className="page-title">
            <div>
              <div className="eyebrow title-eyebrow">
                DOCUMENT INTELLIGENCE, ON YOUR DEVICE
              </div>
              <h1>
                {technical
                  ? titles[tab][0]
                  : {
                      new: "เปรียบเทียบเอกสาร",
                      results: "ผลเปรียบเทียบ",
                      viewer: "ดูจุดที่ต่าง",
                      requirements: "รายการที่ควรตรวจ",
                      history: "ประวัติการเปรียบเทียบ",
                      settings: "ตั้งค่า",
                      help: "วิธีใช้งาน",
                      lab: "ทดสอบการอ่านเอกสาร",
                    }[tab]}
              </h1>
              <p>
                {technical
                  ? titles[tab][1]
                  : tab === "new"
                    ? "เลือกไฟล์เดิมและไฟล์ใหม่ แล้วกดเปรียบเทียบ"
                    : tab === "viewer"
                      ? "อ่านประโยคเดิมและประโยคใหม่คู่กัน พร้อมตรวจต้นฉบับ"
                      : "ไฟล์ทั้งหมดประมวลผลอยู่ในเครื่องของคุณ"}
              </p>
            </div>
            {tab === "new" ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => changeTab("help")}
              >
                <HelpCircle size={16} />
                {technical ? "How it works" : "วิธีใช้"}
              </Button>
            ) : tab === "results" || tab === "requirements" ? (
              exportControls
            ) : null}
          </div>
          {message && (
            <div className="notice amber" role="status">
              <AlertTriangle size={18} />
              <p>{message}</p>
              <button
                aria-label="Dismiss notification"
                onClick={() => setMessage("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          <ConfigurationSection title="รายงาน">
            {" "}
            <select
              aria-label="Report format"
              value={reportFormat}
              onChange={(e) => setReportFormat(e.target.value as ReportFormat)}
            >
              {["json", "csv", "xlsx", "pdf"].map((f) => (
                <option key={f} value={f}>
                  {f.toUpperCase()} report
                </option>
              ))}
            </select>
            <label className="small inline">
              <input
                type="checkbox"
                checked={selectedOnly}
                onChange={(e) => setSelectedOnly(e.target.checked)}
              />
              Accepted & selected only
            </label>
          </ConfigurationSection>
          <ConfigurationSection
            title="วิธีเปรียบเทียบและการอ่านเอกสาร"
            advanced
          >
            {" "}
            <div className="mode-heading">
              <h3>Comparison mode</h3>
              <span className="small muted">
                Choose the right depth for your review
              </span>
            </div>
            <div className="mode-grid">
              {modes.map((m) => (
                <button
                  key={m.id}
                  className={`mode-card ${settings.mode === m.id ? "selected" : ""}`}
                  disabled={busy}
                  onClick={() => setSettings({ ...settings, mode: m.id })}
                >
                  <div className="mode-top">
                    <m.icon size={20} />
                    <span
                      className={`radio ${settings.mode === m.id ? "checked" : ""}`}
                    />
                  </div>
                  <div className="mode-title">
                    <b>{m.title}</b>
                    {m.id === "standard" && (
                      <span className="recommended">Recommended</span>
                    )}
                  </div>
                  <p>{m.description}</p>
                </button>
              ))}
            </div>
            {settings.mode !== "quick" && (
              <div className="ocr-options">
                <label className="inline">
                  Text scope{" "}
                  <select
                    aria-label="Text processing scope"
                    value={settings.processingScope ?? "body"}
                    disabled={busy}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        processingScope: e.target.value as "body" | "all",
                      })
                    }
                  >
                    <option value="body">Body content only</option>
                    <option value="all">All detected content (review)</option>
                  </select>
                </label>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy || !original || !revised}
                  onClick={() => setShowLayout(!showLayout)}
                >
                  {showLayout ? "Close body preview" : "Review body regions"}
                </Button>
                <label className="inline">
                  OCR engine
                  <select
                    aria-label="Comparison OCR engine"
                    value={settings.ocrEngine}
                    disabled={busy}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        ocrEngine: e.target.value as Settings["ocrEngine"],
                      })
                    }
                  >
                    <option value="tesseract">
                      Tesseract · Thai + English
                    </option>
                    <option value="openthai">
                      OpenThai 2.2.1 · experimental
                    </option>
                  </select>
                </label>
                <span className="small muted">
                  Reliable native text is retained; OCR reads included body
                  regions only.
                </span>
              </div>
            )}
            {showLayout && original && revised && !busy && (
              <Suspense fallback={<p>Loading local body preview…</p>}>
                <BodyEditor
                  files={[original, revised]}
                  edits={layoutEdits}
                  onChange={setLayoutEdits}
                />
              </Suspense>
            )}
            <label>
              Compare by{" "}
              <select
                aria-label="Comparison basis"
                value={settings.comparisonBasis ?? "logical"}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    comparisonBasis: e.target.value as "logical" | "visual",
                  })
                }
              >
                <option value="logical">
                  Logical content (pagination independent)
                </option>
                <option value="visual">Visual / layout</option>
              </select>
            </label>
          </ConfigurationSection>
          <ConfigurationSection
            title="ตัวเลือกขั้นสูงและการเก็บข้อมูล"
            advanced
          >
            <div className="settings-grid">
              <section className="panel settings-panel">
                <h2>Privacy & local storage</h2>
                {[
                  [
                    "history",
                    "Save comparison history",
                    "Store results and review decisions in this browser.",
                  ],
                  [
                    "retainDocuments",
                    "Retain original PDFs locally",
                    "Explicit opt-in. Files stay in IndexedDB; disable on shared devices.",
                  ],
                  [
                    "ocrFallback",
                    "Allow Tesseract fallback",
                    "Use Tesseract if OpenThai fails or produces no reliable lines.",
                  ],
                  [
                    "preprocessing",
                    "Tolerant brightness normalization",
                    "Affects the separate tolerant pixel score. Exact evidence remains unchanged.",
                  ],
                ].map(([key, label, help]) => (
                  <label className="setting-toggle" key={key}>
                    <div>
                      <b>{label}</b>
                      <p>{help}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(settings[key as keyof Settings])}
                      onChange={(e) =>
                        setSettings({ ...settings, [key]: e.target.checked })
                      }
                    />
                  </label>
                ))}
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setConfirmClear(true)}
                >
                  <Trash2 size={15} />
                  Clear all local application data
                </Button>
                {confirmClear && (
                  <div className="notice amber">
                    <p>
                      Delete saved comparisons, retained PDFs, preferences, and
                      cached model files from this browser?
                    </p>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        void clearLocalData().then(() => {
                          setSettings(DEFAULT_SETTINGS);
                          setTechnical(false);
                          setRecords([]);
                          setConfirmClear(false);
                          setMessage("Local application data cleared.");
                        });
                      }}
                    >
                      Delete local data
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmClear(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                )}
              </section>
              <section className="panel settings-panel">
                <h2>Processing settings</h2>
                {[
                  [
                    "matchThreshold",
                    "Page matching threshold",
                    0.3,
                    0.95,
                    0.01,
                  ],
                  ["ambiguityMargin", "Ambiguity margin", 0.01, 0.2, 0.01],
                  ["renderScale", "Exact rendering scale", 0.75, 2, 0.25],
                  ["ocrScale", "OCR rendering scale", 1, 3, 0.25],
                  [
                    "ocrMinConfidence",
                    "OCR confidence review threshold (%)",
                    50,
                    99,
                    1,
                  ],
                  [
                    "tolerantThreshold",
                    "Pixelmatch tolerant threshold",
                    0,
                    0.5,
                    0.01,
                  ],
                ].map(([key, label, min, max, step]) => (
                  <label className="field" key={key}>
                    <span>{label}</span>
                    <input
                      type="number"
                      min={min}
                      max={max}
                      step={step}
                      value={Number(settings[key as keyof Settings])}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          [key]: Math.min(
                            Number(max),
                            Math.max(Number(min), Number(e.target.value)),
                          ),
                        })
                      }
                    />
                  </label>
                ))}
                <label className="field">
                  Theme
                  <select
                    value={settings.theme}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        theme: e.target.value as Settings["theme"],
                      })
                    }
                  >
                    {["light", "dark", "system"].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <p className="small muted">
                  WebGPU is disabled until browser compatibility, parity, and
                  performance gates pass. OCR is sequential and runs in reusable
                  workers.
                </p>
              </section>
            </div>
          </ConfigurationSection>
          <ConfigurationSection title="เครื่องมือผู้ตรวจ" advanced>
            <Button
              onClick={() => {
                changeTab("lab");
                closeSettings();
              }}
            >
              OCR validation lab
            </Button>
            <Button
              onClick={() => {
                changeTab("help");
                closeSettings();
              }}
            >
              Help & methodology
            </Button>
          </ConfigurationSection>
          {tab === "new" && (
            <>
              <div className="notice green">
                <ShieldCheck size={20} />
                <div>
                  <b>
                    {technical
                      ? "Your documents. Your device. Your control."
                      : "เอกสารของคุณอยู่ในเครื่องนี้เท่านั้น"}
                  </b>
                  <p>
                    {technical
                      ? "Compare confidential PDFs without uploading a single byte. No account, server, or external AI required."
                      : "ไม่ส่งไฟล์หรือข้อความไปยังเซิร์ฟเวอร์ภายนอก"}
                  </p>
                </div>
                <span className="badge verified">LOCAL ONLY</span>
              </div>
              <section className="comparison-panel panel">
                <div className="section-header">
                  <div>
                    <h2>
                      {technical
                        ? "Select your documents"
                        : "เลือกเอกสาร 2 ฉบับ"}
                    </h2>
                    <p>
                      {technical
                        ? "Choose the baseline and revised PDFs you want to compare."
                        : "ฉบับเดิมอยู่ด้านซ้าย ฉบับใหม่อยู่ด้านขวา"}
                    </p>
                  </div>
                  <span className="small muted inline">
                    <Files size={15} />2 documents
                  </span>
                </div>
                <div className="upload-grid">
                  <UploadCard
                    label={technical ? "Baseline document" : "เอกสารต้นฉบับ"}
                    simple={!technical}
                    description={technical ? "ORIGINAL VERSION" : "ไฟล์เดิม"}
                    file={original}
                    onFile={(file) => {
                      setOriginal(file);
                      setLayoutEdits([]);
                      setShowLayout(false);
                    }}
                    disabled={busy}
                  />
                  <button
                    className="swap-button"
                    title="สลับเอกสาร"
                    aria-label={technical ? "Swap documents" : "สลับเอกสาร"}
                    disabled={busy || (!original && !revised)}
                    onClick={() => {
                      setOriginal(revised);
                      setRevised(original);
                      setLayoutEdits([]);
                      setShowLayout(false);
                    }}
                  >
                    <ArrowLeftRight size={17} />
                  </button>
                  <UploadCard
                    label={technical ? "Revised document" : "เอกสารฉบับใหม่"}
                    simple={!technical}
                    description={technical ? "NEW VERSION" : "ไฟล์ที่จะตรวจ"}
                    file={revised}
                    onFile={(file) => {
                      setRevised(file);
                      setLayoutEdits([]);
                      setShowLayout(false);
                    }}
                    disabled={busy}
                  />
                </div>
                {Math.max(original?.size ?? 0, revised?.size ?? 0) >
                  50 * 1024 * 1024 && (
                  <div className="notice amber">
                    <AlertTriangle size={18} />
                    <p>
                      Large files can require significant memory and time,
                      especially during OCR. Processing is sequential and
                      cancellable.
                    </p>
                  </div>
                )}
                <div className="comparison-actions">
                  <span className="small muted inline">
                    <ShieldCheck size={15} />
                    {technical
                      ? "Identical files stop at binary verification."
                      : "ตรวจให้อัตโนมัติ ไม่ต้องเลือกวิธีประมวลผล"}
                  </span>
                  <Button
                    data-testid="compare-documents"
                    disabled={!original || !revised || busy}
                    onClick={() => void compare()}
                  >
                    {busy ? (
                      <LoaderCircle size={17} className="spin" />
                    ) : (
                      <FileSearch size={17} />
                    )}{" "}
                    {busy
                      ? technical
                        ? "Comparing documents…"
                        : "กำลังเปรียบเทียบ…"
                      : technical
                        ? "Compare documents"
                        : "เปรียบเทียบเอกสาร"}
                  </Button>
                </div>
                {busy && (
                  <div className="progress-block" role="status">
                    <div>
                      <b>
                        {technical
                          ? progress.stage
                          : "กำลังตรวจเอกสาร กรุณารอสักครู่"}
                      </b>
                      <span>{Math.round(progress.value)}%</span>
                    </div>
                    <progress max="100" value={progress.value} />
                    <p>
                      {technical
                        ? progress.detail
                        : "หากเป็นเอกสารสแกน อาจใช้เวลาสักครู่"}
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => engine.current?.cancel()}
                    >
                      {technical ? "Cancel comparison" : "ยกเลิก"}
                    </Button>
                  </div>
                )}
              </section>
              {technical && (
                <div className="assurance-grid">
                  {[
                    [
                      ShieldCheck,
                      "Verify first",
                      "Every comparison starts with SHA-256 and direct byte verification.",
                    ],
                    [
                      FileSearch,
                      "Evidence at every step",
                      "Inspect page matches, visual changes, and original source evidence.",
                    ],
                    [
                      CheckCheck,
                      "Built for careful review",
                      "Thai and English support, with uncertainty made visible.",
                    ],
                  ].map(([Icon, title, body]) => {
                    const I = Icon as typeof ShieldCheck;
                    return (
                      <div className="assurance" key={String(title)}>
                        <I size={19} />
                        <div>
                          <h3>{String(title)}</h3>
                          <p>{String(body)}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {technical && (
                <div className="home-footer">
                  <span>
                    Designed for TORs, procurement specifications, contracts &
                    document revisions.
                  </span>
                  <button onClick={() => changeTab("help")}>
                    Explore the methodology
                    <ChevronRight size={13} />
                  </button>
                </div>
              )}
            </>
          )}
          {tab === "results" &&
            result &&
            (technical ? (
              <>
                <div
                  className={`status-panel panel ${result.status === "BINARY_IDENTICAL" || result.status === "VISUALLY_IDENTICAL" ? "equal" : "changed"}`}
                >
                  <div className="status-icon">
                    {result.status === "BINARY_IDENTICAL" ? (
                      <ShieldCheck size={31} />
                    ) : result.status === "PROCESSING_ERROR" ? (
                      <AlertTriangle size={31} />
                    ) : (
                      <FileSearch size={31} />
                    )}
                  </div>
                  <div>
                    <span className="eyebrow">
                      COMPARISON COMPLETE
                      {result.logical
                        ? ` · ${result.settings.comparisonBasis === "visual" ? "VISUAL / LAYOUT" : "LOGICAL CONTENT"}`
                        : ""}
                      {result.status === "PROCESSING_ERROR"
                        ? " · INCOMPLETE ANALYSIS"
                        : ""}
                    </span>
                    <h2>{result.status.replaceAll("_", " ")}</h2>
                    <p>
                      {result.status === "BINARY_IDENTICAL"
                        ? "100% file identity · 0 differing bytes · Further analysis required: No"
                        : result.status === "VISUALLY_IDENTICAL"
                          ? "Rendered content matches at the configured resolution. This is not binary file identity."
                          : result.status === "INCONCLUSIVE"
                            ? "Content equivalence has not been established. Review the completed stages and limitations."
                            : result.status ===
                                "NO_CONTENT_DIFFERENCES_DETECTED"
                              ? "No changes detected in aligned logical content. Inspect the separate visual, layout and annotation evidence."
                              : (result.error ??
                                "Inspect the page evidence and requirement findings below.")}
                    </p>
                  </div>
                  <span className="small inline">
                    <Clock3 size={15} />
                    {(result.durationMs / 1000).toFixed(2)}s
                  </span>
                </div>
                <div className="stats-grid">
                  {stats.map(([label, value]) => (
                    <div className="panel stat" key={label}>
                      <span>{label}</span>
                      <strong>{value}</strong>
                    </div>
                  ))}
                </div>
                <OCRSummary result={result} />
                <AlignmentOverview
                  result={result}
                  onSelect={(id) => {
                    setInitialAlignment(id);
                    setInitialView("logical");
                    changeTab("viewer");
                  }}
                />
                <div className="panel binary-panel">
                  <div className="section-header">
                    <div>
                      <h2>Binary verification</h2>
                      <p>
                        File contents compared directly, regardless of
                        filenames.
                      </p>
                    </div>
                    <span
                      className={`badge ${result.binary?.equal ? "verified" : "modified"}`}
                    >
                      {result.binary?.equal
                        ? "Verified identical"
                        : "Different bytes"}
                    </span>
                  </div>
                  <div className="binary-grid">
                    {["original", "revised"].map((side) => {
                      const f = result.binary?.[side as "original" | "revised"];
                      return (
                        <div key={side}>
                          <span className="eyebrow">
                            {side === "original" ? "BASELINE" : "REVISED"}
                          </span>
                          <h3>{f?.name ?? "Unavailable"}</h3>
                          <p>
                            {f ? formatBytes(f.size) : "—"} ·{" "}
                            {f?.size.toLocaleString() ?? "—"} bytes
                          </p>
                          <label>SHA-256</label>
                          <code>{f?.hash ?? "Not calculated"}</code>
                        </div>
                      );
                    })}
                  </div>
                  <div className="binary-details">
                    <span>
                      Different bytes:{" "}
                      <b>
                        {result.binary?.differentBytes.toLocaleString() ?? "—"}
                      </b>
                    </span>
                    <span>
                      First differing byte offset:{" "}
                      <b>{result.binary?.firstDifference ?? "None"}</b> (zero
                      based)
                    </span>
                    <span className="small muted">
                      {result.binary?.hashMethod}
                    </span>
                  </div>
                </div>
                {result.matches.length > 0 && (
                  <div className="panel">
                    <div className="section-header">
                      <div>
                        <h2>Visual page overview</h2>
                        <p>
                          Full-page raster diagnostics. These differences do not
                          determine logical content status.
                        </p>
                      </div>
                      <span className="small muted">
                        Annotations excluded from content pixels
                      </span>
                    </div>
                    <div className="page-grid">
                      {result.matches.map((m, i) => (
                        <button
                          key={m.id}
                          className={`page-tile ${m.type.toLowerCase()}`}
                          onClick={() => {
                            setInitialPair(i);
                            setInitialView("pages");
                            changeTab("viewer");
                          }}
                        >
                          <FileSearch size={25} />
                          <b>
                            {m.original ?? "—"} → {m.revised ?? "—"}
                          </b>
                          <span>
                            {m.type.toLowerCase()}
                            {m.ambiguous ? " · review" : ""}
                          </span>
                          <small>
                            {m.visual
                              ? `${m.visual.percentage.toFixed(3)}% pixels`
                              : "Unpaired"}
                          </small>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="result-columns">
                  <div className="panel">
                    <div className="section-header">
                      <h2>Processing completeness</h2>
                    </div>
                    <div className="stage-list">
                      {result.stages.map((s, i) => (
                        <div key={i}>
                          <span className={`stage-dot ${s.state}`}>
                            {s.state === "complete" ? (
                              <Check size={12} />
                            ) : s.state === "error" ? (
                              <X size={12} />
                            ) : null}
                          </span>
                          <div>
                            <b>
                              {s.name}
                              <span className="small muted"> · {s.state}</span>
                            </b>
                            <p>{s.detail}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="panel">
                    <div className="section-header">
                      <h2>Metadata & review notes</h2>
                    </div>
                    {result.metadata.length ? (
                      <div className="metadata-list">
                        {result.metadata.map((m) => (
                          <p key={m.field}>
                            <b>{m.field}</b>
                            <br />
                            <del>{m.original}</del>
                            <br />
                            <ins>{m.revised}</ins>
                          </p>
                        ))}
                      </div>
                    ) : (
                      <p className="panel-copy muted">
                        {result.original
                          ? "No compared document metadata fields differ."
                          : "Metadata analysis was not required or not run."}
                      </p>
                    )}
                    {result.limitations.map((l, i) => (
                      <p key={i} className="limitation">
                        <AlertTriangle size={14} />
                        {l}
                      </p>
                    ))}
                  </div>
                </div>
                {result.findings.length > 0 && (
                  <div className="notice amber">
                    <AlertTriangle size={19} />
                    <div>
                      <b>
                        {
                          result.findings.filter(
                            (f) => (f.contentChange ?? f.type) !== "UNCHANGED",
                          ).length
                        }{" "}
                        changed or uncertain TOR findings ·{" "}
                        {
                          result.findings.filter(
                            (f) => f.severity === "Critical",
                          ).length
                        }{" "}
                        potentially critical
                      </b>
                      <p>
                        Deterministic rules explain every severity. Source
                        evidence and human review determine the actual impact.
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => changeTab("requirements")}
                    >
                      Review findings
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <SimpleResults
                result={result}
                onNew={() => changeTab("new")}
                onPages={(pair) => {
                  setInitialPair(pair);
                  setInitialView("pages");
                  changeTab("viewer");
                }}
                onSelect={(id) => {
                  setInitialAlignment(id);
                  setInitialView("logical");
                  changeTab("viewer");
                }}
              />
            ))}
          {tab === "viewer" && result && (
            <Suspense fallback={<p>Loading local viewer…</p>}>
              <Viewer
                result={result}
                files={files}
                initialPair={initialPair}
                initialAlignment={initialAlignment}
                initialView={initialView}
                onChange={updateResult}
              />
            </Suspense>
          )}
          {tab === "requirements" && result && (
            <Suspense fallback={<p>Loading requirement review…</p>}>
              <Requirements
                result={result}
                onChange={updateResult}
                onSource={(page, side, alignmentId) => {
                  setInitialAlignment(alignmentId);
                  setInitialView(result.logical ? "logical" : "pages");
                  const i = result.matches.findIndex((m) => m[side] === page);
                  setInitialPair(Math.max(0, i));
                  changeTab("viewer");
                }}
              />
            </Suspense>
          )}
          {tab === "history" && (
            <>
              <div className="notice green">
                <LockKeyhole size={18} />
                <p>
                  History is optional and local. Original PDFs are retained only
                  when explicitly enabled in Settings.
                </p>
              </div>
              <ConfigurationSection title="นำเข้าและส่งออกประวัติ" advanced>
                <div className="history-actions">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      download(
                        JSON.stringify(records, null, 2),
                        "docinspect-history.json",
                      )
                    }
                  >
                    <Download size={15} />
                    Export history
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => importInput.current?.click()}
                  >
                    Import results
                  </Button>
                  <input
                    hidden
                    type="file"
                    accept=".json"
                    ref={importInput}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f)
                        void (async () => {
                          try {
                            if (f.size > 200 * 1024 * 1024)
                              throw new Error("Import exceeds 200 MiB");
                            const imported = parseResults(await f.text());
                            for (const r of imported)
                              await saveHistory({
                                ...r,
                                settings: {
                                  ...r.settings,
                                  history: true,
                                  retainDocuments: false,
                                },
                              });
                            setRecords(await listHistory());
                          } catch (err) {
                            setMessage(String(err));
                          }
                        })();
                    }}
                  />
                </div>
              </ConfigurationSection>
              <div className="panel">
                {records.length ? (
                  records.map((r) => (
                    <div className="history-row" key={r.id}>
                      <FileCheck2 size={24} />
                      <button
                        onClick={() => {
                          void (async () => {
                            const docs = await getRetainedDocuments(r.id);
                            setOriginal(docs?.original ?? null);
                            setRevised(docs?.revised ?? null);
                            setResult(r);
                            changeTab("results");
                          })();
                        }}
                      >
                        <b>
                          {r.binary?.original.name ?? "Incomplete comparison"}
                        </b>
                        <span>
                          {r.binary?.revised.name ?? ""} ·{" "}
                          {new Date(r.timestamp).toLocaleString()} ·{" "}
                          {r.status.replaceAll("_", " ")}
                        </span>
                      </button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Delete comparison"
                        onClick={() => {
                          void deleteHistory(r.id)
                            .then(() => listHistory())
                            .then(setRecords);
                        }}
                      >
                        <Trash2 size={17} />
                      </Button>
                    </div>
                  ))
                ) : (
                  <div className="empty-panel">
                    <History size={35} />
                    <h2>
                      {technical
                        ? "Your history starts here"
                        : "ยังไม่มีประวัติการเปรียบเทียบ"}
                    </h2>
                    <p>
                      {technical
                        ? "Enable local history in Settings to save future results on this device."
                        : "เปิดบันทึกประวัติในการตั้งค่า เพื่อเก็บผลไว้ในเครื่องนี้"}
                    </p>
                    <Button variant="outline" size="sm" onClick={openSettings}>
                      {technical ? "Open settings" : "เปิดการตั้งค่า"}
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
          {tab === "help" && !technical && (
            <section className="methodology panel">
              <h2>เปรียบเทียบเอกสารใน 3 ขั้นตอน</h2>
              <section>
                <h3>1. เลือกเอกสาร</h3>
                <p>
                  ใส่ PDF ฉบับเดิมทางซ้าย และฉบับใหม่ทางขวา แล้วกด
                  “เปรียบเทียบเอกสาร” ไม่จำเป็นต้องปรับการตั้งค่า
                </p>
              </section>
              <section>
                <h3>2. อ่านผลเปรียบเทียบ</h3>
                <p>
                  โปรแกรมจัดเรียงข้อความเป็นประโยคและข้อก่อนเทียบ
                  จึงรองรับการย้ายหน้าและการเว้นวรรคภาษาไทย
                  ถ้าไฟล์เหมือนกันทุกไบต์ โปรแกรมจะแจ้งว่าไม่พบความต่างทันที
                </p>
              </section>
              <section>
                <h3>3. ตรวจจุดที่ทำสี</h3>
                <p>
                  สีแดงคือข้อความที่ถูกลบหรือแทนที่ในฉบับเดิม
                  สีเหลืองคือข้อความที่เพิ่มหรือแทนที่ในฉบับใหม่ กด
                  “เปิดดูในเอกสาร” เพื่อตรวจต้นฉบับ
                  โดยเฉพาะตัวเลขและข้อความที่อ่านจากภาพสแกน
                </p>
              </section>
              <p>
                คำผิดที่มีเหมือนกันทั้งสองฉบับจะไม่ถือเป็นความต่างระหว่างฉบับ
                หมายเหตุของผู้ตรวจแยกจากเนื้อหาเอกสาร
              </p>
              <Button onClick={() => changeTab("new")}>เริ่มเปรียบเทียบ</Button>
            </section>
          )}
          {tab === "help" && technical && (
            <div className="methodology panel">
              <h2>Evidence before interpretation</h2>
              <p>
                DocInspect compares your documents locally. It uses
                deterministic algorithms and locally hosted OCR models, with no
                remote document processing or external AI service.
              </p>
              {[
                [
                  "1. Verify actual bytes",
                  "File size, SHA-256, and direct byte comparison run first in a worker. Only direct equality can produce 100% file identity. Identical files stop here.",
                ],
                [
                  "2. Inspect structure and match pages",
                  "PDF.js extracts metadata, native text, dimensions, forms, and annotations. Text similarity, rendered fingerprints, perceptual hashes, and sequence alignment pair revisions across inserted or moved pages. Repeated or blank pages may be ambiguous.",
                ],
                [
                  "3. Compare original pixels",
                  "Exact RGBA comparison retains even a one-pixel change. The separate Pixelmatch score tolerates configurable raster noise. Base content is rendered without annotations. The evidence viewer can show annotations separately.",
                ],
                [
                  "4. Read native text or run local OCR",
                  "Standard and Deep modes analyze body regions, retain reliable native glyphs, and use primary OpenThai OCR where needed. Tesseract fallback is optional. Word/grapheme differences are linked across pages; uncertain OCR or positions remain reviewable and equal text is never highlighted.",
                ],
                [
                  "5. Review TOR requirements",
                  "Arabic and Thai hierarchical clause numbers are parsed across page boundaries. Similar content can match across renumbering. Similarity scores and explicit impact rules guide review; they do not establish compliance or legal significance.",
                ],
                [
                  "6. Export evidence with uncertainty",
                  "Reports include binary proof, settings, stages, page pairings, metadata differences, source references, OCR limitations, and review notes. Filtering findings never removes uncertainty information.",
                ],
              ].map(([title, body]) => (
                <section key={title}>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </section>
              ))}
              <h3>Privacy notice</h3>
              <p>
                Documents, filenames, hashes, extracted text, and OCR outputs
                are never sent to a server. The browser fetches same-origin
                application assets and model files only. Local history is off by
                default. CacheStorage stores pinned public models; it does not
                store document content. Clear local data in Settings to remove
                results and caches.
              </p>
              <h3>Practical limits</h3>
              <p>
                Supports modern browsers with module workers, WebAssembly,
                OffscreenCanvas, Web Crypto, and Intl.Segmenter.
                Password-protected or damaged PDFs may fail safely. Default
                limits: 512 MiB/file, 600 pages/document, 24 million
                pixels/render. Printed-text OCR is fallible. Native text
                corruption can escape heuristic checks. Digital signature
                presence never means signature validity. Raster equivalence does
                not guarantee semantic or absolute PDF equivalence.
              </p>
            </div>
          )}
          {tab === "lab" && (
            <Suspense fallback={<p>Loading OCR validation tools…</p>}>
              <Lab />
            </Suspense>
          )}
          <footer className="app-footer">
            <span>
              <ShieldCheck size={13} />
              Zero document uploads. Zero API costs.
            </span>
            <span>DocInspect · Local-first document comparison</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
