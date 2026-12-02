import { useId, useState } from "react";
import { FileUp, FileText, X, LockKeyhole } from "lucide-react";
import { formatBytes } from "../../lib/utils";
import { Button } from "../../components/ui/button";
export function UploadCard({
  label,
  description,
  file,
  onFile,
  disabled,
}: {
  label: string;
  description: string;
  file: File | null;
  onFile: (f: File | null) => void;
  disabled: boolean;
}) {
  const id = useId(),
    [dragging, setDragging] = useState(false),
    [error, setError] = useState("");
  const select = async (f: File | undefined) => {
    setError("");
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".pdf")) {
      setError("Choose a PDF document.");
      return;
    }
    if (f.size > 512 * 1024 * 1024) {
      setError("This MVP supports files up to 512 MiB. Split the PDF locally.");
      return;
    }
    const header = new TextDecoder().decode(
      await f.slice(0, 1024).arrayBuffer(),
    );
    if (!header.includes("%PDF-")) {
      setError("This file has no recognizable PDF header.");
      return;
    }
    onFile(f);
  };
  return (
    <div className="upload-card">
      <div className="upload-card-label">
        <span>{label}</span>
        <span className="eyebrow">{description}</span>
      </div>
      <div
        className={`dropzone ${dragging ? "dragging" : ""} ${file ? "has-file" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!disabled) void select(e.dataTransfer.files[0]);
        }}
      >
        <input
          id={id}
          aria-label={label}
          type="file"
          accept="application/pdf,.pdf"
          disabled={disabled}
          onChange={(e) => {
            void select(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {file ? (
          <>
            <div className="file-icon">
              <FileText size={27} />
            </div>
            <strong className="filename">{file.name}</strong>
            <span className="muted">
              {formatBytes(file.size)} · {file.size.toLocaleString()} bytes
            </span>
            <span className="small muted">
              Page count available after verification
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => onFile(null)}
            >
              <X size={14} />
              Remove document
            </Button>
          </>
        ) : (
          <>
            <div className="file-icon">
              <FileUp size={27} />
            </div>
            <strong>Drop your PDF here</strong>
            <span className="muted">
              or{" "}
              <label className="file-browse" htmlFor={id}>
                browse files
              </label>{" "}
              on your device
            </span>
            <span className="small muted">
              PDF · Thai and English · Up to 512 MiB
            </span>
          </>
        )}
      </div>
      <div className="upload-footer">
        <LockKeyhole size={12} />
        <span>Stays on your device</span>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
