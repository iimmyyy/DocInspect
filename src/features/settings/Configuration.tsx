import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
const Context = createContext<{
  open: boolean;
  target: HTMLDivElement | null;
  technical: boolean;
  setTechnical: (value: boolean) => void;
  openSettings: () => void;
  closeSettings: () => void;
} | null>(null);
export function useConfiguration() {
  const value = useContext(Context);
  if (!value) throw new Error("ConfigurationProvider is required.");
  return value;
}
export function ConfigurationProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false),
    [target, setTarget] = useState<HTMLDivElement | null>(null),
    [technical, setTechnical] = useState(() => {
      try {
        return (
          JSON.parse(localStorage.getItem("docinspect-interface") ?? "{}")
            .technical === true
        );
      } catch {
        return false;
      }
    }),
    dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    try {
      localStorage.setItem(
        "docinspect-interface",
        JSON.stringify({ technical }),
      );
    } catch {
      /* View preferences can remain in memory. */
    }
  }, [technical]);
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    else if (!open && dialog.current?.open) dialog.current?.close();
  }, [open]);
  return (
    <Context.Provider
      value={{
        open,
        target,
        technical,
        setTechnical,
        openSettings: () => setOpen(true),
        closeSettings: () => setOpen(false),
      }}
    >
      {children}
      <dialog
        className="configuration-dialog"
        ref={dialog}
        aria-labelledby="configuration-title"
        onCancel={(event) => {
          event.preventDefault();
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      >
        <header>
          <div>
            <h2 id="configuration-title">ตั้งค่า</h2>
            <p>ค่ามาตรฐานพร้อมใช้งาน ปรับเฉพาะเมื่อจำเป็น</p>
          </div>
          <button
            type="button"
            autoFocus
            aria-label="ปิดการตั้งค่า"
            onClick={() => setOpen(false)}
          >
            ปิด ✕
          </button>
        </header>
        <div className="configuration-content">
          <section className="configuration-section">
            <h3>รูปแบบหน้าจอ</h3>
            <label>
              <input
                type="checkbox"
                checked={technical}
                onChange={(event) => setTechnical(event.target.checked)}
              />{" "}
              แสดงข้อมูลทางเทคนิคสำหรับผู้ตรวจขั้นสูง
            </label>
          </section>
          <div ref={setTarget} />
        </div>
      </dialog>
    </Context.Provider>
  );
}
export function ConfigurationSection({
  title,
  children,
  advanced = false,
}: {
  title: string;
  children: ReactNode;
  advanced?: boolean;
}) {
  const { open, target, technical } = useConfiguration();
  if (!open || !target) return null;
  const content = (
    <section className="configuration-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
  return createPortal(
    advanced ? (
      <details className="configuration-advanced" open={technical || undefined}>
        <summary>{title}</summary>
        {content}
      </details>
    ) : (
      content
    ),
    target,
  );
}
