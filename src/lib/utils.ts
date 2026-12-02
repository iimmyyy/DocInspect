import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const unit = bytes < 1048576 ? "KB" : "MB",
    divisor = unit === "KB" ? 1024 : 1048576;
  return `${(bytes / divisor).toFixed(2)} ${unit}`;
}
export function download(
  data: BlobPart,
  name: string,
  type = "application/json",
) {
  const blob = new Blob([data], { type }),
    url = URL.createObjectURL(blob),
    anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
