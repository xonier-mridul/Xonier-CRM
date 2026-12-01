"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileText, X, ZoomIn, ZoomOut } from "lucide-react";

export type ViewableAttachment = {
  url: string;
  name: string;
  kind: "image" | "pdf" | "file";
};

export default function AttachmentViewer({ attachment, onClose }: {
  attachment: ViewableAttachment;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [zoomed, setZoomed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string>();
  const [pdfFailed, setPdfFailed] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    if (attachment.kind !== "pdf") return;
    let objectUrl: string | undefined;
    try {
      const encoded = /^data:[\w.+/-]+;base64,(.+)$/i.exec(attachment.url)?.[1];
      // Only load real PDF bytes in the embedded browser viewer.
      if (!encoded || !atob(encoded.slice(0, 8)).startsWith("%PDF-")) throw new Error();
      const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
      objectUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      setPdfUrl(objectUrl);
    } catch {
      setPdfFailed(true);
    }
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [attachment]);

  return (
    <dialog
      ref={dialog}
      aria-label={`Preview ${attachment.name}`}
      onClose={onClose}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
      className="fixed inset-0 m-auto h-[92dvh] max-h-none w-[min(96vw,72rem)] max-w-none overflow-hidden rounded-xl bg-slate-950 p-0 text-white shadow-2xl backdrop:bg-slate-950/75"
    >
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex shrink-0 items-center gap-2 border-b border-white/15 px-3 py-2 sm:px-5">
          <h2 className="mr-auto min-w-0 truncate text-sm font-medium" title={attachment.name}>{attachment.name}</h2>
          {attachment.kind === "image" && !imageFailed && (
            <button type="button" onClick={() => setZoomed(value => !value)} aria-label={zoomed ? "Fit image" : "Zoom in"} className="rounded-md p-2 hover:bg-white/15">
              {zoomed ? <ZoomOut size={20} /> : <ZoomIn size={20} />}
            </button>
          )}
          <a href={attachment.url} download={attachment.name} aria-label="Download attachment" className="rounded-md p-2 hover:bg-white/15">
            <Download size={20} />
          </a>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Close attachment preview" className="rounded-md p-2 hover:bg-white/15">
            <X size={22} />
          </button>
        </header>
        {attachment.kind === "image" && !imageFailed ? (
          <div className={`min-h-0 flex-1 p-3 sm:p-6 ${zoomed ? "overflow-auto" : "flex items-center justify-center overflow-hidden"}`}>
            <img
              src={attachment.url}
              alt={attachment.name}
              onError={() => setImageFailed(true)}
              className={zoomed ? "mx-auto h-auto max-w-none min-w-full" : "max-h-full max-w-full object-contain"}
            />
          </div>
        ) : pdfUrl ? (
          <iframe src={pdfUrl} title={attachment.name} className="min-h-0 w-full flex-1 border-0 bg-white" />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-slate-300">
            <FileText size={32} aria-hidden="true" />
            {attachment.kind === "pdf" && !pdfFailed
              ? "Loading PDF preview…"
              : "Preview unavailable. Use Download to open the file on your device."}
          </div>
        )}
      </div>
    </dialog>
  );
}
