import React, { useEffect, useState } from "react";
import { getAuthToken } from "../lib/api";
import type { ChatArtifact } from "../types";
import {
  Download,
  ExternalLink,
  FileArchive,
  FileText,
  Maximize2,
  X,
} from "lucide-react";

export interface LightboxImageData {
  url?: string;
  localUrl?: string;
  title: string;
  subtitle?: string;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function downloadArtifactAsPng(artifact: ChatArtifact, onError?: (msg: string) => void) {
  const img = new Image();
  img.onload = () => {
    const scale = artifact.mimeType === "image/svg+xml" ? 2 : 1;
    const w = (img.naturalWidth || artifact.meta?.width || 512) * scale;
    const h = (img.naturalHeight || artifact.meta?.height || 512) * scale;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, w, h);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = artifact.filename.replace(/\.(svg|webp|jpe?g|png)$/i, "") + ".png";
      a.click();
      URL.revokeObjectURL(url);
    }, "image/png");
  };
  img.onerror = () => {
    onError?.("Could not convert image to PNG. Use the direct file download button instead.");
  };
  img.src = artifact.fileUrl;
}

export const ProtectedImage: React.FC<{
  src?: string;
  localSrc?: string;
  alt: string;
  className?: string;
  onClick?: () => void;
}> = ({ src, localSrc, alt, className, onClick }) => {
  const [blobSrc, setBlobSrc] = useState<string | null>(null);
  const [triedAuthFetch, setTriedAuthFetch] = useState(false);

  useEffect(() => {
    setBlobSrc(null);
    setTriedAuthFetch(false);
  }, [src, localSrc]);

  useEffect(() => {
    return () => {
      if (blobSrc) URL.revokeObjectURL(blobSrc);
    };
  }, [blobSrc]);

  const activeSrc = localSrc || blobSrc || src;
  if (!activeSrc) return null;

  const handleError = async () => {
    if (triedAuthFetch || !src) return;
    setTriedAuthFetch(true);
    const token = getAuthToken();
    if (!token) return;
    try {
      const res = await fetch(src, {
        headers: { Authorization: `Bearer ${token}` },
        credentials: "include",
      });
      if (!res.ok) return;
      const blob = await res.blob();
      setBlobSrc(URL.createObjectURL(blob));
    } catch {
      // ignore fallback fetch error
    }
  };

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={handleError}
      onClick={onClick}
      className={className}
    />
  );
};

export const ArtifactList: React.FC<{
  artifacts: ChatArtifact[];
  onExpandImage?: (img: LightboxImageData) => void;
  onError?: (msg: string) => void;
}> = ({ artifacts, onExpandImage, onError }) => {
  if (!artifacts || artifacts.length === 0) return null;

  return (
    <div className="space-y-3 pt-2 w-full max-w-full min-w-0">
      {artifacts.map((art) => {
        if (art.kind === "image") {
          const isSvg = art.mimeType === "image/svg+xml";
          const hasRatio = Boolean(art.meta?.width && art.meta?.height);
          const extLabel = isSvg
            ? "SVG"
            : (art.filename.split(".").pop() || "IMG").toUpperCase();
          return (
            <div
              key={art.id}
              className="w-full max-w-full sm:max-w-lg min-w-0 overflow-hidden rounded-2xl border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#12141c] p-3 space-y-2.5"
            >
              <div
                className={`relative group/img w-full max-w-full overflow-hidden rounded-xl border border-neutral-200 dark:border-white/[0.06] ${
                  isSvg ? "bg-white" : "bg-neutral-100 dark:bg-[#08090d]"
                } flex items-center justify-center`}
                style={
                  hasRatio
                    ? {
                        aspectRatio: `${art.meta!.width} / ${art.meta!.height}`,
                        maxHeight: "360px",
                      }
                    : undefined
                }
              >
                <img
                  src={art.fileUrl}
                  alt={art.title || art.filename}
                  referrerPolicy="no-referrer"
                  onClick={() =>
                    onExpandImage?.({
                      url: art.fileUrl,
                      title: art.title || art.filename,
                      subtitle: `${art.filename} · ${formatBytes(art.sizeBytes)}`,
                    })
                  }
                  className={`w-full max-w-full h-full max-h-[280px] sm:max-h-[360px] object-contain mx-auto block ${
                    onExpandImage ? "cursor-zoom-in" : ""
                  }`}
                />
                {onExpandImage && (
                  <button
                    type="button"
                    onClick={() =>
                      onExpandImage({
                        url: art.fileUrl,
                        title: art.title || art.filename,
                        subtitle: `${art.filename} · ${formatBytes(art.sizeBytes)}`,
                      })
                    }
                    aria-label="Expand image preview"
                    className="absolute top-2 right-2 rounded-lg bg-black/60 text-white p-1.5 opacity-0 group-hover/img:opacity-100 focus:opacity-100 transition-opacity hover:bg-black/80"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-neutral-900 dark:text-neutral-100 truncate">{art.title}</p>
                  <p className="text-neutral-500 dark:text-neutral-400 truncate">
                    {art.filename} · {formatBytes(art.sizeBytes)}
                    {art.meta?.model ? ` · ${art.meta.model}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => downloadArtifactAsPng(art, onError)}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-2.5 py-1.5 font-medium hover:opacity-90"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>PNG</span>
                  </button>
                  {extLabel !== "PNG" && (
                    <a
                      href={art.downloadUrl}
                      download={art.filename}
                      className="inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-white/15 px-2.5 py-1.5 font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200/50 dark:hover:bg-[#363636]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{extLabel}</span>
                    </a>
                  )}
                </div>
              </div>
            </div>
          );
        }

        if (art.kind === "pdf") {
          return (
            <div
              key={art.id}
              className="rounded-2xl border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#12141c] p-3.5 flex flex-wrap items-center justify-between gap-3 max-w-xl"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-red-500/15 text-red-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <FileText className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-neutral-900 dark:text-white truncate">{art.title}</p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                    {art.filename} · {art.meta?.pageCount ? `${art.meta.pageCount} page${art.meta.pageCount > 1 ? "s" : ""} · ` : ""}
                    {formatBytes(art.sizeBytes)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                <a
                  href={art.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-white/15 px-2.5 py-1.5 font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200/50 dark:hover:bg-[#363636]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Preview</span>
                </a>
                <a
                  href={art.downloadUrl}
                  download={art.filename}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-3 py-1.5 font-medium hover:opacity-90"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download PDF</span>
                </a>
              </div>
            </div>
          );
        }

        return (
          <div
            key={art.id}
            className="rounded-2xl border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#12141c] p-3.5 space-y-2.5 max-w-xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <FileArchive className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-neutral-900 dark:text-white truncate">{art.filename}</p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                    {art.meta?.fileCount || 0} files · {formatBytes(art.sizeBytes)}
                  </p>
                </div>
              </div>
              <a
                href={art.downloadUrl}
                download={art.filename}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-3 py-1.5 text-xs font-medium hover:opacity-90"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download ZIP</span>
              </a>
            </div>
            {art.meta?.files && art.meta.files.length > 0 && (
              <div className="rounded-xl bg-white dark:bg-[#0d0e14] border border-neutral-200 dark:border-white/[0.06] px-3 py-2 text-[11px] font-mono text-neutral-600 dark:text-neutral-300 space-y-0.5">
                {art.meta.files.slice(0, 6).map((fp) => (
                  <div key={fp} className="truncate">{fp}</div>
                ))}
                {art.meta.files.length > 6 && (
                  <div className="text-neutral-400">+{art.meta.files.length - 6} more files</div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export const ImageLightboxModal: React.FC<{
  image: LightboxImageData | null;
  onClose: () => void;
}> = ({ image, onClose }) => {
  useEffect(() => {
    if (!image) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [image, onClose]);

  if (!image) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="relative max-w-4xl w-full flex flex-col items-center gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-full flex items-center justify-between gap-3 text-white px-1">
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">{image.title}</p>
            {image.subtitle && (
              <p className="text-xs text-neutral-300 truncate">{image.subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close image preview"
            className="rounded-full bg-white/10 hover:bg-white/20 p-2 text-white transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="w-full flex items-center justify-center rounded-2xl overflow-hidden bg-white/5 border border-white/10 p-2">
          <ProtectedImage
            src={image.url}
            localSrc={image.localUrl}
            alt={image.title}
            className="max-w-full max-h-[80vh] w-auto h-auto object-contain rounded-xl bg-white"
          />
        </div>
      </div>
    </div>
  );
};
